import {
  canManageMailboxes,
  canSendMail,
  DISCONNECT_MAILBOX_TITLE,
  disconnectMailboxDescription,
  editorText,
  isPlainHtml,
  MAILBOX_DISCONNECTED_TOAST,
  MAILBOX_SAVED_TOAST,
  MAILBOX_SENDER_NAME_HINT,
  MAILBOX_SENDER_NAME_PLACEHOLDER,
  MAILBOX_SIGNATURE_HINT,
  MAILBOX_SIGNATURE_PLACEHOLDER,
  MAILBOX_SIGNATURE_TOO_LONG,
  readerDate,
  textToHtml,
} from "@aven/client/display";
import { MAX_SIGNATURE_LENGTH, type MailAccount } from "@aven/contracts";
import {
  AppText,
  Banner,
  Button,
  Card,
  Screen,
  ScreenHeader,
  useMobileTheme,
  useToast,
} from "@monorise-team/mobile/ui";
import { usePreventRemove } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import Unplug from "lucide-react-native/icons/unplug";
import { useEffect, useState } from "react";
import { Alert, KeyboardAvoidingView, ScrollView, StyleSheet, View } from "react-native";
import { client, describeError } from "../api";
import { useAppState } from "../app-state";
import type { RootStackParams } from "../navigation";
import { useOutbox } from "../outbox";
import { FieldLabel, FormField } from "../parts/FormField";
import { removeAccountQueries, useAccount, useAccounts } from "../queries";

const FORMATTED_SIGNATURE_NOTICE = "Ten podpis ma formatowanie. Zmienisz go w przeglądarce albo na komputerze.";

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailRow}>
      <AppText variant="muted" style={styles.detailLabel}>
        {label}
      </AppText>
      <AppText selectable>{value}</AppText>
    </View>
  );
}

/** Ustawienia skrzynki: nazwa nadawcy, zwykły podpis, dane połączenia i odłączanie. */
export function Mailbox({ navigation, route }: NativeStackScreenProps<RootStackParams, "Mailbox">) {
  const { accountId } = route.params;
  const { capabilities, openAccount } = useAppState();
  const { gap, radius } = useMobileTheme();
  const { toast } = useToast();
  const outbox = useOutbox();
  const queryClient = useQueryClient();
  const account = useAccounts().data?.find((item) => item.id === accountId);
  const isOpen = useAccount()?.id === accountId;

  const initialDisplayName = account?.displayName ?? "";
  const initialSignatureHtml = account?.signature ?? "";
  const plainSignature = isPlainHtml(initialSignatureHtml);
  const initialSignatureText = initialSignatureHtml ? editorText(initialSignatureHtml) : "";

  const [displayName, setDisplayName] = useState(initialDisplayName);
  const [signatureText, setSignatureText] = useState(initialSignatureText);
  const [disconnecting, setDisconnecting] = useState(false);
  const [leaving, setLeaving] = useState<"back" | "top" | null>(null);

  const canEdit = canSendMail(capabilities);
  const canDisconnect = canManageMailboxes(capabilities);
  const nextSignatureHtml = signatureText.trim() ? textToHtml(signatureText) : "";
  const signatureTooLong = plainSignature && textToHtml(signatureText).length > MAX_SIGNATURE_LENGTH;
  const changed =
    canEdit &&
    (displayName.trim() !== initialDisplayName.trim() || (plainSignature && signatureText !== initialSignatureText));

  const save = useMutation({
    mutationFn: () =>
      client.accounts.update(
        accountId,
        plainSignature ? { displayName, signature: nextSignatureHtml } : { displayName },
      ),
    onSuccess: (saved) => {
      queryClient.setQueryData<MailAccount[]>(["accounts"], (accounts) =>
        accounts?.map((item) => (item.id === saved.id ? saved : item)),
      );
      toast({ tone: "success", title: MAILBOX_SAVED_TOAST });
      setLeaving("back");
    },
  });

  const disconnect = useMutation({
    mutationFn: () => client.accounts.remove(accountId),
    onSuccess: () => {
      // Najpierw lista skrzynek, żeby otwarte pod spodem ekrany nie pytały o pocztę odłączonej
      queryClient.setQueryData<MailAccount[]>(["accounts"], (accounts) =>
        accounts?.filter((item) => item.id !== accountId),
      );
      if (isOpen) openAccount(null);
      removeAccountQueries(queryClient, accountId);
      void queryClient.invalidateQueries({ queryKey: ["accounts"] });
      toast({ tone: "success", title: MAILBOX_DISCONNECTED_TOAST });
      setLeaving("top");
    },
  });

  const busy = save.isPending || disconnecting;

  usePreventRemove(leaving === null && (busy || changed), ({ data }) => {
    if (busy) return;
    Alert.alert("Odrzucić zmiany?", "Niezapisane zmiany w ustawieniach skrzynki zostaną utracone.", [
      { text: "Zostań", style: "cancel" },
      { text: "Odrzuć", style: "destructive", onPress: () => navigation.dispatch(data.action) },
    ]);
  });

  useEffect(() => {
    if (leaving === "back") navigation.goBack();
    else if (leaving === "top") navigation.popToTop();
  }, [leaving, navigation]);

  if (!account) {
    return (
      <Screen>
        <View style={[styles.fill, { padding: gap, gap }]}>
          <ScreenHeader title="Skrzynka" onBack={() => navigation.goBack()} />
        </View>
      </Screen>
    );
  }

  const runDisconnect = async () => {
    setDisconnecting(true);
    try {
      if (!(await outbox.flush())) return;
      await disconnect.mutateAsync();
    } catch {
      // Błąd pokazuje baner pod przyciskiem odłączania
    } finally {
      setDisconnecting(false);
    }
  };

  const askDisconnect = () =>
    Alert.alert(DISCONNECT_MAILBOX_TITLE, disconnectMailboxDescription(account.email), [
      { text: "Anuluj", style: "cancel" },
      { text: "Odłącz", style: "destructive", onPress: () => void runDisconnect() },
    ]);

  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <View style={[styles.fill, { padding: gap, gap }]}>
          <ScreenHeader title="Skrzynka" subtitle={account.email} onBack={() => navigation.goBack()} />
          <ScrollView
            style={[styles.scroll, { borderRadius: radius.card }]}
            contentContainerStyle={{ gap }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {canEdit ? (
              <Card style={styles.card}>
                <AppText variant="heading">Nazwa nadawcy i podpis</AppText>
                <FormField
                  label="Nazwa nadawcy"
                  hint={MAILBOX_SENDER_NAME_HINT}
                  placeholder={MAILBOX_SENDER_NAME_PLACEHOLDER}
                  maxLength={120}
                  autoComplete="off"
                  autoCapitalize="words"
                  disabled={busy}
                  value={displayName}
                  onChangeText={setDisplayName}
                />
                {plainSignature ? (
                  <View style={styles.field}>
                    <FormField
                      label="Podpis"
                      hint={MAILBOX_SIGNATURE_HINT}
                      placeholder={MAILBOX_SIGNATURE_PLACEHOLDER}
                      multiline
                      numberOfLines={4}
                      textAlignVertical="top"
                      disabled={busy}
                      value={signatureText}
                      onChangeText={setSignatureText}
                      style={styles.signatureInput}
                    />
                    {signatureTooLong ? <Banner tone="danger" message={MAILBOX_SIGNATURE_TOO_LONG} /> : null}
                  </View>
                ) : (
                  <View style={styles.field}>
                    <FieldLabel>Podpis</FieldLabel>
                    <AppText variant="muted" selectable>
                      {initialSignatureText}
                    </AppText>
                    <AppText variant="muted">{FORMATTED_SIGNATURE_NOTICE}</AppText>
                  </View>
                )}
                {save.error ? <Banner tone="danger" message={describeError(save.error)} /> : null}
                <Button
                  label="Zapisz"
                  busy={save.isPending}
                  disabled={!changed || signatureTooLong || disconnecting}
                  onPress={() => save.mutate()}
                />
              </Card>
            ) : null}

            <Card style={styles.card}>
              <AppText variant="heading">Połączenie</AppText>
              <DetailRow label="Adres" value={account.email} />
              <DetailRow label="Odbieranie (IMAP)" value={`${account.imap.host}:${account.imap.port}`} />
              <DetailRow label="Wysyłanie (SMTP)" value={`${account.smtp.host}:${account.smtp.port}`} />
              {account.username ? <DetailRow label="Login" value={account.username} /> : null}
              <DetailRow label="Podłączona" value={readerDate(account.createdAt)} />
            </Card>

            {canDisconnect ? (
              <Card style={styles.card}>
                {disconnect.error ? <Banner tone="danger" message={describeError(disconnect.error)} /> : null}
                <Button
                  variant="danger"
                  icon={Unplug}
                  label="Odłącz skrzynkę"
                  busy={disconnecting}
                  disabled={save.isPending}
                  onPress={askDisconnect}
                />
              </Card>
            ) : null}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  scroll: { flex: 1, overflow: "hidden" },
  card: { gap: 16 },
  field: { gap: 6 },
  signatureInput: { minHeight: 108, textAlignVertical: "top" },
  detailRow: { gap: 2 },
  detailLabel: { fontWeight: "500" },
});
