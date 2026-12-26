import { splitHistory, splitLinks } from "@aven/client/display";
import { AppText, Button, useMobileTheme } from "@monorise-team/mobile/ui";
import ChevronDown from "lucide-react-native/icons/chevron-down";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import { useState } from "react";
import { Linking, StyleSheet, View } from "react-native";

function Lines({ text }: { text: string }) {
  const { colors } = useMobileTheme();
  return (
    <AppText variant="secondary" selectable style={styles.text}>
      {splitLinks(text).map(({ text: part, href }, index) =>
        href ? (
          <AppText
            key={index}
            variant="secondary"
            accessibilityRole="link"
            onPress={() => void Linking.openURL(href).catch(() => null)}
            style={[styles.text, styles.link, { color: colors.accentText }]}
          >
            {part}
          </AppText>
        ) : (
          part
        ),
      )}
    </AppText>
  );
}

/** Wiadomość bez HTML; historia pod nową treścią jest zwinięta tak samo jak w wiadomościach HTML. */
export function MessageText({ text, foldHistory }: { text: string; foldHistory: boolean }) {
  const [open, setOpen] = useState(false);
  const message = foldHistory ? splitHistory(text) : { text, history: null };
  return (
    <View style={styles.message}>
      <Lines text={message.text} />
      {message.history === null ? null : (
        <>
          <Button
            size="sm"
            variant="outline"
            icon={open ? ChevronDown : ChevronRight}
            label={open ? "Ukryj cytowaną treść" : "Pokaż cytowaną treść"}
            onPress={() => setOpen(!open)}
            style={styles.toggle}
          />
          {open ? <Lines text={message.history} /> : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  message: { gap: 12, paddingHorizontal: 16, paddingBottom: 16 },
  text: { fontSize: 15, lineHeight: 23 },
  link: { textDecorationLine: "underline" },
  toggle: { alignSelf: "flex-start" },
});
