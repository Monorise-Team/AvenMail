import type { MailTemplate } from "@aven/client";
import type { DraftRequest, MailAccount } from "@aven/contracts";
import {
  draftFiles,
  draftToSave,
  draftToSend,
  fillDraft,
  findField,
  insertTemplate,
  isEmptyDraft,
  recipientName,
  sameDraft,
  sizeProblem,
  swapSignatureText,
  type Draft,
  type TextRange,
} from "@aven/client/display";
import {
  AppText,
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
import ChevronsUpDown from "lucide-react-native/icons/chevrons-up-down";
import File from "lucide-react-native/icons/file";
import Image from "lucide-react-native/icons/image";
import LayoutTemplate from "lucide-react-native/icons/layout-template";
import Paperclip from "lucide-react-native/icons/paperclip";
import Send from "lucide-react-native/icons/send";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Pressable,
  StyleSheet,
  View,
  type TextInput,
} from "react-native";
import { client, describeError } from "../api";
import { useAppState } from "../app-state";
import { makePhoto, memoryFile, pickFiles, pickPhotos, tooLargeMessage, type PickedFiles } from "../files";
import { moveDraft, needsDraftMove } from "../move-draft";
import type { RootStackParams } from "../navigation";
import { useOutbox } from "../outbox";
import { AddressField } from "../parts/AddressField";
import { Attachments } from "../parts/Attachments";
import { HeaderField, HeaderLabel } from "../parts/FormField";
import { ListBanner } from "../parts/ListStatus";
import { RowAvatar } from "../parts/RowAvatar";
import { TemplateSheet } from "../parts/TemplateSheet";
import { useAccounts, useContacts, useRefreshLists } from "../queries";
import { templateText } from "../templates";

const SOURCES = [
  { icon: File, label: "Pliki", pick: pickFiles },
  { icon: Image, label: "Zdjęcia", pick: pickPhotos },
  { icon: Camera, label: "Zrób zdjęcie", pick: makePhoto },
];

/** Nowa wiadomość, odpowiedź albo przekazanie dalej zwykłym tekstem; formatowanie z komputera zostaje bez zmian. */
export function Compose({ route, navigation }: NativeStackScreenProps<RootStackParams, "Compose">) {
  const {
    accountId: initialAccountId,
    draft,
    problem: returnedProblem = null,
    undone = false,
    unsaved = false,
    reply = false,
  } = route.params;
  const { gap, colors, radius } = useMobileTheme();
  const { me } = useAppState();
  const { data: accounts = [] } = useAccounts();
  const [selectedAccountId, setSelectedAccountId] = useState(initialAccountId);
  const [baseline, setBaseline] = useState(draft);
  const [wasUnsaved, setWasUnsaved] = useState(unsaved);
  const [moving, setMoving] = useState(false);
  const [senderSheetOpen, setSenderSheetOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const account = accounts.find((item) => item.id === selectedAccountId);
  const refreshLists = useRefreshLists();
  const outbox = useOutbox();
  const { data: contacts = [] } = useContacts(selectedAccountId);
  const body = useRef<ComponentRef<typeof TextInput>>(null);
  const placedCursor = useRef(false);
  /** Ostatnie miejsce kursora w treści; przed pierwszym dotknięciem jej początek, nad podpisem i cytatem. */
  const cursor = useRef<TextRange>({ start: 0, end: 0 });
  const [value, setValue] = useState(draft);
  const [copyShown, setCopyShown] = useState(draft.cc !== "");
  const [blindCopyShown, setBlindCopyShown] = useState(draft.bcc !== "");
  const [problem, setProblem] = useState(returnedProblem);
  const [warning, setWarning] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const saveDraft = useMutation({
    mutationFn: ({ input, files }: { input: DraftRequest; files: Blob[] }) =>
      client.mail.saveDraft(selectedAccountId, input, files),
    onSuccess: () => void refreshLists(selectedAccountId),
  });
  const canChooseSender = !reply && accounts.length > 1;
  const busy = saveDraft.isPending || moving;
  const finished = submitted || saveDraft.isSuccess;

  const change = (next: Partial<Draft>) => setValue((current) => ({ ...current, ...next }));

  const changeSender = async (next: MailAccount) => {
    if (busy || !account || next.id === selectedAccountId) return;
    if (!needsDraftMove(value)) {
      const untouched = !wasUnsaved && !value.saved && isEmptyDraft(value, baseline);
      const nextValue =
        value.html === undefined ? { ...value, text: swapSignatureText(value.text, account, next) } : value;
      setSelectedAccountId(next.id);
      setValue(nextValue);
      // Sam nowy podpis to jeszcze nie jest zaczęta wiadomość
      if (untouched) setBaseline(nextValue);
      setProblem(null);
      return;
    }
    const previousId = account.id;
    setMoving(true);
    setProblem(null);
    setWarning(null);
    try {
      const result = await moveDraft({
        draft: value,
        previousAccount: account,
        nextAccount: next,
        download: (ref) => client.mail.attachment(previousId, ref.folder, ref.uid, ref.id),
        saveDraft: (input, files) => client.mail.saveDraft(next.id, input, files),
        deleteDraft: (ref) => client.mail.deleteDraft(previousId, ref),
        toFile: memoryFile,
        describeError,
      });
      if (!result.ok) {
        setProblem(result.error);
        return;
      }
      setSelectedAccountId(next.id);
      setValue(result.draft);
      setBaseline(result.draft);
      setWasUnsaved(false);
      setWarning(result.warning ?? null);
      void refreshLists(previousId);
      void refreshLists(next.id);
    } finally {
      setMoving(false);
    }
  };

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

  const chooseTemplate = (template: MailTemplate) => {
    const inserted = insertTemplate(value.text, cursor.current, templateText(template, me));
    // Następny szablon trafi pod ten, a pierwsze dotknięcie treści ustawi kursor tam, gdzie wskaże osoba
    cursor.current = { start: inserted.cursor, end: inserted.cursor };
    placedCursor.current = true;
    change({ text: inserted.text, html: undefined, subject: value.subject.trim() ? value.subject : template.subject });
    setProblem(null);
  };

  const changed = wasUnsaved || !sameDraft(value, baseline);
  // Szkic zostaje tylko w pamięci i na serwerze poczty, więc przy wyjściu pytamy o zapis
  const hasUnsavedChanges = changed && (Boolean(value.saved) || !isEmptyDraft(value, baseline));

  /** Zaznacza puste pole szablonu, żeby pisanie od razu je zastąpiło. */
  const selectInBody = ({ start, end }: TextRange) => {
    placedCursor.current = true;
    body.current?.focus();
    requestAnimationFrame(() => body.current?.setSelection(start, end));
  };

  const submit = () => {
    if (busy) return;
    const filled = fillDraft(value, { recipient: recipientName(value.to, contacts) });
    const ready = draftToSend(filled);
    if ("problem" in ready) {
      setProblem(ready.problem);
      const empty = ready.missing && findField(value.text, ready.missing);
      if (empty) selectInBody(empty);
      return;
    }
    outbox.send({
      accountId: selectedAccountId,
      draft: filled,
      reply,
      saved: Boolean(value.saved) && !hasUnsavedChanges && sameDraft(filled, value),
    });
    setSubmitted(true);
  };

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

  const error = problem ?? sizeProblem(value) ?? (saveDraft.error ? describeError(saveDraft.error) : null);
  const from = account ? (account.displayName ? `${account.displayName} <${account.email}>` : account.email) : null;
  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        {/* Osobny odstęp, bo klawiatura zastępuje dolny margines elementu powyżej */}
        <View style={[styles.fill, { padding: gap, gap }]}>
          <ScreenHeader
            title={value.subject || "Nowa wiadomość"}
            subtitle={!canChooseSender && from ? `Od: ${from}` : undefined}
            onBack={() => navigation.goBack()}
          >
            <IconButton
              icon={LayoutTemplate}
              label="Wstaw szablon"
              disabled={busy}
              onPress={() => {
                Keyboard.dismiss();
                setTemplatesOpen(true);
              }}
            />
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
              <Button size="sm" icon={Send} label="Wyślij" busy={busy} disabled={busy} onPress={submit} />
            </View>
          </ScreenHeader>
          <Card fill>
            {error ? <ListBanner tone="danger" message={error} /> : null}
            {warning ? <ListBanner tone="warning" message={warning} /> : null}
            {undone ? (
              <ListBanner
                message={
                  wasUnsaved ? "Wysłanie cofnięte." : "Wysłanie cofnięte. Wiadomość jest też w wersjach roboczych."
                }
              />
            ) : null}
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
              {canChooseSender && account ? (
                <View style={styles.senderRow}>
                  <HeaderLabel>Od</HeaderLabel>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Od: ${account.email}. Zmień`}
                    disabled={busy}
                    onPress={() => {
                      Keyboard.dismiss();
                      setSenderSheetOpen(true);
                    }}
                    style={({ pressed }) => [
                      styles.senderButton,
                      {
                        borderRadius: radius.row,
                        borderColor: colors.border,
                        backgroundColor: pressed ? colors.pressed : colors.control,
                      },
                      busy ? styles.disabled : null,
                    ]}
                  >
                    <View style={styles.senderText}>
                      <AppText numberOfLines={1}>{account.displayName ?? account.email}</AppText>
                      {account.displayName ? (
                        <AppText variant="muted" numberOfLines={1}>
                          {account.email}
                        </AppText>
                      ) : null}
                    </View>
                    <ChevronsUpDown size={16} color={colors.textMuted} />
                  </Pressable>
                </View>
              ) : null}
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
                  <Button size="sm" variant="secondary" label="DW" disabled={busy} onPress={() => setCopyShown(true)} />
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
                    <Button
                      size="sm"
                      variant="secondary"
                      label="UDW"
                      disabled={busy}
                      onPress={() => setBlindCopyShown(true)}
                    />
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
                  accountId={selectedAccountId}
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
                onSelectionChange={({ nativeEvent }) => {
                  // Nowy tekst przestawia kursor także w polu, w którym nikt nie pisze
                  if (body.current?.isFocused()) cursor.current = nativeEvent.selection;
                }}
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
      <Sheet open={senderSheetOpen} title="Wyślij z" onClose={() => setSenderSheetOpen(false)}>
        {accounts.map((item) => (
          <OptionItem
            key={item.id}
            label={item.displayName ?? item.email}
            description={item.displayName ? item.email : undefined}
            leading={<RowAvatar name={item.displayName ?? item.email} seed={item.email} />}
            selected={item.id === selectedAccountId}
            disabled={busy}
            onPress={() => {
              setSenderSheetOpen(false);
              void changeSender(item);
            }}
          />
        ))}
      </Sheet>
      <TemplateSheet open={templatesOpen} onClose={() => setTemplatesOpen(false)} onChoose={chooseTemplate} />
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
  senderRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  senderButton: {
    flex: 1,
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
  },
  senderText: { flex: 1 },
  disabled: { opacity: 0.5 },
});
