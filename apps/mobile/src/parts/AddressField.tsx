import {
  addressEntry,
  addressSuggestions,
  addressText,
  chipLabel,
  defaultSuggestion,
  editAddress,
  finishAddress,
  pickContact,
  removeAddress,
  typeAddress,
  type AddressChip,
  type AddressEntry,
} from "@aven/client/display";
import type { Contact } from "@aven/contracts";
import { AppText, TextField, useMobileTheme } from "@monorise-team/mobile/ui";
import CircleAlert from "lucide-react-native/icons/circle-alert";
import X from "lucide-react-native/icons/x";
import { useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View, type TextInput } from "react-native";
import { HeaderLabel } from "./FormField";
import { RowAvatar } from "./RowAvatar";

/** Klawiatura zabiera pół ekranu, więc podpowiedzi jest mniej niż na komputerze. */
const SUGGESTIONS = 4;

export interface AddressFieldProps {
  label: string;
  /** Początkowy tekst pola; później pole samo pamięta adresy i oddaje je przez `onChange`. */
  defaultValue: string;
  onChange: (value: string) => void;
  contacts: readonly Contact[];
  placeholder?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  /** Przycisk na końcu wiersza. */
  children?: ReactNode;
}

/** Pole odbiorców jak w przeglądarce: każdy adres to osobny element, a przy pisaniu są pod nim podpowiedzi. */
export function AddressField({
  label,
  defaultValue,
  onChange,
  contacts,
  placeholder,
  autoFocus,
  disabled,
  children,
}: AddressFieldProps) {
  const { colors, radius } = useMobileTheme();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [entry, setEntry] = useState(() => addressEntry(defaultValue));
  // Kolejne znaki przychodzą z klawiatury szybciej niż nowy stan, więc każda zmiana liczy się od najnowszego
  const latest = useRef(entry);
  const [focused, setFocused] = useState(false);

  const suggestions = focused ? addressSuggestions(entry, contacts).slice(0, SUGGESTIONS) : [];
  const first = suggestions[defaultSuggestion(entry, suggestions)];

  function change(next: AddressEntry) {
    latest.current = next;
    setEntry(next);
    onChange(addressText(next));
  }

  /** Return wybiera pierwszą podpowiedź albo kończy wpisany adres. */
  function submit() {
    const found = addressSuggestions(latest.current, contacts);
    const picked = found[defaultSuggestion(latest.current, found)];
    change(picked ? pickContact(latest.current, picked) : finishAddress(latest.current));
  }

  return (
    <View style={styles.section}>
      <View style={styles.line}>
        <HeaderLabel>{label}</HeaderLabel>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          style={[
            styles.box,
            {
              borderRadius: radius.row,
              borderColor: focused ? colors.accent : colors.border,
              backgroundColor: colors.control,
            },
          ]}
          contentContainerStyle={styles.content}
        >
          {entry.chips.map((chip, index) => (
            <Chip
              key={chipLabel(chip) + index}
              chip={chip}
              disabled={disabled}
              onEdit={() => {
                change(editAddress(latest.current, index));
                input.current?.focus();
              }}
              onRemove={() => change(removeAddress(latest.current, index))}
            />
          ))}
          <TextField
            ref={input}
            label={label}
            placeholder={entry.chips.length ? undefined : placeholder}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            autoFocus={autoFocus}
            disabled={disabled}
            submitBehavior="submit"
            value={entry.typing}
            onChangeText={(text) => change(typeAddress(latest.current, text))}
            onSubmitEditing={submit}
            onKeyPress={({ nativeEvent }) => {
              const { chips, typing } = latest.current;
              if (nativeEvent.key === "Backspace" && !typing && chips.length) {
                change(removeAddress(latest.current, chips.length - 1));
              }
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => {
              setFocused(false);
              if (latest.current.typing) change(finishAddress(latest.current));
            }}
            style={styles.input}
          />
        </ScrollView>
        {children}
      </View>
      {suggestions.length ? (
        <View
          role="list"
          aria-label="Podpowiedzi adresów"
          style={[
            styles.list,
            { borderRadius: radius.row, borderColor: colors.border, backgroundColor: colors.control },
          ]}
        >
          {suggestions.map((contact) => (
            <Pressable
              key={contact.address}
              accessibilityRole="button"
              accessibilityLabel={contact.name ? `${contact.name}, ${contact.address}` : contact.address}
              onPress={() => change(pickContact(latest.current, contact))}
              style={({ pressed }) => [
                styles.suggestion,
                pressed || contact === first ? { backgroundColor: pressed ? colors.pressed : colors.selected } : null,
              ]}
            >
              <RowAvatar name={contact.name ?? contact.address} seed={contact.address} />
              <View style={styles.person}>
                <AppText numberOfLines={1}>{contact.name ?? contact.address}</AppText>
                {contact.name ? (
                  <AppText variant="muted" numberOfLines={1}>
                    {contact.address}
                  </AppText>
                ) : null}
              </View>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Jeden adres w polu: osoba z krzyżykiem, a błędny adres z ikoną i dotknięciem do poprawienia. */
function Chip({
  chip,
  disabled,
  onEdit,
  onRemove,
}: {
  chip: AddressChip;
  disabled?: boolean;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const { colors, radius } = useMobileTheme();
  const name = chipLabel(chip);
  const invalid = chip.kind === "invalid";
  const text = (
    <AppText
      variant="secondary"
      numberOfLines={1}
      style={[styles.name, { color: invalid ? colors.dangerText : colors.text }]}
    >
      {name}
    </AppText>
  );
  return (
    <View
      style={[
        styles.chip,
        {
          borderRadius: radius.row,
          borderColor: invalid ? colors.danger : colors.border,
          backgroundColor: colors.screen,
        },
      ]}
    >
      {invalid ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Popraw niepoprawny adres ${name}`}
          disabled={disabled}
          onPress={onEdit}
          style={styles.edit}
        >
          <CircleAlert size={16} color={colors.dangerText} />
          {text}
        </Pressable>
      ) : (
        text
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Usuń adres ${name}`}
        disabled={disabled}
        hitSlop={8}
        onPress={onRemove}
        style={styles.remove}
      >
        <X size={14} color={colors.textMuted} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 6 },
  line: { flexDirection: "row", alignItems: "center", gap: 8 },
  box: { flex: 1, maxHeight: 112, borderWidth: 1 },
  content: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  input: {
    flex: 1,
    minWidth: 88,
    minHeight: 32,
    paddingHorizontal: 4,
    paddingVertical: 0,
    borderWidth: 0,
    backgroundColor: "transparent",
  },
  chip: { flexDirection: "row", alignItems: "center", maxWidth: "100%", height: 32, paddingLeft: 10, borderWidth: 1 },
  edit: { flexDirection: "row", alignItems: "center", flexShrink: 1, gap: 4 },
  name: { flexShrink: 1 },
  remove: { width: 28, height: 30, alignItems: "center", justifyContent: "center" },
  list: { borderWidth: 1, overflow: "hidden" },
  suggestion: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 48,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  person: { flex: 1 },
});
