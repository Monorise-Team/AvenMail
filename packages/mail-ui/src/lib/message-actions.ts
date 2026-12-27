"use client";

import {
  canArchiveFrom,
  changeMailboxes,
  changePages,
  errorMessage,
  folderLabel,
  movedLabel,
  removedLabel,
  removesPermanently,
  rowsByMailbox,
  rowSource,
  type MailboxesPage,
} from "@aven/client/display";
import { MAX_BATCH, type BatchAction, type Folder, type Message, type MessagePage } from "@aven/contracts";
import { useToast } from "@monorise-team/ui";
import {
  useMutation,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
  type QueryState,
} from "@tanstack/react-query";
import { useState } from "react";
import { ALL_MAILBOXES } from "./all-mailboxes.js";
import { useMailClient } from "./context.js";
import { forgetFiles } from "./mailbox-files.js";
import { announceMailChange } from "./window-sync.js";

export interface ArchiveTarget {
  accountId: string;
  folder: string;
  uids: readonly number[];
}

interface Change {
  accountId: string;
  folder: string;
  uids: readonly number[];
  action: BatchAction;
  /** Powrót na poprzednie miejsce; sam nie proponuje już „Cofnij”. */
  undoing?: boolean;
  /** Archiwizacja zaraz po udanym wysłaniu odpowiedzi: jeden komunikat zamiast dwóch. */
  afterSend?: { subject?: string };
  /** Adres skrzynki do komunikatu, gdy jedno kliknięcie zmieniło wiadomości w kilku skrzynkach. */
  mailbox?: string;
}

const CHANGE_MESSAGES = ["change-messages"];

/** Ile działań na wiadomościach tej skrzynki (bez niej: wszystkich) jeszcze trwa; odpowiedź może archiwizować inną. */
export const changesInProgress = (queryClient: QueryClient, accountId?: string): number =>
  queryClient.isMutating({
    mutationKey: CHANGE_MESSAGES,
    predicate: ({ state }) => !accountId || (state.variables as Change | undefined)?.accountId === accountId,
  });

/** Wiadomości podajemy numerami wierszy listy (`rowNumber`), a przy jednej skrzynce to po prostu ich UID. */
export interface MessageActions {
  setFlags: (uids: readonly number[], flags: { seen?: boolean; flagged?: boolean }) => void;
  move: (uids: readonly number[], to: string) => void;
  /** Brak, gdy otwarty jest folder, z którego nie ma dokąd archiwizować. */
  archive?: (uids: readonly number[]) => void;
  /** Archiwizuje zapamiętaną wiadomość/rozmowę po udanym wysłaniu odpowiedzi. */
  archiveAfterSend: (target: ArchiveTarget, subject: string) => Promise<void>;
  /** Usunięcie na stałe najpierw o to pyta (`asked`). */
  remove: (uids: readonly number[]) => void;
  /** Wiadomości, o których usunięcie na stałe trzeba zapytać. */
  asked: readonly number[] | null;
  confirmRemoval: () => void;
  cancelRemoval: () => void;
  /** Wiadomość w osobnym oknie przeglądarki; brak w aplikacji na komputer. */
  openWindow?: (row: number) => void;
}

export interface MessageActionsOptions {
  /** Skrzynki na liście, w kolejności z numerów wierszy. */
  accountIds: readonly string[];
  folder: string;
  foldersIn: (accountId: string) => readonly Folder[];
  emailOf: (accountId: string) => string | undefined;
  /** Dostaje wiadomości (UID), które znikają z folderu, zanim odpowie serwer poczty. */
  onTaken: (uids: readonly number[], accountId: string, folder: string) => void;
}

/** Działania na wiadomościach z listy. Lista zmienia się od razu, a po błędzie wraca do poprzedniego stanu. */
export function useMessageActions({
  accountIds,
  folder,
  foldersIn,
  emailOf,
  onTaken,
}: MessageActionsOptions): MessageActions {
  const { client } = useMailClient();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [asked, setAsked] = useState<readonly number[] | null>(null);

  const { mutate, mutateAsync } = useMutation({
    mutationKey: CHANGE_MESSAGES,
    mutationFn: async ({ accountId: targetAccountId, folder: from, uids, action }: Change) => {
      const moved = { folder: null as string | null, uids: [] as number[] };
      let permanently = false;
      for (let start = 0; start < uids.length; start += MAX_BATCH) {
        const part = uids.slice(start, start + MAX_BATCH);
        const result = await client.mail.change(targetAccountId, { folder: from, uids: part, action });
        permanently = result.permanently;
        if (!result.moved) continue;
        moved.folder = result.moved.folder;
        moved.uids.push(...result.moved.uids);
      }
      return { moved, permanently };
    },
    onMutate: async ({ accountId: targetAccountId, folder: from, uids, action }) => {
      const own = { queryKey: ["messages", targetAccountId, from] };
      const shared = { queryKey: ["messages", ALL_MAILBOXES, from] };
      await Promise.all([queryClient.cancelQueries(own), queryClient.cancelQueries(shared)]);
      const before = [...queryClient.getQueriesData(own), ...queryClient.getQueriesData(shared)];
      const changed = new Set(uids);
      queryClient.setQueriesData<InfiniteData<MessagePage>>(own, (data) =>
        data ? { ...data, pages: changePages(data.pages, changed, action) } : data,
      );
      queryClient.setQueriesData<InfiniteData<MailboxesPage>>(shared, (data) =>
        data ? { ...data, pages: changeMailboxes(data.pages, targetAccountId, changed, action) } : data,
      );
      if (action.type === "flags") {
        const { seen, flagged } = action;
        // Otwarta wiadomość żyje osobno od listy, więc bez tego gwiazdka przy niej zostałaby stara
        for (const uid of uids) {
          queryClient.setQueryData<Message>(["message", targetAccountId, from, uid], (message) =>
            message ? { ...message, seen: seen ?? message.seen, flagged: flagged ?? message.flagged } : message,
          );
        }
      }
      return { before };
    },
    onError: (error, { accountId: targetAccountId, uids, action, folder: from, afterSend, mailbox }, context) => {
      for (const [queryKey, data] of context?.before ?? []) queryClient.setQueryData(queryKey, data);
      if (action.type === "flags") {
        for (const uid of uids) {
          void queryClient.invalidateQueries({ queryKey: ["message", targetAccountId, from, uid] });
        }
      }
      if (afterSend) {
        toast({
          tone: "warning",
          title: "Wysłano",
          description: "Nie udało się przenieść rozmowy do Archiwum",
        });
      } else {
        toast({
          tone: "danger",
          title: `Nie udało się zmienić wiadomości${mailbox ? ` w skrzynce ${mailbox}` : ""}`,
          description: errorMessage(error),
        });
      }
    },
    onSuccess: (
      { moved, permanently },
      { accountId: targetAccountId, folder: from, uids, action, undoing, afterSend, mailbox },
    ) => {
      if (action.type === "flags") return;
      if (afterSend) {
        toast({
          tone: "success",
          title: "Wysłano i zarchiwizowano",
          description: afterSend.subject || undefined,
          duration: 8000,
          progress: true,
          action:
            moved.folder && moved.uids.length === uids.length
              ? {
                  label: "Cofnij",
                  onClick: () =>
                    mutate({
                      accountId: targetAccountId,
                      folder: moved.folder!,
                      uids: moved.uids,
                      action: { type: "move", to: from },
                      undoing: true,
                    }),
                }
              : undefined,
        });
        return;
      }
      if (undoing) toast({ title: "Cofnięto" });
      else if (permanently) toast({ title: removedLabel(uids.length), description: mailbox });
      else if (moved.folder) {
        const { folder: to, uids: movedUids } = moved;
        const target = foldersIn(targetAccountId).find(({ path }) => path === to);
        toast({
          title: movedLabel(uids.length, target ? folderLabel(target) : to),
          description: mailbox,
          duration: 8000,
          progress: true,
          // Bez nowych numerów z serwera poczty nie wiadomo, które wiadomości przenieść z powrotem
          action:
            movedUids.length === uids.length
              ? {
                  label: "Cofnij",
                  onClick: () =>
                    mutate({
                      accountId: targetAccountId,
                      folder: to,
                      uids: movedUids,
                      action: { type: "move", to: from },
                      undoing: true,
                    }),
                }
              : undefined,
        });
      }
    },
    onSettled: async (_, error, { accountId: targetAccountId, action }) => {
      announceMailChange(targetAccountId);
      // Odświeżenie w trakcie następnego działania na chwilę cofnęłoby jego skutek na liście
      if (changesInProgress(queryClient, targetAccountId) > 1) return;
      const flagsOnly = action.type === "flags" && !error;
      if (!flagsOnly) forgetFiles(queryClient);
      // Same znaczniki są już na liście, ale działanie mogło przerwać jej pobieranie (`cancelQueries`)
      const lists = {
        predicate: ({ state }: { state: QueryState }) => !flagsOnly || state.isInvalidated || state.data === undefined,
      };
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["folders", targetAccountId] }),
        queryClient.invalidateQueries({ queryKey: ["messages", targetAccountId], ...lists }),
        // Wspólną listę odświeża ostatnie z działań we wszystkich skrzynkach
        changesInProgress(queryClient) > 1
          ? null
          : queryClient.invalidateQueries({ queryKey: ["messages", ALL_MAILBOXES], ...lists }),
        flagsOnly ? null : queryClient.invalidateQueries({ queryKey: ["thread", targetAccountId] }),
        queryClient.invalidateQueries({ queryKey: ["newsletters", targetAccountId] }),
      ]);
    },
  });

  const change = (rows: readonly number[], action: BatchAction) => {
    const parts = rowsByMailbox(rows, accountIds);
    for (const { accountId, uids } of parts) {
      if (action.type !== "flags") onTaken(uids, accountId, folder);
      mutate({ accountId, folder, uids, action, mailbox: parts.length > 1 ? emailOf(accountId) : undefined });
    }
  };
  // Na wspólnej liście są same Odebrane, więc rola jest w każdej skrzynce ta sama
  const role = accountIds[0] ? foldersIn(accountIds[0]).find(({ path }) => path === folder)?.role : undefined;

  return {
    setFlags: (rows, flags) => change(rows, { type: "flags", ...flags }),
    move: (rows, to) => {
      if (to !== folder) change(rows, { type: "move", to });
    },
    archive: canArchiveFrom(role) ? (rows) => change(rows, { type: "archive" }) : undefined,
    archiveAfterSend: async (target, subject) => {
      if (!target.uids.length) {
        toast({ tone: "success", title: "Wysłano", description: subject || undefined });
        return;
      }
      onTaken(target.uids, target.accountId, target.folder);
      await mutateAsync({
        accountId: target.accountId,
        folder: target.folder,
        uids: target.uids,
        action: { type: "archive" },
        afterSend: { subject },
      }).catch(() => undefined);
    },
    remove: (rows) => {
      const forever = rows.filter((row) => {
        const accountId = accountIds[rowSource(row).mailbox];
        return accountId !== undefined && removesPermanently(foldersIn(accountId), folder);
      });
      setAsked(forever.length ? forever : null);
      change(
        rows.filter((row) => !forever.includes(row)),
        { type: "delete" },
      );
    },
    asked,
    confirmRemoval: () => {
      if (asked) change(asked, { type: "delete" });
      setAsked(null);
    },
    cancelRemoval: () => setAsked(null),
  };
}
