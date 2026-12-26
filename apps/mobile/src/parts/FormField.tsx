import { AppText, TextField, type TextFieldProps } from "@monorise-team/mobile/ui";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

export interface FormFieldProps extends TextFieldProps {
  /** Wyjaśnienie pod polem. */
  hint?: string;
}

/** Pole formularza z nazwą nad nim i podpowiedzią pod nim, jak w oknach w przeglądarce. */
export function FormField({ label, hint, ...props }: FormFieldProps) {
  return (
    <View style={styles.field}>
      <FieldLabel>{label}</FieldLabel>
      <TextField label={label} accessibilityHint={hint} {...props} />
      {hint ? (
        <AppText variant="muted" aria-hidden>
          {hint}
        </AppText>
      ) : null}
    </View>
  );
}

/** Nazwa nad polem; czytnik ekranu czyta ją już przy samym polu. */
export function FieldLabel({ children }: { children: string }) {
  return (
    <AppText variant="muted" style={styles.label} aria-hidden>
      {children}
    </AppText>
  );
}

export interface HeaderFieldProps extends TextFieldProps {
  /** Przycisk na końcu wiersza. */
  children?: ReactNode;
}

/** Nazwa po lewej stronie pola nagłówka; czytnik ekranu czyta ją już przy samym polu. */
export function HeaderLabel({ children }: { children: string }) {
  return (
    <AppText variant="muted" style={styles.headerLabel} aria-hidden>
      {children}
    </AppText>
  );
}

/** Pole nagłówka wiadomości: nazwa po lewej, np. „Do”, żeby zostało jak najwięcej miejsca na treść. */
export function HeaderField({ label, children, style, ...props }: HeaderFieldProps) {
  return (
    <View style={styles.header}>
      <HeaderLabel>{label}</HeaderLabel>
      <TextField label={label} {...props} style={[styles.headerInput, style]} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  label: { fontWeight: "500" },
  header: { flexDirection: "row", alignItems: "center", gap: 8 },
  headerLabel: { minWidth: 42 },
  headerInput: { flex: 1 },
});
