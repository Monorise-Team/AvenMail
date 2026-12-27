import {
  canShowStarredFirst,
  groupingLabel,
  LIST_FILTER_LABELS,
  LIST_FILTERS,
  LIST_GROUPINGS,
  STARRED_FIRST_LABEL,
  type ListFilter,
  type ListGrouping,
} from "@aven/client/display";
import type { FolderRole } from "@aven/contracts";
import { AppText, OptionItem, Separator, Sheet, SwitchItem } from "@monorise-team/mobile/ui";
import { StyleSheet } from "react-native";

export interface ListViewSheetProps {
  open: boolean;
  filter: ListFilter;
  grouping: ListGrouping;
  starredFirst: boolean;
  role: FolderRole | null | undefined;
  onFilterChange: (filter: ListFilter) => void;
  onGroupingChange: (grouping: ListGrouping) => void;
  onStarredFirstChange: (starredFirst: boolean) => void;
  onClose: () => void;
}

/** Arkusz „Widok listy”: wybór filtru wiadomości i sposobu grupowania listy. */
export function ListViewSheet({
  open,
  filter,
  grouping,
  starredFirst,
  role,
  onFilterChange,
  onGroupingChange,
  onStarredFirstChange,
  onClose,
}: ListViewSheetProps) {
  return (
    <Sheet open={open} title="Widok listy" onClose={onClose}>
      <AppText variant="caption" style={styles.sectionTitle}>
        Pokaż
      </AppText>
      {LIST_FILTERS.map((item) => (
        <OptionItem
          key={item}
          label={LIST_FILTER_LABELS[item]}
          selected={filter === item}
          onPress={() => {
            onFilterChange(item);
            onClose();
          }}
        />
      ))}
      <Separator />
      <AppText variant="caption" style={styles.sectionTitle}>
        Grupuj
      </AppText>
      {LIST_GROUPINGS.map((item) => (
        <OptionItem
          key={item}
          label={groupingLabel(item, role)}
          selected={grouping === item}
          onPress={() => {
            onGroupingChange(item);
            onClose();
          }}
        />
      ))}
      {canShowStarredFirst(role) ? (
        <>
          <Separator />
          <SwitchItem title={STARRED_FIRST_LABEL} value={starredFirst} onChange={onStarredFirstChange} />
        </>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  sectionTitle: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
});
