import { ApiError } from "@aven/client";
import {
  afterSave,
  draftToSave,
  errorMessage,
  formatTime,
  isEmptyDraft,
  previewType,
  sameDraft,
  type Draft,
  type DraftAttachment,
} from "@aven/client/display";
import type { AttachmentRef, DraftResult, Folder, MessageRef } from "@aven/contracts";
import type { QueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { useMailClient } from "./context.js";
import type { PreparedDraft } from "./outbox.js";

const AUTO_SAVE_MS = 5_000;
const LARGE_AUTO_SAVE_MS = 30_000;
/** Najdłużej tyle czeka niezapisany tekst, także gdy ktoś pisze bez przerwy, i tyle mija do ponownej próby. */
const LONGEST_WAIT_MS = 30_000;
const LARGE_ATTACHMENTS_BYTES = 1024 * 1024;

export type DraftSaveStatus =
  { kind: "idle" } | { kind: "saving" } | { kind: "saved"; at: Date } | { kind: "error"; message: string };

/** Unieważnia listę folderów oraz listę folderu wersji roboczych. */
export function invalidateDraftQueries(
  queryClient: QueryClient,
  accountId: string,
  draftFolder?: string,
): Promise<void[]> {
  const folders = queryClient.getQueryData<Folder[]>(["folders", accountId]) ?? [];
  const paths = new Set<string>();
  if (draftFolder) paths.add(draftFolder);
  for (const folder of folders) {
    if (folder.role === "drafts") paths.add(folder.path);
  }
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ["folders", accountId] }),
    ...[...paths].map((path) => queryClient.invalidateQueries({ queryKey: ["messages", accountId, path] })),
  ]);
}

function autoSaveDelay(draft: Draft): number {
  const totalSize = draft.attachments.reduce((sum, attachment) => sum + attachment.size, draft.html?.length ?? 0);
  return totalSize > LARGE_ATTACHMENTS_BYTES ? LARGE_AUTO_SAVE_MS : AUTO_SAVE_MS;
}

type SaveResult = { ok: boolean; error?: string };

export function draftStatusText(status: DraftSaveStatus): string {
  switch (status.kind) {
    case "saving":
      return "Zapisywanie…";
    case "saved":
      return `Zapisano w wersjach roboczych, ${formatTime(status.at)}`;
    case "error":
      return "Nie udało się zapisać wersji roboczej";
    case "idle":
      return "";
  }
}

/** Pliki z zawartością zamiast odwołań do skrzynki, bo druga skrzynka ich nie widzi. */
async function asFiles(
  attachments: readonly DraftAttachment[],
  read: (ref: AttachmentRef) => Promise<ArrayBuffer>,
): Promise<DraftAttachment[]> {
  const files: DraftAttachment[] = [];
  // Po kolei, bo każde pobranie to osobne połączenie z serwerem poczty
  for (const attachment of attachments) {
    if ("file" in attachment) {
      files.push(attachment);
      continue;
    }
    const { name, size, origin, ref } = attachment;
    const file =
      origin instanceof Blob
        ? origin
        : new File([await read(ref)], name, { type: previewType({ name, contentType: "" }) ?? "" });
    files.push({ name, size, origin, file });
  }
  return files;
}

/**
 * Automatyczny zapis wersji roboczej na serwerze poczty (IMAP): 5 s po ostatniej zmianie (30 s przy plikach > 1 MB),
 * a przy pisaniu bez przerwy co 30 s, bez nakładania się żądań. Zmiana w trakcie zapisu uruchamia kolejny zapis od
 * razu po zakończeniu poprzedniego, a nieudany zapis ponawia się po 30 s.
 */
export function useDraftSaving({
  accountId,
  initial,
  unsaved = false,
  queryClient,
  onDraftRemoved,
}: {
  accountId: string;
  initial: Draft;
  /** Początkowej treści nie ma jeszcze na serwerze, bo wróciła po nieudanym zapisie. */
  unsaved?: boolean;
  queryClient: QueryClient;
  onDraftRemoved?: (ref: MessageRef) => void;
}) {
  const { client } = useMailClient();
  const [value, setValue] = useState(initial);
  const [status, setStatus] = useState<DraftSaveStatus>({ kind: "idle" });

  // Zmienia ją tylko `moveTo`, i to od razu: zapis zaplanowany przed zmianą ma trafić już do nowej skrzynki
  const accountRef = useRef(accountId);
  const latestRef = useRef(initial);
  const initialRef = useRef(initial);
  const lastSavedRef = useRef(initial);
  const hasSavedRef = useRef(Boolean(initial.saved));
  const unsavedRef = useRef(unsaved);
  const editVersionRef = useRef(0);
  const inFlightRef = useRef<Promise<boolean> | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unsavedSinceRef = useRef<number | null>(null);
  const stoppedRef = useRef(false);
  const explicitSaveRef = useRef(false);
  const unmountedRef = useRef(false);
  const planRef = useRef<(delay: number) => void>(() => undefined);
  const onDraftRemovedRef = useRef(onDraftRemoved);
  useEffect(() => {
    onDraftRemovedRef.current = onDraftRemoved;
  }, [onDraftRemoved]);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const isDirty = useCallback((current: Draft): boolean => {
    if (unsavedRef.current && !isEmptyDraft(current)) return true;
    return hasSavedRef.current ? !sameDraft(current, lastSavedRef.current) : !isEmptyDraft(current, initialRef.current);
  }, []);

  const performSave = useCallback(
    async (trigger: "auto" | "explicit"): Promise<SaveResult> => {
      clearTimer();
      if (inFlightRef.current) {
        await inFlightRef.current;
        if (trigger === "auto") return { ok: false };
        if (!isDirty(latestRef.current)) return { ok: true };
      }

      const account = accountRef.current;
      const snapshot = latestRef.current;
      const version = editVersionRef.current;
      const previousSaved = snapshot.saved;
      const ready = draftToSave(snapshot);
      if ("problem" in ready) {
        if (trigger === "explicit") {
          if (!unmountedRef.current) setStatus({ kind: "error", message: ready.problem });
          return { ok: false, error: ready.problem };
        }
        return { ok: false };
      }

      if (!unmountedRef.current) setStatus({ kind: "saving" });
      let succeeded = false;
      let failureMessage: string | undefined;

      const task = (async (): Promise<boolean> => {
        try {
          const result: DraftResult = await client.mail.saveDraft(account, ready.input, ready.files);
          succeeded = true;
          const merged = afterSave(latestRef.current, snapshot, result);
          latestRef.current = merged;
          lastSavedRef.current = afterSave(snapshot, snapshot, result);
          hasSavedRef.current = true;
          unsavedRef.current = false;
          if (!unmountedRef.current) {
            setValue(merged);
            setStatus({ kind: "saved", at: new Date() });
          }
          if (previousSaved && (previousSaved.folder !== result.folder || previousSaved.uid !== result.uid)) {
            onDraftRemovedRef.current?.(previousSaved);
          }
          void invalidateDraftQueries(queryClient, account, result.folder);
          return true;
        } catch (error) {
          failureMessage = errorMessage(error);
          if (!unmountedRef.current) setStatus({ kind: "error", message: failureMessage });
          return false;
        } finally {
          inFlightRef.current = null;
          const changed = isDirty(latestRef.current);
          unsavedSinceRef.current = changed ? Date.now() : null;
          if (changed && !explicitSaveRef.current && !stoppedRef.current && !unmountedRef.current) {
            if (!succeeded) planRef.current(LONGEST_WAIT_MS);
            else if (editVersionRef.current !== version) void performSave("auto");
          }
        }
      })();

      inFlightRef.current = task;
      await task;
      return { ok: succeeded, error: failureMessage };
    },
    [clearTimer, client, isDirty, queryClient],
  );

  const plan = useCallback(
    (delay: number) => {
      clearTimer();
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        if (!stoppedRef.current && !unmountedRef.current && isDirty(latestRef.current)) {
          void performSave("auto");
        }
      }, delay);
    },
    [clearTimer, isDirty, performSave],
  );
  useEffect(() => {
    planRef.current = plan;
  }, [plan]);

  const schedule = useCallback(() => {
    clearTimer();
    if (stoppedRef.current || inFlightRef.current) return;
    if (!isDirty(latestRef.current)) {
      unsavedSinceRef.current = null;
      return;
    }
    unsavedSinceRef.current ??= Date.now();
    const left = unsavedSinceRef.current + LONGEST_WAIT_MS - Date.now();
    plan(Math.max(0, Math.min(autoSaveDelay(latestRef.current), left)));
  }, [clearTimer, isDirty, plan]);

  const update = useCallback(
    (nextOrFn: Draft | ((current: Draft) => Draft)) => {
      const next = typeof nextOrFn === "function" ? nextOrFn(latestRef.current) : nextOrFn;
      latestRef.current = next;
      editVersionRef.current += 1;
      setValue(next);
      schedule();
    },
    [schedule],
  );

  const saveBeforeClose = useCallback(async (): Promise<SaveResult> => {
    clearTimer();
    explicitSaveRef.current = true;
    try {
      if (inFlightRef.current) await inFlightRef.current;
      if (!isDirty(latestRef.current)) {
        stoppedRef.current = true;
        return { ok: true };
      }
      const result = await performSave("explicit");
      if (result.ok) stoppedRef.current = true;
      return result;
    } finally {
      explicitSaveRef.current = false;
    }
  }, [clearTimer, isDirty, performSave]);

  const removeSaved = useCallback(
    async (account: string, saved: MessageRef): Promise<SaveResult> => {
      try {
        await client.mail.deleteDraft(account, saved);
      } catch (error) {
        if (!(error instanceof ApiError && error.code === "NOT_FOUND")) {
          return { ok: false, error: errorMessage(error) };
        }
      }
      onDraftRemovedRef.current?.(saved);
      void invalidateDraftQueries(queryClient, account, saved.folder);
      return { ok: true };
    },
    [client, queryClient],
  );

  const discard = useCallback(async (): Promise<SaveResult> => {
    stoppedRef.current = true;
    clearTimer();
    if (inFlightRef.current) await inFlightRef.current;
    const saved = latestRef.current.saved;
    if (!saved) return { ok: true };
    const result = await removeSaved(accountRef.current, saved);
    if (!result.ok) stoppedRef.current = false;
    return result;
  }, [clearTimer, removeSaved]);

  /**
   * Przenosi wiadomość do innej skrzynki. Zapisana wersja razem z plikami trafia najpierw do nowej, a dopiero potem
   * znika z poprzedniej, więc po błędzie wszystko zostaje po staremu. `onMoved` zmienia treść, która zależy od
   * skrzynki, np. podpis.
   */
  const moveTo = useCallback(
    async (nextAccountId: string, onMoved: () => void): Promise<SaveResult> => {
      stoppedRef.current = true;
      clearTimer();
      try {
        if (inFlightRef.current) await inFlightRef.current;
        const previous = accountRef.current;
        const { attachments, saved } = latestRef.current;
        const touched = hasSavedRef.current || isDirty(latestRef.current);
        let leftover: string | undefined;
        if (saved || attachments.some((attachment) => "ref" in attachment)) {
          const files = await asFiles(attachments, (ref) =>
            client.mail.attachment(previous, ref.folder, ref.uid, ref.id),
          );
          accountRef.current = nextAccountId;
          // Reszta z tej chwili, bo w czasie pobierania plików osoba mogła dalej pisać
          latestRef.current = { ...latestRef.current, attachments: files, saved: undefined };
          const result = await performSave("explicit");
          if (!result.ok) {
            accountRef.current = previous;
            latestRef.current = { ...latestRef.current, attachments, saved };
            setValue(latestRef.current);
            setStatus({ kind: "idle" });
            return result;
          }
          if (saved && !(await removeSaved(previous, saved)).ok) {
            leftover = "Poprzednia wersja robocza została w dotychczasowej skrzynce. Możesz ją usunąć ręcznie.";
          }
        }
        accountRef.current = nextAccountId;
        onMoved();
        // Sam nowy podpis to jeszcze nie jest zaczęta wiadomość
        if (!touched) initialRef.current = latestRef.current;
        return { ok: true, error: leftover };
      } catch (error) {
        return { ok: false, error: errorMessage(error) };
      } finally {
        stoppedRef.current = false;
        schedule();
      }
    },
    [clearTimer, client, isDirty, performSave, removeSaved, schedule],
  );

  /**
   * Kończy zapisywanie i oddaje wiadomość do wysłania. Z `save` najpierw zapisuje ostatnie zmiany, a nieudany zapis
   * nie zatrzymuje wysyłania. Działa też po zamknięciu okna pisania.
   */
  const prepareSend = useCallback(
    async ({ save }: { save: boolean }): Promise<PreparedDraft> => {
      stoppedRef.current = true;
      clearTimer();
      if (inFlightRef.current) await inFlightRef.current;
      if (save && isDirty(latestRef.current)) await performSave("explicit");
      return { draft: latestRef.current, unsaved: isDirty(latestRef.current) };
    },
    [clearTimer, isDirty, performSave],
  );

  const getLatest = useCallback(() => latestRef.current, []);

  const isTouched = useCallback(
    () => hasSavedRef.current || inFlightRef.current !== null || isDirty(latestRef.current),
    [isDirty],
  );

  /** Zapisuje zmiany od razu i zostawia okno otwarte. */
  const save = useCallback(async (): Promise<boolean> => {
    if (inFlightRef.current) await inFlightRef.current;
    return !isDirty(latestRef.current) || (await performSave("explicit")).ok;
  }, [isDirty, performSave]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!stoppedRef.current && isDirty(latestRef.current)) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);

  useEffect(() => {
    unmountedRef.current = false;
    schedule();
    return () => {
      unmountedRef.current = true;
      clearTimer();
    };
  }, [clearTimer, schedule]);

  return {
    value,
    status,
    statusText: draftStatusText(status),
    update,
    getLatest,
    isTouched,
    save,
    saveBeforeClose,
    discard,
    moveTo,
    prepareSend,
  };
}
