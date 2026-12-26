import type { DraftRequest, SendRequest } from "@aven/contracts";
import {
  draftFiles,
  draftToSave,
  draftToSend,
  isEmptyDraft,
  sameDraft,
  sizeProblem,
  type Draft,
} from "@aven/client/display";
import {
  Button,
  Card,
  IconButton,
  OptionItem,
  Screen,
  ScreenHeader,
  Sheet,
  TextField,
  useMobileTheme,
} from "@monorise-team/mobile/ui";
import { usePreventRemove } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useMutation } from "@tanstack/react-query";
import Camera from "lucide-react-native/icons/camera";
import File from "lucide-react-native/icons/file";
import Image from "lucide-react-native/icons/image";
import Paperclip from "lucide-react-native/icons/paperclip";
import Send from "lucide-react-native/icons/send";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Alert, Keyboard, KeyboardAvoidingView, Linking, StyleSheet, View, type TextInput } from "react-native";
import { client, describeError } from "../api";
import { makePhoto, pickFiles, pickPhotos, tooLargeMessage, type PickedFiles } from "../files";
import type { RootStackParams } from "../navigation";
import { AddressField } from "../parts/AddressField";
import { Attachments } from "../parts/Attachments";
import { HeaderField } from "../parts/FormField";
import { ListBanner } from "../parts/ListStatus";
import { useAccounts, useContacts, useRefreshContacts, useRefreshLists } from "../queries";

const SOURCES = [
  { icon: File, label: "Pliki", pick: pickFiles },
  { icon: Image, label: "Zdjęcia", pick: pickPhotos },
  { icon: Camera, label: "Zrób zdjęcie", pick: makePhoto },
];

/** Nowa wiadomość, odpowiedź albo przekazanie dalej zwykłym tekstem; formatowanie z komputera zostaje bez zmian. */
export function Compose({ route, navigation }: NativeStackScreenProps<RootStackParams, "Compose">) {
  const { accountId, draft } = route.params;
  const { gap, colors } = useMobileTheme();
  const account = useAccounts().data?.find((item) => item.id === accountId);
  const refreshLists = useRefreshLists();
  const refreshContacts = useRefreshContacts();
  const { data: contacts = [] } = useContacts(accountId);
  const body = useRef<ComponentRef<typeof TextInput>>(null);
  const placedCursor = useRef(false);
  const [value, setValue] = useState(draft);
  const [copyShown, setCopyShown] = useState(draft.cc !== "");
  const [blindCopyShown, setBlindCopyShown] = useState(draft.bcc !== "");
  const [problem, setProblem] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: ({ input, files }: { input: SendRequest; files: Blob[] }) => client.mail.send(accountId, input, files),
    onSuccess: () => {
      void refreshLists(accountId);
      void refreshContacts(accountId);
    },
  });
  const saveDraft = useMutation({
    mutationFn: ({ input, files }: { input: DraftRequest; files: Blob[] }) =>
      client.mail.saveDraft(accountId, input, files),
    onSuccess: () => void refreshLists(accountId),
  });
  const busy = send.isPending || saveDraft.isPending;
  const finished = send.isSuccess || saveDraft.isSuccess;

  const change = (next: Partial<Draft>) => setValue((current) => ({ ...current, ...next }));

  // Systemowe okno wyboru otwiera się nad arkuszem, który znika dopiero po nim: iPhone nie pokaże go nad zamykanym
  const [choosing, setChoosing] = useState(false);
  const add = useMutation({
    mutationFn: (pick: () => Promise<PickedFiles | null>) => pick(),
    onSuccess: (picked) => {
      if (!picked) {
        Alert.alert("AvenMail nie ma dostępu do aparatu", "Zgodę możesz włączyć w ustawieniach telefonu.", [
          { text: "Anuluj", style: "cancel" },
          { text: "Otwórz ustawienia", onPress: () => void Linking.openSettings() },
        ]);
        return;
      }
      if (picked.attachments.length) {
        setValue((current) => ({ ...current, attachments: [...current.attachments, ...picked.attachments] }));
      }
      setProblem(picked.tooLarge.length ? tooLargeMessage(picked.tooLarge) : null);
    },
    onError: () => setProblem("Nie udało się odczytać pliku. Spróbuj wybrać go jeszcze raz."),
    onSettled: () => setChoosing(false),
  });

  const submit = () => {
    const ready = draftToSend(value);
    if ("problem" in ready) {
      setProblem(ready.problem);
      return;
    }
    setProblem(null);
    send.mutate(ready);
  };

  // Szkic zostaje tylko w pamięci i na serwerze poczty, więc przy wyjściu pytamy o zapis
  const hasUnsavedChanges = !sameDraft(value, draft) && (Boolean(draft.saved) || !isEmptyDraft(value));
  usePreventRemove(!finished && (busy || hasUnsavedChanges), ({ data }) => {
    if (busy) return;
    Alert.alert("Zapisać wersję roboczą?", "Możesz zapisać tę wiadomość i wrócić do niej później.", [
      {
        text: "Zapisz wersję roboczą",
        onPress: () => {
          const ready = draftToSave(value);
          if ("problem" in ready) {
            setProblem(ready.problem);
            return;
          }
          setProblem(null);
          saveDraft.mutate(ready);
        },
      },
      { text: "Odrzuć", style: "destructive", onPress: () => navigation.dispatch(data.action) },
      { text: "Pisz dalej", style: "cancel" },
    ]);
  });
  useEffect(() => {
    if (finished) navigation.goBack();
  }, [finished, navigation]);

  const mutationError = send.error ?? saveDraft.error;
  const error = problem ?? sizeProblem(value) ?? (mutationError ? describeError(mutationError) : null);
  const from = account ? (account.displayName ? `${account.displayName} <${account.email}>` : account.email) : null;
  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        {/* Osobny odstęp, bo klawiatura zastępuje dolny margines elementu powyżej */}
        <View style={[styles.fill, { padding: gap, gap }]}>
          <ScreenHeader
            title={value.subject || "Nowa wiadomość"}
            subtitle={from ? `Od: ${from}` : undefined}
            onBack={() => navigation.goBack()}
          >
            <IconButton
              icon={Paperclip}
              label="Dodaj załącznik"
              disabled={busy}
              onPress={() => {
                Keyboard.dismiss();
                setChoosing(true);
              }}
            />
            <View style={styles.send}>
              <Button
                size="sm"
                icon={Send}
                label={send.isPending ? "Wysyłanie…" : "Wyślij"}
                busy={busy}
                onPress={submit}
              />
            </View>
          </ScreenHeader>
          <Card fill>
            {error ? <ListBanner tone="danger" message={error} /> : null}
            {draft.html === undefined ? null : (
              <ListBanner
                message={
                  value.html === undefined
                    ? "Treść wyjdzie jako zwykły tekst, bez formatowania z komputera."
                    : "Ta wiadomość ma formatowanie z komputera. Zmiana treści w telefonie je usunie."
                }
              />
            )}
            <View style={styles.form}>
              <AddressField
                label="Do"
                placeholder="Osoba albo adres"
                autoFocus={!draft.to}
                disabled={busy}
                defaultValue={draft.to}
                contacts={contacts}
                onChange={(to) => change({ to })}
              >
                {copyShown ? null : (
                  <Button size="sm" variant="secondary" label="DW" onPress={() => setCopyShown(true)} />
                )}
              </AddressField>
              {copyShown ? (
                <AddressField
                  label="DW"
                  autoFocus={draft.cc === ""}
                  disabled={busy}
                  defaultValue={draft.cc}
                  contacts={contacts}
                  onChange={(cc) => change({ cc })}
                >
                  {blindCopyShown ? null : (
                    <Button size="sm" variant="secondary" label="UDW" onPress={() => setBlindCopyShown(true)} />
                  )}
                </AddressField>
              ) : null}
              {blindCopyShown ? (
                <AddressField
                  label="UDW"
                  autoFocus={draft.bcc === ""}
                  disabled={busy}
                  defaultValue={draft.bcc}
                  contacts={contacts}
                  onChange={(bcc) => change({ bcc })}
                />
              ) : null}
              <HeaderField
                label="Temat"
                disabled={busy}
                value={value.subject}
                onChangeText={(subject) => change({ subject })}
              />
              {value.attachments.length > 0 ? (
                <Attachments
                  accountId={accountId}
                  files={draftFiles(value.attachments)}
                  disabled={busy}
                  onRemove={(removed) => {
                    setProblem(null);
                    change({ attachments: value.attachments.filter((_, index) => index !== removed) });
                  }}
                />
              ) : null}
              <TextField
                ref={body}
                label="Treść"
                placeholder="Treść wiadomości"
                multiline
                autoFocus={Boolean(draft.to)}
                disabled={busy}
                value={value.text}
                // Pole nie zna formatowania z komputera, więc zmieniona treść jest już zwykłym tekstem
                onChangeText={(text) => change({ text, html: undefined })}
                onFocus={() => {
                  // Odpowiedź piszemy nad cytatem, a telefon stawia kursor na końcu tekstu
                  if (placedCursor.current) return;
                  placedCursor.current = true;
                  requestAnimationFrame(() => body.current?.setSelection(0, 0));
                }}
                style={styles.fill}
              />
            </View>
          </Card>
        </View>
      </KeyboardAvoidingView>
      <Sheet
        open={choosing}
        title="Dodaj załącznik"
        onClose={() => {
          if (!add.isPending) setChoosing(false);
        }}
      >
        {SOURCES.map(({ icon: Icon, label, pick }) => (
          <OptionItem
            key={label}
            label={label}
            leading={<Icon size={20} color={colors.textSecondary} />}
            disabled={add.isPending}
            onPress={() => add.mutate(pick)}
          />
        ))}
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  send: { paddingRight: 6 },
  form: { flex: 1, padding: 12, gap: 8 },
});
