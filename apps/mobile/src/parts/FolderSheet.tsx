import type { Folder } from "@aven/client";
import {
  canHaveSubfolders,
  canMarkAllRead,
  emptyFolderLabel,
  folderLabel,
  isOwnFolder,
  parentTargets,
  type FolderNode,
} from "@aven/client/display";
import { OptionItem, Sheet, useMobileTheme, type IconComponent } from "@monorise-team/mobile/ui";
import { useNavigation } from "@react-navigation/native";
import CheckCheck from "lucide-react-native/icons/check-check";
import CornerLeftUp from "lucide-react-native/icons/corner-left-up";
import FolderInput from "lucide-react-native/icons/folder-input";
import FolderPlus from "lucide-react-native/icons/folder-plus";
import Pencil from "lucide-react-native/icons/pencil";
import Trash2 from "lucide-react-native/icons/trash-2";
import { useState } from "react";
import { useFolderActions } from "../folder-actions";
import type { RootNavigation } from "../navigation";
import { useFolders } from "../queries";
import { FolderOptions } from "./FolderOptions";

/** Czy arkusz ma dla tego folderu jakieś działanie, np. w pustych Wysłanych nie ma żadnego. */
export const hasFolderSheet = (folders: readonly Folder[], folder: Folder): boolean =>
  isOwnFolder(folders, folder) ||
  canHaveSubfolders(folder) ||
  canMarkAllRead(folder) ||
  (folder.total > 0 && emptyFolderLabel(folder) !== null);

export interface FolderSheetProps {
  accountId: string;
  folder: Folder;
  open: boolean;
  onClose: () => void;
}

/** Działania na folderze po przytrzymaniu go na liście, takie jak w menu folderu w przeglądarce. */
export function FolderSheet({ accountId, folder, open, onClose }: FolderSheetProps) {
  const { colors } = useMobileTheme();
  const navigation = useNavigation<RootNavigation>();
  const { data: folders = [] } = useFolders(accountId);
  const actions = useFolderActions(accountId);
  const [moving, setMoving] = useState(false);
  const own = isOwnFolder(folders, folder);
  const parents = own ? parentTargets(folders, folder) : [];
  const emptyLabel = folder.total > 0 ? emptyFolderLabel(folder) : null;
  const option = (label: string, Icon: IconComponent, onPress: () => void, keepOpen = false) => (
    <OptionItem
      key={label}
      label={label}
      leading={<Icon size={20} color={colors.textSecondary} />}
      onPress={() => {
        if (!keepOpen) onClose();
        onPress();
      }}
    />
  );
  return (
    <Sheet open={open} title={moving ? `Przenieś „${folderLabel(folder)}”` : folderLabel(folder)} onClose={onClose}>
      {moving ? (
        <>
          {parents.includes(null)
            ? option("Na najwyższy poziom", CornerLeftUp, () => actions.moveTo(folder, null))
            : null}
          <FolderOptions
            folders={parents.filter((parent): parent is FolderNode => parent !== null)}
            onSelect={(parent) => {
              onClose();
              actions.moveTo(folder, parent);
            }}
          />
        </>
      ) : (
        <>
          {canMarkAllRead(folder)
            ? option("Oznacz wszystkie jako przeczytane", CheckCheck, () => actions.markRead(folder))
            : null}
          {canHaveSubfolders(folder)
            ? option("Nowy podfolder", FolderPlus, () =>
                navigation.navigate("FolderName", { accountId, parent: folder.path }),
              )
            : null}
          {own
            ? option("Zmień nazwę", Pencil, () => navigation.navigate("FolderName", { accountId, folder: folder.path }))
            : null}
          {parents.length ? option("Przenieś folder", FolderInput, () => setMoving(true), true) : null}
          {own ? option("Usuń folder", Trash2, () => actions.remove(folder)) : null}
          {emptyLabel ? option(emptyLabel, Trash2, () => actions.empty(folder)) : null}
        </>
      )}
    </Sheet>
  );
}
