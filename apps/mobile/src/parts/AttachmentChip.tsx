import { formatSize } from "@aven/client/display";
import { AppText, IconButton, useMobileTheme } from "@monorise-team/mobile/ui";
import Paperclip from "lucide-react-native/icons/paperclip";
import X from "lucide-react-native/icons/x";
import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";

export interface AttachmentChipProps {
  name: string;
  size: number;
  /** Trwa pobieranie tego pliku. */
  busy?: boolean;
  disabled?: boolean;
  /** Dotknięcie otwiera plik. */
  onOpen?: () => void;
  /** Krzyżyk odpina plik od pisanej wiadomości. */
  onRemove?: () => void;
}

/** Plik przy wiadomości: nazwa i rozmiar. */
export function AttachmentChip({ name, size, busy = false, disabled = false, onOpen, onRemove }: AttachmentChipProps) {
  const { colors, radius } = useMobileTheme();
  const surface = { borderRadius: radius.row, borderColor: colors.border, backgroundColor: colors.control };
  const label = `${name}, ${formatSize(size)}`;
  const content = (
    <>
      {busy ? (
        <ActivityIndicator size={16} color={colors.textMuted} />
      ) : (
        <Paperclip size={16} color={colors.textMuted} />
      )}
      <AppText variant="secondary" numberOfLines={1} style={styles.name}>
        {name}
      </AppText>
      <AppText variant="muted">{formatSize(size)}</AppText>
    </>
  );
  if (onOpen) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Otwórz ${label}`}
        accessibilityState={{ busy, disabled }}
        disabled={disabled}
        onPress={onOpen}
        style={({ pressed }) => [styles.chip, surface, pressed ? { backgroundColor: colors.pressed } : null]}
      >
        {content}
      </Pressable>
    );
  }
  return (
    <View style={[styles.chip, surface, onRemove ? styles.removable : null]}>
      <View accessible accessibilityLabel={label} style={styles.content}>
        {content}
      </View>
      {onRemove ? (
        <IconButton icon={X} label={`Usuń załącznik ${name}`} disabled={disabled} onPress={onRemove} />
      ) : null}
    </View>
  );
}

/** Pliki w jednym przewijanym wierszu, żeby nie zabierały miejsca treści. */
export function AttachmentRow({ children, inset = 0 }: { children: ReactNode; inset?: number }) {
  return (
    <ScrollView
      horizontal
      style={styles.row}
      contentContainerStyle={[styles.list, { paddingHorizontal: inset, paddingBottom: inset }]}
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      role="list"
      aria-label="Załączniki"
    >
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { flexGrow: 0 },
  list: { gap: 8 },
  chip: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    borderWidth: 1,
  },
  removable: { paddingRight: 0, gap: 0 },
  content: { flexDirection: "row", alignItems: "center", gap: 8 },
  name: { maxWidth: 200 },
});
