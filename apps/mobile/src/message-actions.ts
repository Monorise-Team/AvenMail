import {
  canArchiveFrom,
  folderLabel,
  movedLabel,
  permanentRemovalQuestion,
  removedLabel,
  removesPermanently,
} from "@aven/client/display";
import type { BatchAction } from "@aven/contracts";
import { useToast } from "@monorise-team/mobile/ui";
import { Alert } from "react-native";
import { describeError } from "./api";
import { useChangeMessages, useFolders } from "./queries";

/** Jeden komunikat o działaniach naraz: następne zastępuje poprzednie razem z jego „Cofnij”. */
const TOAST_ID = "messages";
const UNDO_MS = 8000;

export interface MessageActions {
  setFlags: (uids: readonly number[], flags: { seen?: boolean; flagged?: boolean }) => void;
  move: (uids: readonly number[], to: string) => void;
  /** Brak, gdy otwarty jest folder, z którego nie ma dokąd archiwizować. */
  archive?: (uids: readonly number[]) => void;
  /** Usunięcie na stałe najpierw o to pyta. */
  remove: (uids: readonly number[]) => void;
}

/**
 * Działania na wiadomościach folderu, takie jak w przeglądarce. Lista zmienia się od razu, a po błędzie wraca do
 * poprzedniego stanu. `onTaken` dostaje sygnał, zanim odpowie serwer poczty, więc ekran może się od razu zamknąć:
 * komunikat z „Cofnij” działa też po nim.
 */
export function useMessageActions(accountId: string, folder: string, onTaken: () => void): MessageActions {
  const { toast } = useToast();
  const { mutateAsync } = useChangeMessages();
  const { data: folders = [] } = useFolders(accountId);

  const run = async (from: string, uids: readonly number[], action: BatchAction, undoing = false): Promise<void> => {
    try {
      const { moved, permanently } = await mutateAsync({ accountId, folder: from, uids, action });
      if (action.type === "flags") return;
      if (undoing) toast({ id: TOAST_ID, title: "Cofnięto" });
      else if (permanently) toast({ id: TOAST_ID, title: removedLabel(uids.length) });
      else if (moved.folder !== null) {
        const { folder: to, uids: movedUids } = moved;
        const target = folders.find(({ path }) => path === to);
        toast({
          id: TOAST_ID,
          title: movedLabel(uids.length, target ? folderLabel(target) : to),
          duration: UNDO_MS,
          // Bez nowych numerów z serwera poczty nie wiadomo, które wiadomości przenieść z powrotem
          action:
            movedUids.length === uids.length
              ? { label: "Cofnij", onPress: () => void run(to, movedUids, { type: "move", to: from }, true) }
              : undefined,
        });
      }
    } catch (error) {
      toast({
        id: TOAST_ID,
        tone: "danger",
        title: "Nie udało się zmienić wiadomości",
        description: describeError(error),
        duration: UNDO_MS,
      });
    }
  };
  const take = (uids: readonly number[], action: BatchAction) => {
    if (uids.length === 0) return;
    onTaken();
    void run(folder, uids, action);
  };

  return {
    setFlags: (uids, flags) => {
      if (uids.length > 0) void run(folder, uids, { type: "flags", ...flags });
    },
    move: (uids, to) => take(uids, { type: "move", to }),
    archive: canArchiveFrom(folders.find(({ path }) => path === folder)?.role)
      ? (uids) => take(uids, { type: "archive" })
      : undefined,
    remove: (uids) => {
      if (!removesPermanently(folders, folder)) {
        take(uids, { type: "delete" });
        return;
      }
      Alert.alert("Usunąć na stałe?", permanentRemovalQuestion(uids.length), [
        { text: "Anuluj", style: "cancel" },
        { text: "Usuń", style: "destructive", onPress: () => take(uids, { type: "delete" }) },
      ]);
    },
  };
}
