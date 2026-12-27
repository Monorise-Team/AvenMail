import type { Message, ThreadMessage } from "@aven/client";
import type { Address } from "@aven/contracts";
import {
  canSendMail,
  contactCardLabel,
  displayName,
  draftFromMessage,
  folderLabel,
  formatAddresses,
  forwardDraft,
  isForwarded,
  mayHaveThread,
  messageFiles,
  moveTargets,
  newDraft,
  readerDate,
  replyDraft,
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
import Archive from "lucide-react-native/icons/archive";
import Ellipsis from "lucide-react-native/icons/ellipsis";
import FolderInput from "lucide-react-native/icons/folder-input";
import Forward from "lucide-react-native/icons/forward";
import Info from "lucide-react-native/icons/info";
import MailOpen from "lucide-react-native/icons/mail-open";
import Palette from "lucide-react-native/icons/palette";
import Pencil from "lucide-react-native/icons/pencil";
import Reply from "lucide-react-native/icons/reply";
import ReplyAll from "lucide-react-native/icons/reply-all";
import Star from "lucide-react-native/icons/star";
import Trash2 from "lucide-react-native/icons/trash-2";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { describeError } from "../api";
import { useAppState } from "../app-state";
import { useMessageActions } from "../message-actions";
import type { MessageRef, RootStackParams } from "../navigation";
import { ActionBar, type Action } from "../parts/ActionBar";
import { Attachments } from "../parts/Attachments";
import { ConversationBar } from "../parts/ConversationBar";
import { ConversationRows } from "../parts/ConversationRows";
import { FolderOptions } from "../parts/FolderOptions";
import { HtmlMessage } from "../parts/HtmlMessage";
import { InvitationCard } from "../parts/InvitationCard";
import { ListSkeleton } from "../parts/ListStatus";
import { MessageDetails } from "../parts/MessageDetails";
import { MessageText } from "../parts/MessageText";
import { Unsubscribe } from "../parts/Unsubscribe";
import { useAccounts, useCachedThreadGroup, useFolders, useMessage, usePreloadNeighbours, useThread } from "../queries";
import { actionTargetUids, threadPosition, unreadUidsOnOpen } from "../threads";

type ActiveSheet = "move" | "more" | "details" | "conversation";

const SHEET_TITLES: Record<ActiveSheet, string> = {
  move: "Przenieś do folderu",
  more: "Więcej",
  details: "Szczegóły wiadomości",
  conversation: "Rozmowa",
};

/** Wypełniona gwiazdka oznaczonej wiadomości, w tym samym kolorze co w przeglądarce. */
const FilledStar: IconComponent = ({ size }) => {
  const { colors } = useMobileTheme();
  return <Star size={size} color={colors.warning} fill={colors.warning} />;
};

/** Temat, nadawca, odbiorcy i data, a pod nimi `children`. */
function MessageHead({
  message,
  onOpenContact,
  children,
}: {
  message: Message;
  onOpenContact?: (address: Address) => void;
  children?: ReactNode;
}) {
  const { colors } = useMobileTheme();
  const sender = displayName(message.from);
  const recipients = [
    message.to.length > 0 ? `Do: ${formatAddresses(message.to)}` : null,
    message.cc.length > 0 ? `DW: ${formatAddresses(message.cc)}` : null,
    message.bcc.length > 0 ? `UDW: ${formatAddresses(message.bcc)}` : null,
  ].filter((line) => line !== null);
  const senderIdentity = (
    <>
      <Avatar name={sender} seed={message.from?.address ?? "?"} size={40} />
      <View style={styles.senderText}>
        <AppText selectable={!(onOpenContact && message.from)} style={styles.senderName}>
          {sender}
        </AppText>
        {message.from && message.from.address !== sender ? (
          <AppText variant="muted" selectable={!(onOpenContact && message.from)} numberOfLines={1}>
            {message.from.address}
          </AppText>
        ) : null}
      </View>
    </>
  );
  return (
    <View style={styles.head}>
      <AppText variant="title" selectable style={styles.subject}>
        {message.subject || "(bez tematu)"}
      </AppText>
      <View style={styles.sender}>
        {onOpenContact && message.from ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={contactCardLabel(sender)}
            onPress={() => onOpenContact(message.from!)}
            style={({ pressed }) => [styles.senderButton, pressed && { backgroundColor: colors.pressed }]}
          >
            {senderIdentity}
          </Pressable>
        ) : (
          <View style={styles.senderButton}>{senderIdentity}</View>
        )}
        <View style={styles.senderMeta}>
          {recipients.map((line) => (
            <AppText key={line} variant="muted" selectable numberOfLines={2}>
              {line}
            </AppText>
          ))}
          <AppText variant="muted">{readerDate(message.date)}</AppText>
          {children}
        </View>
      </View>
    </View>
  );
}

interface MessageContentProps {
  message: Message;
  messageRef: MessageRef;
  originalColors: boolean;
  /** Brak, gdy z tej skrzynki nie można wysyłać. */
  onWriteTo?: (address: string) => void;
  onOpenContact?: (address: Address) => void;
}

function MessageContent({ message, messageRef, originalColors, onWriteTo, onOpenContact }: MessageContentProps) {
  const files = useMemo(() => messageFiles(message, messageRef.folder), [message, messageRef.folder]);
  const canSend = onWriteTo !== undefined;
  const attachments = <Attachments accountId={messageRef.accountId} files={files} inset={16} />;
  // Przy zaproszeniu pliki przewijają się z treścią, bo kafelek `invite.ics` zasłaniałby odpowiedzi
  const scrolledFiles = message.invitation !== undefined;
  const head = (
    <>
      <MessageHead message={message} onOpenContact={onOpenContact}>
        <Unsubscribe message={message} messageRef={messageRef} canSend={canSend} />
      </MessageHead>
      {message.invitation ? (
        <InvitationCard invitation={message.invitation} messageRef={messageRef} canSend={canSend} />
      ) : null}
    </>
  );
  if (message.html) {
    // Strona z treścią przewija się sama, więc długi temat i lista odbiorców nie mogą zabrać jej całego ekranu
    return (
      <>
        <ScrollView
          style={[styles.htmlHead, message.invitation ? styles.htmlHeadTall : null]}
          alwaysBounceVertical={false}
        >
          {head}
          {scrolledFiles ? attachments : null}
        </ScrollView>
        <HtmlMessage
          html={message.html}
          sender={message}
          originalColors={originalColors}
          foldHistory={!isForwarded(message.subject)}
          onWriteTo={onWriteTo}
        />
        {scrolledFiles ? null : attachments}
      </>
    );
  }
  return (
    <>
      <ScrollView style={styles.fill}>
        {head}
        {message.text ? (
          <MessageText text={message.text} foldHistory={!isForwarded(message.subject)} />
        ) : (
          <AppText variant="muted" style={styles.text}>
            Ta wiadomość nie ma treści.
          </AppText>
        )}
        {scrolledFiles ? attachments : null}
      </ScrollView>
      {scrolledFiles ? null : attachments}
    </>
  );
}

/** Otwarta wiadomość: rozmowa, szczegóły, odpowiedź, gwiazdka, przeniesienie i usunięcie. */
export function MessageView({ route, navigation }: NativeStackScreenProps<RootStackParams, "Message">) {
  const ref = route.params;
  const sceneKey = `${ref.folder}\0${ref.uid}`;
  const { capabilities, preferences } = useAppState();
  const { gap, colors } = useMobileTheme();
  const [originFolder] = useState(route.params.folder);
  const [visited, setVisited] = useState<ReadonlySet<string>>(
    () => new Set([`${route.params.folder}\0${route.params.uid}`]),
  );
  const { data: message, error } = useMessage(ref);
  const account = useAccounts().data?.find((item) => item.id === ref.accountId);
  const { data: folders = [] } = useFolders(ref.accountId);
  const folder = folders.find((item) => item.path === ref.folder);
  const folderRole = folder?.role ?? null;
  const threading = preferences.groupThreads && folderRole !== "drafts";
  const group = useCachedThreadGroup(ref, ref.folder === originFolder);
  // Zapisane raz przy otwarciu rozmowy, zanim pierwsza wiadomość stanie się przeczytana
  const [unreadAtOpen] = useState<ReadonlySet<number>>(
    () => new Set(group?.messages.filter((item) => !item.seen).map((item) => item.uid) ?? []),
  );
  const threadQuery = useThread(ref, threading, message !== undefined && mayHaveThread(message, group));
  const threadItems = threading ? threadQuery.data : undefined;
  const position = useMemo(() => threadPosition(threadItems, ref), [threadItems, ref]);
  const threadLoading = threading && threadQuery.isPending && (group?.messages.length ?? 0) > 1;
  usePreloadNeighbours(ref.accountId, position, message !== undefined);

  const back = () => navigation.goBack();
  const { archive, move, remove, setFlags } = useMessageActions([ref.accountId], ref.folder, back);
  const [originalColorsKey, setOriginalColorsKey] = useState<string | null>(null);
  // Treść zostaje po zamknięciu, żeby arkusz nie znikał pusty
  const [sheet, setSheet] = useState<{ kind: ActiveSheet; open: boolean }>({ kind: "more", open: false });
  const originalColors = originalColorsKey === sceneKey;
  const openSheet = (kind: ActiveSheet) => setSheet({ kind, open: true });
  const closeSheet = () => setSheet(({ kind }) => ({ kind, open: false }));

  // Otwarta wiadomość (i nieprzeczytana reszta wątku w folderze wejściowym) staje się przeczytana
  const markedReadKey = useRef<string | null>(null);
  useEffect(() => {
    if (!message || message.uid !== ref.uid || markedReadKey.current === sceneKey) return;
    markedReadKey.current = sceneKey;
    const uids = unreadUidsOnOpen({
      message,
      folder: ref.folder,
      originFolder,
      groupThreads: preferences.groupThreads,
      folderRole,
      group,
    });
    setFlags(uids, { seen: true });
  }, [message, ref.folder, ref.uid, sceneKey, originFolder, preferences.groupThreads, folderRole, group, setFlags]);

  const targets = moveTargets(folders, ref.folder);
  const targetUids = actionTargetUids({
    folder: ref.folder,
    originFolder,
    uid: ref.uid,
    groupThreads: preferences.groupThreads,
    folderRole,
    group,
  });
  const write = (draft: Draft, reply?: boolean) =>
    navigation.navigate("Compose", { accountId: ref.accountId, draft, reply });
  const stepTo = (target: ThreadMessage) => {
    closeSheet();
    if (target.folder === ref.folder && target.uid === ref.uid) return;
    setVisited((current) => new Set([...current, `${target.folder}\0${target.uid}`]));
    navigation.setParams({ accountId: ref.accountId, folder: target.folder, uid: target.uid });
  };

  const canSend = canSendMail(capabilities) && account !== undefined;
  const actions: Action[] = message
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
                { icon: Reply, label: "Odpowiedz", onPress: () => write(replyDraft(message, account, false), true) },
                {
                  icon: ReplyAll,
                  label: "Wszystkim",
                  description: "Odpowiedz wszystkim",
                  onPress: () => write(replyDraft(message, account, true), true),
                },
                {
                  icon: Forward,
                  label: "Przekaż",
                  description: "Przekaż dalej",
                  onPress: () => write(forwardDraft(message, ref.folder, account), true),
                },
              ]
          : []),
        {
          icon: FolderInput,
          label: "Przenieś",
          description: "Przenieś do folderu",
          disabled: targets.length === 0,
          onPress: () => openSheet("move"),
        },
        { icon: Trash2, label: "Usuń", onPress: () => remove(targetUids) },
      ]
    : [];

  return (
    <Screen>
      <View style={[styles.fill, { padding: gap, gap }]}>
        <ScreenHeader title={folder ? folderLabel(folder) : "Wiadomość"} subtitle={account?.email} onBack={back}>
          {message ? (
            <>
              {archive ? <IconButton icon={Archive} label="Archiwizuj" onPress={() => archive(targetUids)} /> : null}
              <IconButton
                icon={message.flagged ? FilledStar : Star}
                label={message.flagged ? "Usuń gwiazdkę" : "Oznacz gwiazdką"}
                onPress={() => setFlags([ref.uid], { flagged: !message.flagged })}
              />
              <IconButton icon={Ellipsis} label="Więcej" onPress={() => openSheet("more")} />
            </>
          ) : null}
        </ScreenHeader>
        <Card fill>
          {position || threadLoading ? (
            <ConversationBar position={position} onStep={stepTo} onOpenList={() => openSheet("conversation")} />
          ) : null}
          {message ? (
            <MessageContent
              key={sceneKey}
              message={message}
              messageRef={ref}
              originalColors={originalColors}
              onWriteTo={canSend ? (to) => write(newDraft(account, { to })) : undefined}
              onOpenContact={(address) =>
                navigation.navigate("Contact", { accountId: ref.accountId, folder: ref.folder, address })
              }
            />
          ) : error ? (
            <EmptyState icon={MailOpen} title="Nie udało się otworzyć wiadomości" description={describeError(error)} />
          ) : (
            <ListSkeleton label="Wczytywanie wiadomości" />
          )}
        </Card>
        {actions.length > 0 ? <ActionBar label="Działania na wiadomości" actions={actions} /> : null}
      </View>
      <Sheet open={sheet.open} title={SHEET_TITLES[sheet.kind]} onClose={closeSheet}>
        {sheet.kind === "move" ? (
          <FolderOptions
            folders={targets}
            onSelect={(path) => {
              closeSheet();
              move(targetUids, path);
            }}
          />
        ) : null}
        {sheet.kind === "more" && message ? (
          <>
            {message.html ? (
              <OptionItem
                label={originalColors ? "Kolory aplikacji" : "Oryginalne kolory"}
                leading={<Palette size={20} color={colors.textSecondary} />}
                onPress={() => {
                  setOriginalColorsKey(originalColors ? null : sceneKey);
                  closeSheet();
                }}
              />
            ) : null}
            <OptionItem
              label="Oznacz jako nieprzeczytane"
              leading={<MailOpen size={20} color={colors.textSecondary} />}
              onPress={() => {
                closeSheet();
                setFlags([ref.uid], { seen: false });
                back();
              }}
            />
            <OptionItem
              label="Szczegóły wiadomości"
              leading={<Info size={20} color={colors.textSecondary} />}
              onPress={() => openSheet("details")}
            />
          </>
        ) : null}
        {sheet.kind === "details" ? <MessageDetails messageRef={ref} /> : null}
        {sheet.kind === "conversation" && threadItems ? (
          <ConversationRows
            items={threadItems}
            current={ref}
            originFolder={originFolder}
            folders={folders}
            unreadAtOpen={unreadAtOpen}
            visited={visited}
            onSelect={stepTo}
          />
        ) : null}
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  head: { padding: 16, gap: 12 },
  subject: { fontSize: 20, lineHeight: 26 },
  sender: { gap: 4 },
  senderButton: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 10 },
  senderText: { flex: 1, gap: 1 },
  senderMeta: { paddingLeft: 52, gap: 1 },
  senderName: { fontWeight: "600" },
  htmlHead: { flexGrow: 0, maxHeight: "50%" },
  // Odpowiedź na zaproszenie ma być widoczna bez przewijania
  htmlHeadTall: { maxHeight: "70%" },
  text: { paddingHorizontal: 16, paddingBottom: 16, fontSize: 15, lineHeight: 23 },
});
