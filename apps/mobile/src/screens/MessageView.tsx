import type { Message, ThreadMessage } from "@aven/client";
import {
  canSendMail,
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
  permanentRemovalQuestion,
  readerDate,
  removesPermanently,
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
import { Alert, ScrollView, StyleSheet, View } from "react-native";
import { describeError } from "../api";
import { useAppState } from "../app-state";
import type { MessageRef, RootStackParams } from "../navigation";
import { ActionBar, type Action } from "../parts/ActionBar";
import { Attachments } from "../parts/Attachments";
import { ConversationBar } from "../parts/ConversationBar";
import { ConversationRows } from "../parts/ConversationRows";
import { FolderIcon } from "../parts/FolderIcon";
import { HtmlMessage } from "../parts/HtmlMessage";
import { ListBanner, ListSkeleton } from "../parts/ListStatus";
import { MessageDetails } from "../parts/MessageDetails";
import { MessageText } from "../parts/MessageText";
import { Unsubscribe } from "../parts/Unsubscribe";
import {
  useAccounts,
  useCachedThreadGroup,
  useChangeMessages,
  useFolders,
  useMessage,
  usePreloadNeighbours,
  useThread,
} from "../queries";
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
function MessageHead({ message, children }: { message: Message; children?: ReactNode }) {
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
}

function MessageContent({ message, messageRef, originalColors, onWriteTo }: MessageContentProps) {
  const files = useMemo(() => messageFiles(message, messageRef.folder), [message, messageRef.folder]);
  const head = (
    <MessageHead message={message}>
      <Unsubscribe message={message} messageRef={messageRef} canSend={onWriteTo !== undefined} />
    </MessageHead>
  );
  if (message.html) {
    // Strona z treścią przewija się sama, więc długi temat i lista odbiorców nie mogą zabrać jej całego ekranu
    return (
      <>
        <ScrollView style={styles.htmlHead} alwaysBounceVertical={false}>
          {head}
        </ScrollView>
        <HtmlMessage
          html={message.html}
          originalColors={originalColors}
          foldHistory={!isForwarded(message.subject)}
          onWriteTo={onWriteTo}
        />
        <Attachments accountId={messageRef.accountId} files={files} inset={16} />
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
      </ScrollView>
      <Attachments accountId={messageRef.accountId} files={files} inset={16} />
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

  const setFlags = useChangeMessages(ref.accountId);
  const takeAway = useChangeMessages(ref.accountId);
  const [originalColorsKey, setOriginalColorsKey] = useState<string | null>(null);
  // Treść zostaje po zamknięciu, żeby arkusz nie znikał pusty
  const [sheet, setSheet] = useState<{ kind: ActiveSheet; open: boolean }>({ kind: "more", open: false });
  const originalColors = originalColorsKey === sceneKey;
  const openSheet = (kind: ActiveSheet) => setSheet({ kind, open: true });
  const closeSheet = () => setSheet(({ kind }) => ({ kind, open: false }));

  // Otwarta wiadomość (i nieprzeczytana reszta wątku w folderze wejściowym) staje się przeczytana
  const { mutate: changeFlags } = setFlags;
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
    if (uids.length > 0) changeFlags({ folder: ref.folder, uids, action: { type: "flags", seen: true } });
  }, [message, ref.folder, ref.uid, sceneKey, originFolder, preferences.groupThreads, folderRole, group, changeFlags]);

  const targets = moveTargets(folders, ref.folder);
  const targetUids = actionTargetUids({
    folder: ref.folder,
    originFolder,
    uid: ref.uid,
    groupThreads: preferences.groupThreads,
    folderRole,
    group,
  });
  const back = () => navigation.goBack();
  const write = (draft: Draft) => navigation.navigate("Compose", { accountId: ref.accountId, draft });
  const stepTo = (target: ThreadMessage) => {
    closeSheet();
    if (target.folder === ref.folder && target.uid === ref.uid) return;
    setFlags.reset();
    takeAway.reset();
    setVisited((current) => new Set([...current, `${target.folder}\0${target.uid}`]));
    navigation.setParams({ accountId: ref.accountId, folder: target.folder, uid: target.uid });
  };

  const remove = () => {
    const run = () =>
      takeAway.mutate({ folder: ref.folder, uids: targetUids, action: { type: "delete" } }, { onSuccess: back });
    if (!removesPermanently(folders, ref.folder)) {
      run();
      return;
    }
    Alert.alert("Usunąć na stałe?", permanentRemovalQuestion(targetUids.length), [
      { text: "Anuluj", style: "cancel" },
      { text: "Usuń", style: "destructive", onPress: run },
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
                    onPress: () => write(forwardDraft(message, ref.folder, account)),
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
              <IconButton
                icon={message.flagged ? FilledStar : Star}
                label={message.flagged ? "Usuń gwiazdkę" : "Oznacz gwiazdką"}
                onPress={() =>
                  changeFlags({
                    folder: ref.folder,
                    uids: [ref.uid],
                    action: { type: "flags", flagged: !message.flagged },
                  })
                }
              />
              <IconButton icon={Ellipsis} label="Więcej" onPress={() => openSheet("more")} />
            </>
          ) : null}
        </ScreenHeader>
        <Card fill>
          {position || threadLoading ? (
            <ConversationBar position={position} onStep={stepTo} onOpenList={() => openSheet("conversation")} />
          ) : null}
          {problem ? <ListBanner tone="danger" message={describeError(problem)} /> : null}
          {message ? (
            <MessageContent
              key={sceneKey}
              message={message}
              messageRef={ref}
              originalColors={originalColors}
              onWriteTo={canSend ? (to) => write(newDraft(account, { to })) : undefined}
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
        {sheet.kind === "move"
          ? targets.map((target) => (
              <OptionItem
                key={target.path}
                label={folderLabel(target)}
                leading={<FolderIcon role={target.role} color={colors.textSecondary} />}
                onPress={() => {
                  closeSheet();
                  takeAway.mutate(
                    { folder: ref.folder, uids: targetUids, action: { type: "move", to: target.path } },
                    { onSuccess: back },
                  );
                }}
              />
            ))
          : null}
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
                changeFlags(
                  { folder: ref.folder, uids: [ref.uid], action: { type: "flags", seen: false } },
                  { onSuccess: back },
                );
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
  sender: { flexDirection: "row", gap: 12 },
  senderText: { flex: 1, gap: 1 },
  senderName: { fontWeight: "600" },
  htmlHead: { flexGrow: 0, maxHeight: "50%" },
  text: { paddingHorizontal: 16, paddingBottom: 16, fontSize: 15, lineHeight: 23 },
});
