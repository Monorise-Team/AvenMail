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

const AUTO_SAVE_MS = 5_000;
const LARGE_AUTO_SAVE_MS = 30_000;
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
  const totalSize = draft.attachments.reduce((sum, attachment) => sum + attachment.size, 0);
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
 * Automatyczny zapis wersji roboczej na serwerze poczty (IMAP): po 5 s (lub 30 s przy plikach > 1 MB), bez nakładania
 * się żądań. Zmiana w trakcie zapisu uruchamia kolejny zapis od razu po zakończeniu poprzedniego.
 */
export function useDraftSaving({
  accountId,
  initial,
  queryClient,
  onDraftRemoved,
}: {
  accountId: string;
  initial: Draft;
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
  const editVersionRef = useRef(0);
  const inFlightRef = useRef<Promise<boolean> | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stoppedRef = useRef(false);
  const explicitSaveRef = useRef(false);
  const unmountedRef = useRef(false);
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
          if (
            succeeded &&
            !explicitSaveRef.current &&
            !stoppedRef.current &&
            !unmountedRef.current &&
            editVersionRef.current !== version &&
            isDirty(latestRef.current)
          ) {
            void performSave("auto");
          }
        }
      })();

      inFlightRef.current = task;
      await task;
      return { ok: succeeded, error: failureMessage };
    },
    [accountId, clearTimer, client, isDirty, queryClient],
  );

  const schedule = useCallback(() => {
    clearTimer();
    if (stoppedRef.current || inFlightRef.current || !isDirty(latestRef.current)) return;
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      if (!stoppedRef.current && !unmountedRef.current && isDirty(latestRef.current)) {
        void performSave("auto");
      }
    }, autoSaveDelay(latestRef.current));
  }, [clearTimer, isDirty, performSave]);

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

  const prepareSend = useCallback(async (): Promise<Draft> => {
    stoppedRef.current = true;
    clearTimer();
    if (inFlightRef.current) await inFlightRef.current;
    return latestRef.current;
  }, [clearTimer]);

  const resume = useCallback(() => {
    stoppedRef.current = false;
  }, []);

  const getLatest = useCallback(() => latestRef.current, []);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      clearTimer();
    };
  }, [clearTimer]);

  return {
    value,
    status,
    statusText: draftStatusText(status),
    update,
    getLatest,
    saveBeforeClose,
    discard,
    prepareSend,
    resume,
  };
}
