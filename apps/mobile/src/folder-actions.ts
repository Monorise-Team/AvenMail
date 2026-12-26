import {
  emptyFolderLabel,
  emptyFolderQuestion,
  FOLDER_CHANGE_FAILED,
  folderChangedLabel,
  folderLabel,
  folderProblem,
  folderRemovalQuestion,
  isInside,
  pathAfterMove,
  type FolderChange,
} from "@aven/client/display";
import type { Folder } from "@aven/contracts";
import { useToast } from "@monorise-team/mobile/ui";
import { Alert } from "react-native";
import { useAppState } from "./app-state";
import { useChangeFolder, useFolders } from "./queries";

const INBOX = "INBOX";

/** Zmiana folderu, po której otwarty folder dalej istnieje: idzie za nową ścieżką albo wraca do Odebranych. */
export function useFolderChange(accountId: string) {
  const { openFolder } = useAppState();
  const { toast } = useToast();
  const { mutateAsync } = useChangeFolder(accountId);
  return async (change: FolderChange): Promise<void> => {
    const path = await mutateAsync(change);
    if (change.kind === "update" && path !== null) openFolder((open) => pathAfterMove(open, change.folder, path));
    if (change.kind === "remove") openFolder((open) => (isInside(change.folder, open) ? INBOX : open));
    toast({ title: folderChangedLabel(change) });
  };
}

export interface FolderActions {
  markRead: (folder: Folder) => void;
  /** Przenosi folder z podfolderami; `null` to najwyższy poziom. */
  moveTo: (folder: Folder, parent: string | null) => void;
  /** Usunięcie i opróżnienie najpierw o to pytają. */
  remove: (folder: Folder) => void;
  empty: (folder: Folder) => void;
}

/** Działania z arkusza folderu; nazwę podaje się na osobnym ekranie. */
export function useFolderActions(accountId: string): FolderActions {
  const { toast } = useToast();
  const { data: folders = [] } = useFolders(accountId);
  const change = useFolderChange(accountId);
  const run = (next: FolderChange) =>
    void change(next).catch((error: unknown) =>
      toast({ tone: "danger", title: FOLDER_CHANGE_FAILED[next.kind], description: folderProblem(error) }),
    );
  const ask = (title: string, question: string, confirm: string, next: FolderChange) =>
    Alert.alert(title, question, [
      { text: "Anuluj", style: "cancel" },
      { text: confirm, style: "destructive", onPress: () => run(next) },
    ]);
  return {
    markRead: (folder) => run({ kind: "read", folder }),
    moveTo: (folder, parent) => run({ kind: "update", folder, name: folder.name, parent }),
    remove: (folder) =>
      ask(`Usunąć folder „${folderLabel(folder)}”?`, folderRemovalQuestion(folders, folder), "Usuń folder", {
        kind: "remove",
        folder,
      }),
    empty: (folder) =>
      ask(`Opróżnić ${folderLabel(folder)}?`, emptyFolderQuestion(folder), emptyFolderLabel(folder) ?? "Opróżnij", {
        kind: "empty",
        folder,
      }),
  };
}
