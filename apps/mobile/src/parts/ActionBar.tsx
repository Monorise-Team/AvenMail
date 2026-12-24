import { AppText, Card, useMobileTheme, type IconComponent } from "@monorise-team/mobile/ui";
import { Pressable, StyleSheet, View } from "react-native";

export interface Action {
  icon: IconComponent;
  /** Krótka nazwa pod ikoną. */
  label: string;
  /** Pełna nazwa dla czytnika ekranu, gdy krótka nie wystarczy. */
  description?: string;
  disabled?: boolean;
  onPress: () => void;
}

/** Działania na wiadomości pod kciukiem; wyglądają jak pasek zakładek, na którego miejscu stoją. */
export function ActionBar({ label, actions }: { label: string; actions: readonly Action[] }) {
  const { colors, radius } = useMobileTheme();
  return (
    <Card style={styles.card}>
      <View role="toolbar" aria-label={label} style={styles.actions}>
        {actions.map(({ icon: Icon, label: name, description, disabled = false, onPress }) => (
          <Pressable
            key={name}
            accessibilityRole="button"
            accessibilityLabel={description ?? name}
            accessibilityState={{ disabled }}
            disabled={disabled}
            onPress={onPress}
            style={({ pressed }) => [
              styles.action,
              { borderRadius: radius.row },
              pressed ? { backgroundColor: colors.pressed } : null,
              disabled ? styles.inactive : null,
            ]}
          >
            <Icon size={20} color={colors.textSecondary} />
            <AppText variant="secondary" numberOfLines={1} maxFontSizeMultiplier={1.4} style={styles.label}>
              {name}
            </AppText>
          </Pressable>
        ))}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { padding: 6 },
  actions: { flexDirection: "row", gap: 4 },
  action: { flex: 1, minHeight: 48, alignItems: "center", justifyContent: "center", gap: 3, paddingVertical: 6 },
  label: { fontSize: 11, lineHeight: 14, fontWeight: "500" },
  inactive: { opacity: 0.5 },
});
