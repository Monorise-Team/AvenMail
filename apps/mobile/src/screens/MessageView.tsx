import { ApiError, type Attachment, type Message } from "@aven/client";
import {
  attachmentName,
  canSendMail,
  displayName,
  draftFromMessage,
  emptyDraft,
  folderLabel,
  formatAddresses,
  forwardDraft,
  listedAttachments,
  readerDate,
  replyDraft,
  splitLinks,
  type Draft,
} from "@aven/client/display";
import {
  AppText,
  Avatar,
  Card,
  EmptyState,
  IconButton,
  OptionItem,
  Screen,
  ScreenHeader,
  Sheet,
  useMobileTheme,
  type IconComponent,
} from "@monorise-team/mobile/ui";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import FolderInput from "lucide-react-native/icons/folder-input";
import Forward from "lucide-react-native/icons/forward";
import MailOpen from "lucide-react-native/icons/mail-open";
import Palette from "lucide-react-native/icons/palette";
import Pencil from "lucide-react-native/icons/pencil";
import Reply from "lucide-react-native/icons/reply";
import ReplyAll from "lucide-react-native/icons/reply-all";
import Star from "lucide-react-native/icons/star";
import Trash2 from "lucide-react-native/icons/trash-2";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Alert, Linking, ScrollView, StyleSheet, View } from "react-native";
import { describeError } from "../api";
import { useAppState } from "../app-state";
import { openAttachment } from "../files";
import type { MessageRef, RootStackParams } from "../navigation";
import { ActionBar, type Action } from "../parts/ActionBar";
import { AttachmentChip, AttachmentRow } from "../parts/AttachmentChip";
import { FolderIcon } from "../parts/FolderIcon";
import { HtmlMessage } from "../parts/HtmlMessage";
import { ListBanner, ListSkeleton } from "../parts/ListStatus";
import { useAccounts, useFolders, useMessage, useSetFlags, useTakeAway } from "../queries";

/** Wypełniona gwiazdka oznaczonej wiadomości, w tym samym kolorze co w przeglądarce. */
const FilledStar: IconComponent = ({ size }) => {
  const { colors } = useMobileTheme();
  return <Star size={size} color={colors.warning} fill={colors.warning} />;
};

/** Temat, nadawca, odbiorcy i data. */
function MessageHead({ message }: { message: Message }) {
  const sender = displayName(message.from);
  const recipients = [
    message.to.length > 0 ? `Do: ${formatAddresses(message.to)}` : null,
    message.cc.length > 0 ? `DW: ${formatAddresses(message.cc)}` : null,
    message.bcc.length > 0 ? `UDW: ${formatAddresses(message.bcc)}` : null,
  ].filter((line) => line !== null);
  return (
    <View style={styles.head}>
      <AppText variant="title" selectable style={styles.subject}>
        {message.subject || "(bez tematu)"}
      </AppText>
      <View style={styles.sender}>
        <Avatar name={sender} seed={message.from?.address ?? "?"} size={40} />
        <View style={styles.senderText}>
          <AppText selectable style={styles.senderName}>
            {sender}
          </AppText>
          {message.from && message.from.address !== sender ? (
            <AppText variant="muted" selectable numberOfLines={1}>
              {message.from.address}
            </AppText>
          ) : null}
          {recipients.map((line) => (
            <AppText key={line} variant="muted" selectable numberOfLines={2}>
              {line}
            </AppText>
          ))}
          <AppText variant="muted">{readerDate(message.date)}</AppText>
        </View>
      </View>
    </View>
  );
}

/** Załączniki; dotknięcie pobiera plik i pokazuje go w podglądzie telefonu. */
function Attachments({ message, messageRef }: { message: Message; messageRef: MessageRef }) {
  const { mutate, isPending, variables } = useMutation({
    mutationFn: (attachment: Attachment) => openAttachment(messageRef, attachment),
    onSuccess: (result) => {
      if (result === "no-app") Alert.alert("Nie ma czym otworzyć pliku", "Zainstaluj aplikację, która go obsługuje.");
    },
    onError: (error) =>
      Alert.alert(
        "Nie udało się otworzyć załącznika",
        error instanceof ApiError ? describeError(error) : "Sprawdź, czy w telefonie jest wolne miejsce.",
      ),
  });
  const attachments = listedAttachments(message);
  if (attachments.length === 0) return null;
  return (
    <AttachmentRow inset={8}>
      {attachments.map((attachment) => (
        <AttachmentChip
          key={attachment.id}
          name={attachmentName(attachment)}
          size={attachment.size}
          busy={isPending && variables.id === attachment.id}
          disabled={isPending}
          onOpen={() => mutate(attachment)}
        />
      ))}
    </AttachmentRow>
  );
}

function TextMessage({ text }: { text: string }) {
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
            style={[styles.link, { color: colors.accentText }]}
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

interface MessageContentProps {
  message: Message;
  messageRef: MessageRef;
  originalColors: boolean;
  onWriteTo?: (address: string) => void;
}

function MessageContent({ message, messageRef, originalColors, onWriteTo }: MessageContentProps) {
  if (message.html) {
    // Strona z treścią przewija się sama, więc długi temat i lista odbiorców nie mogą zabrać jej całego ekranu
    return (
      <>
        <ScrollView style={styles.htmlHead} alwaysBounceVertical={false}>
          <MessageHead message={message} />
        </ScrollView>
        <HtmlMessage html={message.html} originalColors={originalColors} onWriteTo={onWriteTo} />
        <Attachments message={message} messageRef={messageRef} />
      </>
    );
  }
  return (
    <>
      <ScrollView style={styles.fill}>
        <MessageHead message={message} />
        {message.text ? (
          <TextMessage text={message.text} />
        ) : (
          <AppText variant="muted" style={styles.text}>
            Ta wiadomość nie ma treści.
          </AppText>
        )}
      </ScrollView>
      <Attachments message={message} messageRef={messageRef} />
    </>
  );
}

/** Otwarta wiadomość: czytanie, odpowiedź, gwiazdka, przeniesienie i usunięcie. */
export function MessageView({ route, navigation }: NativeStackScreenProps<RootStackParams, "Message">) {
  const ref = route.params;
  const { capabilities } = useAppState();
  const { gap, colors } = useMobileTheme();
  const { data: message, error } = useMessage(ref);
  const account = useAccounts().data?.find((item) => item.id === ref.accountId);
  const { data: folders = [] } = useFolders(ref.accountId);
  const setFlags = useSetFlags(ref);
  const takeAway = useTakeAway(ref);
  const [moving, setMoving] = useState(false);
  const [originalColors, setOriginalColors] = useState(false);

  // Otwarta wiadomość staje się przeczytana
  const { mutate: changeFlags } = setFlags;
  const opened = useRef(false);
  useEffect(() => {
    if (!message || opened.current) return;
    opened.current = true;
    if (!message.seen) changeFlags({ seen: true });
  }, [message, changeFlags]);

  const folder = folders.find((item) => item.path === ref.folder);
  const trash = folders.find((item) => item.role === "trash");
  // „Oznaczone” i „Cała poczta” to widoki, a nie miejsca, do których da się coś przenieść
  const targets = folders.filter(
    (item) => item.path !== ref.folder && item.role !== "flagged" && item.role !== "all" && item.role !== "drafts",
  );
  const back = () => navigation.goBack();
  const write = (draft: Draft) => navigation.navigate("Compose", { accountId: ref.accountId, draft });

  const remove = () => {
    if (trash && trash.path !== ref.folder) {
      takeAway.mutate(null, { onSuccess: back });
      return;
    }
    Alert.alert("Usunąć na stałe?", "Tej wiadomości nie da się potem odzyskać.", [
      { text: "Anuluj", style: "cancel" },
      { text: "Usuń", style: "destructive", onPress: () => takeAway.mutate(null, { onSuccess: back }) },
    ]);
  };

  const canSend = canSendMail(capabilities) && account !== undefined;
  const actions: Action[] =
    message && !takeAway.isPending
      ? [
          ...(canSend
            ? message.draft
              ? [
                  {
                    icon: Pencil,
                    label: "Pisz dalej",
                    onPress: () =>
                      navigation.replace("Compose", {
                        accountId: ref.accountId,
                        draft: draftFromMessage(message, ref.folder),
                      }),
                  },
                ]
              : [
                  { icon: Reply, label: "Odpowiedz", onPress: () => write(replyDraft(message, account, false)) },
                  {
                    icon: ReplyAll,
                    label: "Wszystkim",
                    description: "Odpowiedz wszystkim",
                    onPress: () => write(replyDraft(message, account, true)),
                  },
                  {
                    icon: Forward,
                    label: "Przekaż",
                    description: "Przekaż dalej",
                    onPress: () => write(forwardDraft(message, ref.folder)),
                  },
                ]
            : []),
          {
            icon: FolderInput,
            label: "Przenieś",
            description: "Przenieś do folderu",
            disabled: targets.length === 0,
            onPress: () => setMoving(true),
          },
          { icon: Trash2, label: "Usuń", onPress: remove },
        ]
      : [];

  const problem = takeAway.error ?? setFlags.error;
  return (
    <Screen>
      <View style={[styles.fill, { padding: gap, gap }]}>
        <ScreenHeader title={folder ? folderLabel(folder) : "Wiadomość"} subtitle={account?.email} onBack={back}>
          {message ? (
            <>
              {message.html ? (
                <IconButton
                  icon={Palette}
                  label={originalColors ? "Kolory aplikacji" : "Oryginalne kolory"}
                  onPress={() => setOriginalColors(!originalColors)}
                />
              ) : null}
              <IconButton
                icon={message.flagged ? FilledStar : Star}
                label={message.flagged ? "Usuń gwiazdkę" : "Oznacz gwiazdką"}
                onPress={() => changeFlags({ flagged: !message.flagged })}
              />
              <IconButton
                icon={MailOpen}
                label="Oznacz jako nieprzeczytane"
                onPress={() => changeFlags({ seen: false }, { onSuccess: back })}
              />
            </>
          ) : null}
        </ScreenHeader>
        <Card fill>
          {problem ? <ListBanner tone="danger" message={describeError(problem)} /> : null}
          {message ? (
            <MessageContent
              message={message}
              messageRef={ref}
              originalColors={originalColors}
              onWriteTo={canSend ? (to) => write({ ...emptyDraft, to }) : undefined}
            />
          ) : error ? (
            <EmptyState icon={MailOpen} title="Nie udało się otworzyć wiadomości" description={describeError(error)} />
          ) : (
            <ListSkeleton label="Wczytywanie wiadomości" />
          )}
        </Card>
        {actions.length > 0 ? <ActionBar label="Działania na wiadomości" actions={actions} /> : null}
      </View>
      <Sheet open={moving} title="Przenieś do folderu" onClose={() => setMoving(false)}>
        {targets.map((target) => (
          <OptionItem
            key={target.path}
            label={folderLabel(target)}
            leading={<FolderIcon role={target.role} color={colors.textSecondary} />}
            onPress={() => {
              setMoving(false);
              takeAway.mutate(target.path, { onSuccess: back });
            }}
          />
        ))}
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  head: { padding: 16, gap: 12 },
  subject: { fontSize: 20, lineHeight: 26 },
  sender: { flexDirection: "row", gap: 12 },
  senderText: { flex: 1, gap: 1 },
  senderName: { fontWeight: "600" },
  htmlHead: { flexGrow: 0, maxHeight: "50%" },
  text: { paddingHorizontal: 16, paddingBottom: 16, fontSize: 15, lineHeight: 23 },
  link: { fontSize: 15, lineHeight: 23, textDecorationLine: "underline" },
});
