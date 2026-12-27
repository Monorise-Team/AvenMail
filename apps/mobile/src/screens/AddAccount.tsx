import type { MailAccountInput } from "@aven/client";
import { canSendMail } from "@aven/client/display";
import { detectProvider, guessServers, type Security, type ServerSettings } from "@aven/contracts";
import {
  AppText,
  Banner,
  Button,
  Card,
  Screen,
  ScreenHeader,
  SegmentedControl,
  useMobileTheme,
} from "@monorise-team/mobile/ui";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, KeyboardAvoidingView, ScrollView, StyleSheet, View, type TextInputProps } from "react-native";
import { client, describeError } from "../api";
import { useAppState } from "../app-state";
import type { RootStackParams } from "../navigation";
import { FieldLabel, FormField } from "../parts/FormField";
import { companySignatureQuery } from "../queries";

interface ServerForm {
  host: string;
  port: string;
  security: Security;
}

const SECURITY: readonly { key: Security; label: string }[] = [
  { key: "ssl", label: "SSL/TLS" },
  { key: "starttls", label: "STARTTLS" },
  { key: "none", label: "Brak" },
];

/** Adresy i hasła telefon ma przyjąć dosłownie, bez poprawek i podpowiedzi. */
const PLAIN_INPUT: TextInputProps = { autoCapitalize: "none", autoCorrect: false, autoComplete: "off" };

const toForm = ({ host, port, security }: ServerSettings): ServerForm => ({ host, port: String(port), security });
const toSettings = ({ host, port, security }: ServerForm): ServerSettings => ({
  host: host.trim(),
  port: Number(port),
  security,
});

function ServerFields({
  label,
  value,
  onChange,
}: {
  label: string;
  value: ServerForm;
  onChange: (value: ServerForm) => void;
}) {
  return (
    <View style={styles.group}>
      <AppText variant="caption" accessibilityRole="header">
        {label}
      </AppText>
      <View style={styles.server}>
        <View style={styles.host}>
          <FormField
            {...PLAIN_INPUT}
            label="Serwer"
            keyboardType="url"
            value={value.host}
            onChangeText={(host) => onChange({ ...value, host })}
          />
        </View>
        <View style={styles.port}>
          <FormField
            label="Port"
            keyboardType="number-pad"
            maxLength={5}
            value={value.port}
            onChangeText={(port) => onChange({ ...value, port: port.replace(/\D/g, "") })}
          />
        </View>
      </View>
      <View style={styles.security}>
        <FieldLabel>Szyfrowanie</FieldLabel>
        <SegmentedControl
          label={`Szyfrowanie, ${label}`}
          options={SECURITY}
          value={value.security}
          onChange={(security) => onChange({ ...value, security })}
        />
      </View>
    </View>
  );
}

/** Dodawanie skrzynki: adres, hasło i serwery podpowiadane dla znanych dostawców; serwer od razu próbuje połączenia. */
export function AddAccount({ navigation }: NativeStackScreenProps<RootStackParams, "AddAccount">) {
  const { capabilities, openAccount } = useAppState();
  const { gap, radius } = useMobileTheme();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [imap, setImap] = useState<ServerForm>({ host: "", port: "993", security: "ssl" });
  const [smtp, setSmtp] = useState<ServerForm>({ host: "", port: "465", security: "ssl" });
  const [serversShown, setServersShown] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: (input: MailAccountInput) => client.accounts.create(input),
    onSuccess: async (account) => {
      await queryClient.invalidateQueries({ queryKey: ["accounts"] });
      openAccount(account.id);
      // Skrzynka jest już dodana, więc nieudane pobranie podpisu niczego nie zatrzymuje
      const signature = canSendMail(capabilities)
        ? await queryClient.fetchQuery(companySignatureQuery).catch(() => null)
        : null;
      if (!signature) {
        navigation.goBack();
        return;
      }
      Alert.alert("Firma ma wspólny podpis", "Zobacz, jak wygląda z Twoimi danymi, i wstaw go do tej skrzynki.", [
        { text: "Nie teraz", style: "cancel", onPress: () => navigation.goBack() },
        {
          text: "Zobacz podpis",
          onPress: () => navigation.replace("Mailbox", { accountId: account.id, companySignature: true }),
        },
      ]);
    },
  });

  const fillServers = () => {
    const address = email.trim();
    const preset = detectProvider(address);
    const servers = preset ?? guessServers(address);
    if (servers) {
      setImap(toForm(servers.imap));
      setSmtp(toForm(servers.smtp));
    }
    setNote(preset?.note ?? null);
  };

  const complete = [email, password, imap.host, imap.port, smtp.host, smtp.port].every((value) => value.trim() !== "");
  const submit = () =>
    create.mutate({
      email: email.trim(),
      password,
      displayName: displayName.trim() || undefined,
      username: username.trim() || undefined,
      imap: toSettings(imap),
      smtp: toSettings(smtp),
    });

  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        {/* Osobny odstęp, bo klawiatura zastępuje dolny margines elementu powyżej */}
        <View style={[styles.fill, { padding: gap, gap }]}>
          <ScreenHeader title="Dodaj skrzynkę" onBack={() => navigation.goBack()} />
          <ScrollView
            style={[styles.scroll, { borderRadius: radius.card }]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Card style={styles.form}>
              <AppText variant="muted">
                AvenMail łączy się z Twoją pocztą przez IMAP i SMTP. Hasło trzymamy zaszyfrowane, a treści maili nie
                zapisujemy na serwerze.
              </AppText>
              <FormField
                {...PLAIN_INPUT}
                label="Adres e-mail"
                placeholder="anna@acme.com"
                keyboardType="email-address"
                autoFocus
                value={email}
                onChangeText={setEmail}
                onBlur={fillServers}
              />
              <FormField
                {...PLAIN_INPUT}
                label="Hasło"
                secureTextEntry
                hint={note ?? "Hasło do skrzynki albo hasło aplikacji."}
                value={password}
                onChangeText={setPassword}
              />
              <FormField
                label="Nazwa nadawcy"
                placeholder="Anna Kowalska"
                autoComplete="off"
                autoCapitalize="words"
                value={displayName}
                onChangeText={setDisplayName}
              />
              <Button
                variant="secondary"
                label={serversShown ? "Ukryj ustawienia serwerów" : "Ustawienia serwerów"}
                onPress={() => setServersShown((shown) => !shown)}
              />
              {serversShown ? (
                <>
                  <FormField
                    {...PLAIN_INPUT}
                    label="Login (gdy inny niż adres)"
                    value={username}
                    onChangeText={setUsername}
                  />
                  <ServerFields label="Odbieranie (IMAP)" value={imap} onChange={setImap} />
                  <ServerFields label="Wysyłanie (SMTP)" value={smtp} onChange={setSmtp} />
                </>
              ) : null}
              {create.error ? <Banner tone="danger" message={describeError(create.error)} /> : null}
              <Button
                label={create.isPending ? "Sprawdzam połączenie…" : "Połącz"}
                busy={create.isPending}
                disabled={!complete}
                onPress={submit}
              />
            </Card>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  // Przewinięta karta kończy się zaokrągleniem, jak karty na pozostałych ekranach
  scroll: { flex: 1, overflow: "hidden" },
  form: { gap: 16 },
  group: { gap: 10 },
  server: { flexDirection: "row", gap: 8 },
  host: { flex: 1 },
  port: { width: 88 },
  security: { gap: 6 },
});
