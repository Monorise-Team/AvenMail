import type { Folder } from "@aven/client";
import { folderLabel } from "@aven/client/display";
import { OptionItem, useMobileTheme } from "@monorise-team/mobile/ui";
import { FolderIcon } from "./FolderIcon";

/** Foldery do wyboru w arkuszu „Przenieś do folderu”. */
export function FolderOptions({ folders, onSelect }: { folders: readonly Folder[]; onSelect: (path: string) => void }) {
  const { colors } = useMobileTheme();
  return folders.map((folder) => (
    <OptionItem
      key={folder.path}
      label={folderLabel(folder)}
      leading={<FolderIcon role={folder.role} color={colors.textSecondary} />}
      onPress={() => onSelect(folder.path)}
    />
  ));
}
