import {
  canArchiveFrom,
  folderLabel,
  movedLabel,
  permanentRemovalQuestion,
  removedLabel,
  removesPermanently,
  rowsByMailbox,
} from "@aven/client/display";
import type { BatchAction, Folder } from "@aven/contracts";
import { useToast } from "@monorise-team/mobile/ui";
import { Alert } from "react-native";
import { describeError } from "./api";
import { useAccounts, useChangeMessages, useFoldersOf } from "./queries";
import { splitRemoval } from "./selection";

/** Przy jednej skrzynce jedno działanie zastępuje poprzednie; przy kilku każda ma własny komunikat z „Cofnij”. */
const TOAST_ID = "messages";
const UNDO_MS = 8000;
const NO_FOLDERS: readonly Folder[] = [];

export interface MessageActions {
  setFlags: (uids: readonly number[], flags: { seen?: boolean; flagged?: boolean }) => void;
  move: (uids: readonly number[], to: string) => void;
  /** Brak, gdy otwarty jest folder, z którego nie ma dokąd archiwizować. */
  archive?: (uids: readonly number[]) => void;
  /** Usunięcie na stałe najpierw o to pyta. */
  remove: (uids: readonly number[]) => void;
}

/**
 * Działania na wiadomościach listy albo otwartej wiadomości, takie jak w przeglądarce.
 * Numery wierszy (`rowNumber`) dzielimy na skrzynki; przy jednej skrzynce to po prostu UID.
 * `onTaken` dostaje sygnał, zanim odpowie serwer poczty, więc ekran może się od razu zamknąć.
 */
export function useMessageActions(accountIds: readonly string[], folder: string, onTaken: () => void): MessageActions {
  const { toast } = useToast();
  const { mutateAsync } = useChangeMessages();
  const foldersByAccount = useFoldersOf(accountIds);
  const { data: accounts = [] } = useAccounts();
  const foldersIn = (id: string): readonly Folder[] => foldersByAccount.get(id) ?? NO_FOLDERS;
  const emailOf = (id: string): string | undefined => accounts.find((item) => item.id === id)?.email;

  const run = async (
    accountId: string,
    from: string,
    uids: readonly number[],
    action: BatchAction,
    { undoing = false, mailbox }: { undoing?: boolean; mailbox?: string } = {},
  ): Promise<void> => {
    const id = mailbox ? `${TOAST_ID}-${accountId}` : TOAST_ID;
    try {
      const { moved, permanently } = await mutateAsync({ accountId, folder: from, uids, action });
      if (action.type === "flags") return;
      if (undoing) toast({ id, title: "Cofnięto", description: mailbox });
      else if (permanently) toast({ id, title: removedLabel(uids.length), description: mailbox });
      else if (moved.folder !== null) {
        const { folder: to, uids: movedUids } = moved;
        const target = foldersIn(accountId).find(({ path }) => path === to);
        toast({
          id,
          title: movedLabel(uids.length, target ? folderLabel(target) : to),
          description: mailbox,
          duration: UNDO_MS,
          // Bez nowych numerów z serwera poczty nie wiadomo, które wiadomości przenieść z powrotem
          action:
            movedUids.length === uids.length
              ? {
                  label: "Cofnij",
                  onPress: () =>
                    void run(accountId, to, movedUids, { type: "move", to: from }, { undoing: true, mailbox }),
                }
              : undefined,
        });
      }
    } catch (error) {
      toast({
        id,
        tone: "danger",
        title: `Nie udało się zmienić wiadomości${mailbox ? ` w skrzynce ${mailbox}` : ""}`,
        description: describeError(error),
        duration: UNDO_MS,
      });
    }
  };
  const dispatch = (rows: readonly number[], action: BatchAction, multiOverride = false) => {
    const parts = rowsByMailbox(rows, accountIds);
    const multi = multiOverride || parts.length > 1;
    for (const { accountId, uids } of parts) {
      void run(accountId, folder, uids, action, { mailbox: multi ? emailOf(accountId) : undefined });
    }
  };
  const take = (rows: readonly number[], action: BatchAction, multiOverride = false) => {
    if (rows.length === 0) return;
    onTaken();
    dispatch(rows, action, multiOverride);
  };

  // Na wspólnej liście są same Odebrane
  const role =
    accountIds.length > 1
      ? "inbox"
      : accountIds[0]
        ? foldersIn(accountIds[0]).find(({ path }) => path === folder)?.role
        : undefined;

  return {
    setFlags: (rows, flags) => {
      if (rows.length > 0) dispatch(rows, { type: "flags", ...flags });
    },
    move: (rows, to) => take(rows, { type: "move", to }),
    archive: canArchiveFrom(role) ? (rows) => take(rows, { type: "archive" }) : undefined,
    remove: (rows) => {
      const { permanent, movable } = splitRemoval(rows, accountIds, (id) => removesPermanently(foldersIn(id), folder));
      const multi = rowsByMailbox(rows, accountIds).length > 1;
      if (permanent.length === 0) {
        take(movable, { type: "delete" }, multi);
        return;
      }
      if (movable.length > 0) take(movable, { type: "delete" }, multi);
      Alert.alert("Usunąć na stałe?", permanentRemovalQuestion(permanent.length), [
        { text: "Anuluj", style: "cancel" },
        {
          text: "Usuń",
          style: "destructive",
          onPress: () => {
            if (movable.length === 0) take(permanent, { type: "delete" }, multi);
            else dispatch(permanent, { type: "delete" }, multi);
          },
        },
      ]);
    },
  };
}
