import type { Folder } from "@aven/client";
import { NEWSLETTER_SORT_LABELS, NEWSLETTER_SORTS, newsletterFolders, type NewsletterSort } from "@aven/client/display";
import { AppText, OptionItem, Separator, Sheet } from "@monorise-team/mobile/ui";
import { StyleSheet } from "react-native";
import { FolderOptions } from "./FolderOptions";

export interface NewslettersViewSheetProps {
  open: boolean;
  sort: NewsletterSort;
  folder: string;
  /** Foldery pojedynczej skrzynki; brak przy spisie ze wszystkich skrzynek. */
  folders?: readonly Folder[];
  onSortChange: (sort: NewsletterSort) => void;
  onFolderChange: (folder: string) => void;
  onClose: () => void;
}

/** Arkusz „Widok newsletterów”: wybór kolejności oraz, w jednej skrzynce, folderu. */
export function NewslettersViewSheet({
  open,
  sort,
  folder,
  folders,
  onSortChange,
  onFolderChange,
  onClose,
}: NewslettersViewSheetProps) {
  return (
    <Sheet open={open} title="Widok newsletterów" onClose={onClose}>
      <AppText variant="caption" style={styles.sectionTitle}>
        Kolejność
      </AppText>
      {NEWSLETTER_SORTS.map((item) => (
        <OptionItem
          key={item}
          label={NEWSLETTER_SORT_LABELS[item]}
          selected={sort === item}
          onPress={() => {
            onSortChange(item);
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
          <FolderOptions
            folders={newsletterFolders(folders)}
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
