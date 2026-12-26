import { displayName, listDate } from "@aven/client/display";
import type { Folder, ThreadMessage } from "@aven/contracts";
import { AppText, Badge, Separator, useMobileTheme } from "@monorise-team/mobile/ui";
import Check from "lucide-react-native/icons/check";
import { Fragment } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import type { MessageRef } from "../navigation";
import { folderHint } from "../threads";
import { RowAvatar } from "./RowAvatar";

export interface ConversationRowsProps {
  items: readonly ThreadMessage[];
  current: Pick<MessageRef, "folder" | "uid">;
  originFolder: string;
  folders: readonly Folder[];
  unreadAtOpen: ReadonlySet<number>;
  visited: ReadonlySet<string>;
  onSelect: (item: ThreadMessage) => void;
}

/** Lista wszystkich wiadomości rozmowy od najstarszej do najnowszej w arkuszu „Rozmowa”. */
export function ConversationRows({
  items,
  current,
  originFolder,
  folders,
  unreadAtOpen,
  visited,
  onSelect,
}: ConversationRowsProps) {
  const { colors } = useMobileTheme();
  return (
    <View style={styles.list}>
      {items.map((item, index) => {
        const sender = displayName(item.from);
        const itemKey = `${item.folder}\0${item.uid}`;
        const selected = item.folder === current.folder && item.uid === current.uid;
        // Zachowujemy kropkę dla wiadomości nieprzeczytanych w chwili otwarcia rozmowy, dopóki osoba ich nie otworzy
        const unread =
          !selected &&
          (!item.seen || (item.folder === originFolder && unreadAtOpen.has(item.uid) && !visited.has(itemKey)));
        const hint = folderHint(folders, item.folder, originFolder);
        const date = listDate(item.date);
        const preview = item.preview || item.subject || "(bez tematu)";
        const label = [sender, hint, unread ? "Nieprzeczytana" : null, date, preview].filter(Boolean).join(". ");
        return (
          <Fragment key={itemKey}>
            {index > 0 ? <Separator /> : null}
            <Pressable
              role="radio"
              aria-checked={selected}
              aria-label={label}
              onPress={() => onSelect(item)}
              style={({ pressed }) => [
                styles.row,
                selected ? { backgroundColor: colors.selected } : pressed ? { backgroundColor: colors.pressed } : null,
              ]}
            >
              <View>
                <RowAvatar name={sender} seed={item.from?.address ?? "?"} />
                {unread ? (
                  <View
                    accessible
                    aria-label="Nieprzeczytana"
                    style={[styles.dot, { backgroundColor: colors.accent, borderColor: colors.sheet }]}
                  />
                ) : null}
              </View>
              <View style={styles.body}>
                <View style={styles.top}>
                  <AppText numberOfLines={1} style={[styles.sender, unread ? styles.unread : null]}>
                    {sender}
                  </AppText>
                  {hint ? <Badge label={hint} tone="neutral" /> : null}
                  <AppText variant="muted" style={styles.date}>
                    {date}
                  </AppText>
                </View>
                <AppText variant="muted" numberOfLines={1}>
                  {preview}
                </AppText>
              </View>
              {selected ? <Check size={18} color={colors.accentText} /> : null}
            </Pressable>
          </Fragment>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { paddingBottom: 8 },
  row: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  dot: { position: "absolute", top: -2, right: -2, width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
  body: { flex: 1, gap: 2 },
  top: { flexDirection: "row", alignItems: "center", gap: 8 },
  sender: { flex: 1 },
  unread: { fontWeight: "600" },
  date: { fontVariant: ["tabular-nums"] },
});
