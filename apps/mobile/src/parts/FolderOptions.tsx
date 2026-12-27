import type { FolderNode } from "@aven/client/display";
import { OptionItem, useMobileTheme } from "@monorise-team/mobile/ui";
import { FolderIcon } from "./FolderIcon";

/** Foldery do wyboru w arkuszu, np. „Przenieś do folderu”. Podfolder ma przed nazwą ścieżkę do niego. */
export function FolderOptions({
  folders,
  selected,
  onSelect,
}: {
  folders: readonly FolderNode[];
  selected?: string | null;
  onSelect: (path: string) => void;
}) {
  const { colors } = useMobileTheme();
  return folders.map(({ folder, pathLabel }) => (
    <OptionItem
      key={folder.path}
      label={pathLabel}
      leading={
        <FolderIcon role={folder.role} color={selected === folder.path ? colors.accentText : colors.textSecondary} />
      }
      selected={selected !== undefined ? folder.path === selected : undefined}
      onPress={() => onSelect(folder.path)}
    />
  ));
}
