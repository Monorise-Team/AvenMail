import type { Folder } from "@aven/client";
import {
  FILE_PERIOD_LABELS,
  FILE_PERIODS,
  folderNodes,
  MAIN_FOLDERS_LABEL,
  type FilePeriod,
} from "@aven/client/display";
import { AppText, OptionItem, Separator, Sheet, useMobileTheme } from "@monorise-team/mobile/ui";
import { StyleSheet } from "react-native";
import { FolderIcon } from "./FolderIcon";
import { FolderOptions } from "./FolderOptions";

export interface FilesScopeSheetProps {
  open: boolean;
  period: FilePeriod;
  folder: string | null;
  /** Foldery pojedynczej skrzynki; brak przy spisie ze wszystkich skrzynek. */
  folders?: readonly Folder[];
  onPeriodChange: (period: FilePeriod) => void;
  onFolderChange: (folder: string | null) => void;
  onClose: () => void;
}

/** Arkusz „Zakres plików”: wybór okresu oraz, w jednej skrzynce, folderu. */
export function FilesScopeSheet({
  open,
  period,
  folder,
  folders,
  onPeriodChange,
  onFolderChange,
  onClose,
}: FilesScopeSheetProps) {
  const { colors } = useMobileTheme();
  return (
    <Sheet open={open} title="Zakres plików" onClose={onClose}>
      <AppText variant="caption" style={styles.sectionTitle}>
        Okres
      </AppText>
      {FILE_PERIODS.map((item) => (
        <OptionItem
          key={item}
          label={FILE_PERIOD_LABELS[item]}
          selected={period === item}
          onPress={() => {
            onPeriodChange(item);
            onClose();
          }}
        />
      ))}
      {folders ? (
        <>
          <Separator />
          <AppText variant="caption" style={styles.sectionTitle}>
            Folder
          </AppText>
          <OptionItem
            label={MAIN_FOLDERS_LABEL}
            leading={<FolderIcon role={null} color={colors.textSecondary} />}
            selected={folder === null}
            onPress={() => {
              onFolderChange(null);
              onClose();
            }}
          />
          <FolderOptions
            folders={folderNodes(folders)}
            selected={folder}
            onSelect={(path) => {
              onFolderChange(path);
              onClose();
            }}
          />
        </>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  sectionTitle: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
});
