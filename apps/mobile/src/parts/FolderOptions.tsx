import type { FolderNode } from "@aven/client/display";
import { OptionItem, useMobileTheme } from "@monorise-team/mobile/ui";
import { FolderIcon } from "./FolderIcon";

/** Foldery do wyboru w arkuszu, np. „Przenieś do folderu”. Podfolder ma przed nazwą ścieżkę do niego. */
export function FolderOptions({
  folders,
  onSelect,
}: {
  folders: readonly FolderNode[];
  onSelect: (path: string) => void;
}) {
  const { colors } = useMobileTheme();
  return folders.map(({ folder, pathLabel }) => (
    <OptionItem
      key={folder.path}
      label={pathLabel}
      leading={<FolderIcon role={folder.role} color={colors.textSecondary} />}
      onPress={() => onSelect(folder.path)}
    />
  ));
}
