import { ApiError } from "@aven/client";
import {
  afterSave,
  draftToSave,
  errorMessage,
  formatTime,
  isEmptyDraft,
  sameDraft,
  type Draft,
} from "@aven/client/display";
import type { DraftResult, Folder, MessageRef } from "@aven/contracts";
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
    async (trigger: "auto" | "explicit"): Promise<{ ok: boolean; error?: string }> => {
      clearTimer();
      if (inFlightRef.current) {
        await inFlightRef.current;
        if (trigger === "auto") return { ok: false };
        if (!isDirty(latestRef.current)) return { ok: true };
      }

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
          const result: DraftResult = await client.mail.saveDraft(accountId, ready.input, ready.files);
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
          void invalidateDraftQueries(queryClient, accountId, result.folder);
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
    [accountId, clearTimer, client, isDirty, queryClient],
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

  const saveBeforeClose = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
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

  const discard = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    stoppedRef.current = true;
    clearTimer();
    if (inFlightRef.current) await inFlightRef.current;
    const saved = latestRef.current.saved;
    if (!saved) return { ok: true };
    try {
      await client.mail.deleteDraft(accountId, saved);
    } catch (error) {
      if (!(error instanceof ApiError && error.code === "NOT_FOUND")) {
        stoppedRef.current = false;
        return { ok: false, error: errorMessage(error) };
      }
    }
    onDraftRemovedRef.current?.(saved);
    void invalidateDraftQueries(queryClient, accountId, saved.folder);
    return { ok: true };
  }, [accountId, clearTimer, client, queryClient]);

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
    prepareSend,
  };
}
