import type { ThreadMessage } from "@aven/client";
import { AppText, IconButton, Separator, useMobileTheme } from "@monorise-team/mobile/ui";
import ChevronLeft from "lucide-react-native/icons/chevron-left";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import { Pressable, StyleSheet, View } from "react-native";
import { threadPositionLabel, type ThreadPosition } from "../threads";

export interface ConversationBarProps {
  /** `null`, dopóki rozmowa się wczytuje: pasek trzyma miejsce, żeby treść się nie przesuwała. */
  position: ThreadPosition | null;
  onOpenList: () => void;
  onStep: (target: ThreadMessage) => void;
}

/** Pasek nawigacji po rozmowie: starsza, „2 z 5 w rozmowie” (otwiera arkusz) i nowsza. */
export function ConversationBar({ position, onOpenList, onStep }: ConversationBarProps) {
  const { colors, radius } = useMobileTheme();
  const label = position ? threadPositionLabel(position) : "Rozmowa";
  const older = position?.older;
  const newer = position?.newer;
  return (
    <>
      <View style={styles.bar}>
        <IconButton
          icon={ChevronLeft}
          label="Starsza wiadomość"
          disabled={!older}
          onPress={() => {
            if (older) onStep(older);
          }}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityHint="Otwiera listę wiadomości w rozmowie"
          accessibilityState={{ busy: !position }}
          disabled={!position}
          onPress={onOpenList}
          style={({ pressed }) => [
            styles.center,
            { borderRadius: radius.control },
            pressed ? { backgroundColor: colors.pressed } : null,
          ]}
        >
          <AppText variant="secondary" numberOfLines={1} style={styles.label}>
            {label}
          </AppText>
        </Pressable>
        <IconButton
          icon={ChevronRight}
          label="Nowsza wiadomość"
          disabled={!newer}
          onPress={() => {
            if (newer) onStep(newer);
          }}
        />
      </View>
      <Separator />
    </>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "center", paddingHorizontal: 4, paddingVertical: 2 },
  center: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  label: { fontWeight: "500", fontVariant: ["tabular-nums"] },
});
