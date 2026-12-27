import type { MailTemplate } from "@aven/client";
import { editorText, templateGroups } from "@aven/client/display";
import { AppText, EmptyState, OptionItem, Sheet } from "@monorise-team/mobile/ui";
import LayoutTemplate from "lucide-react-native/icons/layout-template";
import ShieldAlert from "lucide-react-native/icons/shield-alert";
import { StyleSheet, View } from "react-native";
import { describeError } from "../api";
import { useTemplates } from "../queries";
import { ListSkeleton } from "./ListStatus";

const PREVIEW_LENGTH = 80;

/** Temat albo początek treści, żeby odróżnić szablony o podobnych nazwach. */
function preview({ name, subject, content }: MailTemplate): string {
  const text = subject && subject !== name ? subject : editorText(content).replace(/\s+/g, " ");
  return text.length > PREVIEW_LENGTH ? `${text.slice(0, PREVIEW_LENGTH).trimEnd()}…` : text;
}

export interface TemplateSheetProps {
  open: boolean;
  onClose: () => void;
  onChoose: (template: MailTemplate) => void;
}

/** Szablony do wstawienia w pisanej wiadomości; dodaje się je i zmienia w przeglądarce albo na komputerze. */
export function TemplateSheet({ open, onClose, onChoose }: TemplateSheetProps) {
  const { data: templates, error, isFetching, refetch } = useTemplates();
  const groups = templateGroups(templates ?? []);
  return (
    <Sheet open={open} title="Szablony" onClose={onClose}>
      {groups.map(({ label, items }) => (
        <View key={label}>
          <AppText variant="caption" accessibilityRole="header" style={styles.group}>
            {label}
          </AppText>
          {items.map((template) => (
            <OptionItem
              key={template.id}
              label={template.name}
              description={preview(template)}
              onPress={() => {
                onClose();
                onChoose(template);
              }}
            />
          ))}
        </View>
      ))}
      {groups.length ? null : templates ? (
        <EmptyState
          icon={LayoutTemplate}
          title="Nie masz jeszcze szablonów"
          description="Dodasz je w przeglądarce albo na komputerze, w „Ustawieniach”."
        />
      ) : error ? (
        <EmptyState
          icon={ShieldAlert}
          title="Nie udało się pobrać szablonów"
          description={describeError(error)}
          action={{ label: "Spróbuj ponownie", busy: isFetching, onPress: () => void refetch() }}
        />
      ) : (
        <ListSkeleton label="Wczytywanie szablonów" rows={3} />
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  group: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 4 },
});
