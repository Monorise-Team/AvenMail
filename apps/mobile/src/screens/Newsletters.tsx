import {
  ALL_MAILBOXES_LABEL,
  canSendMail,
  contactFromQuery,
  folderLabel,
  listDate,
  mailboxNames,
  messagesOf,
  newestMessage,
  newsletterSenders,
  NEWSLETTERS_LABEL,
  rowNumber,
  unsubscribeSteps,
  type NewsletterSender,
  type NewsletterSort,
} from "@aven/client/display";
import {
  AppText,
  Button,
  Card,
  EmptyState,
  IconButton,
  OptionItem,
  Screen,
  ScreenHeader,
  Separator,
  Sheet,
  TextField,
  useMobileTheme,
} from "@monorise-team/mobile/ui";
import { useIsFocused } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import Archive from "lucide-react-native/icons/archive";
import Check from "lucide-react-native/icons/check";
import Ellipsis from "lucide-react-native/icons/ellipsis";
import Mail from "lucide-react-native/icons/mail";
import MailOpen from "lucide-react-native/icons/mail-open";
import MailX from "lucide-react-native/icons/mail-x";
import Newspaper from "lucide-react-native/icons/newspaper";
import SearchX from "lucide-react-native/icons/search-x";
import ShieldAlert from "lucide-react-native/icons/shield-alert";
import SlidersHorizontal from "lucide-react-native/icons/sliders-horizontal";
import Trash2 from "lucide-react-native/icons/trash-2";
import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Keyboard, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { useAppState } from "../app-state";
import { useMessageActions } from "../message-actions";
import type { RootStackParams } from "../navigation";
import { ActionBar } from "../parts/ActionBar";
import { LeaveListsSheet } from "../parts/LeaveListsSheet";
import { ListBanner, ListSkeleton } from "../parts/ListStatus";
import { NewslettersViewSheet } from "../parts/NewslettersViewSheet";
import { RowAvatar } from "../parts/RowAvatar";
import { useAskToUnsubscribe } from "../parts/Unsubscribe";
import { INBOX_PATH, useAccounts, useFolders, useNewsletters } from "../queries";
import { useKeySelection } from "../use-selection";

const NO_ACCOUNTS: readonly { id: string; email: string }[] = [];
const NOTHING_LEFT: ReadonlySet<string> = new Set();
const LONG_PRESS = [{ name: "longpress", label: "Zaznacz" }];

interface SenderRowProps {
  sender: NewsletterSender;
  mailbox: string | undefined;
  selecting: boolean;
  selected: boolean;
  left: boolean;
  busy: boolean;
  disabled: boolean;
  onPress: () => void;
  onLongPress: () => void;
  onUnsubscribe: () => void;
  onMore: () => void;
}

function SenderRow({
  sender,
  mailbox,
  selecting,
  selected,
  left,
  busy,
  disabled,
  onPress,
  onLongPress,
  onUnsubscribe,
  onMore,
}: SenderRowProps) {
  const { colors, radius } = useMobileTheme();
  const amount = messagesOf(sender);
  const meta = [mailbox, amount].filter(Boolean).join(" · ");
  const latest = `${listDate(sender.date)} · ${sender.subject || "(bez tematu)"}`;
  const inactive = disabled || busy;

  return (
    <View style={[styles.row, selected ? { backgroundColor: colors.selected } : null]}>
      <View style={styles.rowBody}>
        <Pressable
          accessibilityRole={selecting ? "checkbox" : "button"}
          accessibilityState={selecting ? { checked: selected } : undefined}
          accessibilityLabel={selecting ? `${sender.name}, ${amount}` : `Pokaż wiadomości: ${sender.name}, ${amount}`}
          accessibilityActions={selecting ? undefined : LONG_PRESS}
          onAccessibilityAction={selecting ? undefined : onLongPress}
          onPress={onPress}
          onLongPress={onLongPress}
          style={({ pressed }) => [styles.rowMain, !selected && pressed ? { backgroundColor: colors.pressed } : null]}
        >
          <RowAvatar name={sender.name} seed={sender.from.address} />
          <View style={styles.rowText}>
            <AppText numberOfLines={1} style={styles.senderName}>
              {sender.name}
            </AppText>
            <AppText variant="secondary" numberOfLines={1}>
              {meta}
            </AppText>
            <AppText variant="muted" numberOfLines={1}>
              {latest}
            </AppText>
          </View>
        </Pressable>

        {selecting ? null : (
          <View style={styles.rowAction}>
            {left ? (
              <View style={styles.leftBadge}>
                <Check size={14} color={colors.success} />
                <AppText variant="muted">Wypisano</AppText>
              </View>
            ) : (
              // Własny przycisk, bo wspólny `Button` nie przyjmuje osobnej nazwy dla czytnika ekranu
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Wypisz się: ${sender.name}`}
                accessibilityState={{ busy, disabled: inactive }}
                disabled={inactive}
                hitSlop={{ top: 6, bottom: 6 }}
                onPress={onUnsubscribe}
                style={({ pressed }) => [
                  styles.leaveButton,
                  {
                    borderRadius: radius.control,
                    borderColor: colors.border,
                    backgroundColor: pressed ? colors.pressed : "transparent",
                  },
                  pressed ? styles.leavePressed : null,
                  inactive ? styles.inactive : null,
                ]}
              >
                {busy ? <ActivityIndicator size="small" color={colors.textMuted} /> : null}
                <AppText variant="secondary" style={[styles.leaveLabel, { color: colors.text }]}>
                  Wypisz się
                </AppText>
              </Pressable>
            )}
          </View>
        )}
      </View>

      {selecting ? null : <IconButton icon={Ellipsis} label={`Więcej: ${sender.name}`} onPress={onMore} />}
    </View>
  );
}

/** „Newslettery”: nadawcy z ostatniego roku, z których list da się wypisać, i porządki w ich wiadomościach. */
export function Newsletters({ route, navigation }: NativeStackScreenProps<RootStackParams, "Newsletters">) {
  const { accountId } = route.params;
  const all = accountId === null;
  const { capabilities } = useAppState();
  const { colors, gap, radius } = useMobileTheme();
  const accountsQuery = useAccounts();
  const allAccounts = accountsQuery.data ?? NO_ACCOUNTS;
  const account = all ? undefined : accountsQuery.data?.find((item) => item.id === accountId);
  const accountIds = useMemo(
    () => (all ? allAccounts.map((item) => item.id) : accountId ? [accountId] : []),
    [all, allAccounts, accountId],
  );
  const several = accountIds.length > 1;
  const names = useMemo(() => mailboxNames(allAccounts), [allAccounts]);
  const emails = useMemo(() => new Map(allAccounts.map((item) => [item.id, item.email])), [allAccounts]);
  const foldersQuery = useFolders(all ? undefined : accountId);

  const [folder, setFolder] = useState(INBOX_PATH);
  const [sort, setSort] = useState<NewsletterSort>("count");
  const [text, setText] = useState("");
  /** Nadawcy, z których list osoba już się wypisała w tej sesji. Nigdzie tego nie zapisujemy (ADR-0124). */
  const [unsubscribed, setUnsubscribed] = useState<ReadonlySet<string>>(NOTHING_LEFT);
  const [viewOpen, setViewOpen] = useState(false);
  const [menu, setMenu] = useState<{ sender: NewsletterSender; open: boolean } | null>(null);
  const [leaveSheet, setLeaveSheet] = useState<{ senders: readonly NewsletterSender[]; open: boolean; turn: number }>({
    senders: [],
    open: false,
    turn: 0,
  });
  const [refreshing, setRefreshing] = useState(false);

  const activeFolder = all ? INBOX_PATH : folder;
  const folderActive = activeFolder !== INBOX_PATH;
  const canSend = canSendMail(capabilities);

  const { lists, failed, isPending, isFetching, refresh } = useNewsletters(accountIds, activeFolder, useIsFocused());
  const everyone = useMemo(() => newsletterSenders(lists, sort, ""), [lists, sort]);
  const senders = useMemo(() => newsletterSenders(lists, sort, text), [lists, sort, text]);

  const selection = useKeySelection(`${accountId ?? "all"}:${activeFolder}:${text}`);
  const selected = useMemo(() => senders.filter(({ key }) => selection.keys.has(key)), [senders, selection.keys]);
  const selecting = selected.length > 0;
  const toLeave = useMemo(() => selected.filter(({ key }) => !unsubscribed.has(key)), [selected, unsubscribed]);

  const actions = useMessageActions(accountIds, activeFolder, selection.clear);
  const { ask: askToUnsubscribe, busy: unsubscribing, busyRef } = useAskToUnsubscribe();

  const busySenderKey = useMemo(() => {
    if (!busyRef || busyRef.folder !== activeFolder) return null;
    return senders.find((item) => item.accountId === busyRef.accountId && item.uids[0] === busyRef.uid)?.key ?? null;
  }, [busyRef, activeFolder, senders]);

  const markLeft = useCallback((key: string) => {
    setUnsubscribed((current) => (current.has(key) ? current : new Set([...current, key])));
  }, []);

  const rowsOf = (chosen: readonly NewsletterSender[]) =>
    chosen.flatMap(({ accountId: ownerId, uids }) => {
      const mailbox = accountIds.indexOf(ownerId);
      if (mailbox < 0) return [];
      return uids.map((uid) => rowNumber(mailbox, uid));
    });

  const openMessages = (sender: NewsletterSender) => {
    const query = contactFromQuery(sender.from.address);
    navigation.navigate("Search", {
      accountId: sender.accountId,
      folder: activeFolder,
      ...(query ? { query } : {}),
    });
  };

  const leaveOne = (sender: NewsletterSender, clearSelection = false) => {
    askToUnsubscribe({
      ref: { accountId: sender.accountId, ...newestMessage(sender, activeFolder) },
      unsubscribe: sender.unsubscribe,
      canSend,
      name: sender.name,
      onLeft: () => {
        markLeft(sender.key);
        if (clearSelection) selection.clear();
      },
    });
  };

  const folderName = (path: string): string => {
    const found = foldersQuery.data?.find((item) => item.path === path);
    return found ? folderLabel(found) : path;
  };

  const allFailed = everyone.length === 0 && accountIds.length > 0 && failed.length === accountIds.length;
  const showLoading = accountsQuery.isPending || (accountIds.length > 0 && everyone.length === 0 && isPending);
  const showBanners = everyone.length > 0 || several;

  return (
    <Screen>
      <View style={[styles.fill, { padding: gap, gap }]}>
        {selecting ? (
          <ScreenHeader title={`Zaznaczone: ${selected.length}`} onBack={selection.clear}>
            <Button
              size="sm"
              variant="secondary"
              label="Zaznacz wszystkich"
              onPress={() => selection.select(senders.map(({ key }) => key))}
            />
          </ScreenHeader>
        ) : (
          <ScreenHeader
            title={NEWSLETTERS_LABEL}
            subtitle={all ? ALL_MAILBOXES_LABEL : account?.email}
            onBack={() => navigation.goBack()}
          >
            <View style={folderActive ? { backgroundColor: colors.selected, borderRadius: radius.control } : undefined}>
              <IconButton
                icon={SlidersHorizontal}
                label="Widok newsletterów"
                onPress={() => {
                  Keyboard.dismiss();
                  setViewOpen(true);
                }}
              />
            </View>
          </ScreenHeader>
        )}

        <Card fill>
          <View style={styles.controls}>
            <TextField
              label="Szukaj nadawcy"
              placeholder="Szukaj nadawcy"
              autoCorrect={false}
              autoCapitalize="none"
              autoComplete="off"
              clearButtonMode="while-editing"
              returnKeyType="search"
              value={text}
              onChangeText={setText}
            />
            {folderActive ? (
              <AppText variant="muted" numberOfLines={1} style={styles.scope}>
                {folderName(activeFolder)}
              </AppText>
            ) : null}
          </View>
          <Separator />

          {showBanners
            ? failed.map(({ accountId: failedId, error: reason }) => (
                <ListBanner
                  key={failedId}
                  tone="warning"
                  message={`Bez newsletterów ze skrzynki ${emails.get(failedId) ?? ""}. ${reason}`}
                />
              ))
            : null}

          {showLoading ? (
            <ListSkeleton label="Szukanie newsletterów" rows={8} />
          ) : allFailed ? (
            <EmptyState
              icon={ShieldAlert}
              title="Nie udało się pobrać newsletterów"
              description={failed[0]?.error}
              action={{ label: "Spróbuj ponownie", busy: isFetching, onPress: () => void refresh() }}
            />
          ) : (
            <FlatList
              data={senders}
              keyExtractor={(item) => item.key}
              extraData={{ keys: selection.keys, selecting, unsubscribed, busySenderKey, unsubscribing }}
              contentContainerStyle={senders.length === 0 ? styles.emptyContainer : styles.listContent}
              ItemSeparatorComponent={Separator}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={() => {
                    setRefreshing(true);
                    void refresh().finally(() => setRefreshing(false));
                  }}
                  tintColor={colors.textMuted}
                  colors={[colors.accentText]}
                  progressBackgroundColor={colors.sheet}
                />
              }
              renderItem={({ item: sender }) => (
                <SenderRow
                  sender={sender}
                  mailbox={several ? names.get(sender.accountId) : undefined}
                  selecting={selecting}
                  selected={selecting && selection.keys.has(sender.key)}
                  left={unsubscribed.has(sender.key)}
                  busy={busySenderKey === sender.key}
                  disabled={unsubscribing || unsubscribeSteps(sender, canSend).length === 0}
                  onPress={() => {
                    if (selecting) selection.toggle(sender.key);
                    else openMessages(sender);
                  }}
                  onLongPress={() => {
                    Keyboard.dismiss();
                    selection.toggle(sender.key);
                  }}
                  onUnsubscribe={() => leaveOne(sender)}
                  onMore={() => {
                    Keyboard.dismiss();
                    setMenu({ sender, open: true });
                  }}
                />
              )}
              ListEmptyComponent={
                everyone.length === 0 ? (
                  <EmptyState
                    icon={Newspaper}
                    title="Nie ma tu newsletterów"
                    description="Pojawią się tu nadawcy, z których list da się wypisać i którzy pisali w ostatnim roku."
                  />
                ) : (
                  <EmptyState
                    icon={SearchX}
                    title="Nic nie pasuje"
                    description="Nie ma nadawcy z taką nazwą ani adresem."
                    action={{ label: "Pokaż wszystkich", variant: "secondary", onPress: () => setText("") }}
                  />
                )
              }
              ListFooterComponent={
                senders.length > 0 ? (
                  <AppText variant="muted" style={styles.note}>
                    Nadawcy z ostatniego roku. Zwykłych wiadomości, np. o zamówieniach, nie liczymy ani nie przenosimy.
                  </AppText>
                ) : undefined
              }
            />
          )}
        </Card>

        {selecting ? (
          <ActionBar
            label="Działania na zaznaczonych"
            actions={[
              {
                icon: MailX,
                label: "Wypisz się",
                description: "Wypisz się z zaznaczonych list",
                disabled: toLeave.length === 0 || unsubscribing,
                onPress: () => {
                  if (toLeave.length === 1) leaveOne(toLeave[0]!, true);
                  else setLeaveSheet(({ turn }) => ({ senders: toLeave, open: true, turn: turn + 1 }));
                },
              },
              ...(actions.archive
                ? [
                    {
                      icon: Archive,
                      label: "Archiwizuj",
                      description: "Archiwizuj zaznaczone",
                      onPress: () => actions.archive?.(rowsOf(selected)),
                    },
                  ]
                : []),
              {
                icon: Trash2,
                label: "Usuń",
                description: "Usuń zaznaczone",
                onPress: () => actions.remove(rowsOf(selected)),
              },
            ]}
          />
        ) : null}
      </View>

      <NewslettersViewSheet
        open={viewOpen}
        sort={sort}
        folder={activeFolder}
        folders={all ? undefined : foldersQuery.data}
        onSortChange={setSort}
        onFolderChange={setFolder}
        onClose={() => setViewOpen(false)}
      />

      <Sheet
        open={menu?.open ?? false}
        title={menu?.sender.name ?? ""}
        onClose={() => setMenu((current) => (current ? { ...current, open: false } : null))}
      >
        {menu ? (
          <>
            <OptionItem
              label="Pokaż wiadomości"
              leading={<Mail size={20} color={colors.textSecondary} />}
              onPress={() => {
                const { sender } = menu;
                setMenu({ sender, open: false });
                openMessages(sender);
              }}
            />
            {menu.sender.unread > 0 ? (
              <OptionItem
                label="Oznacz jako przeczytane"
                leading={<MailOpen size={20} color={colors.textSecondary} />}
                onPress={() => {
                  const { sender } = menu;
                  setMenu({ sender, open: false });
                  actions.setFlags(rowsOf([sender]), { seen: true });
                }}
              />
            ) : null}
            {actions.archive ? (
              <OptionItem
                label="Archiwizuj wiadomości"
                leading={<Archive size={20} color={colors.textSecondary} />}
                onPress={() => {
                  const { sender } = menu;
                  setMenu({ sender, open: false });
                  actions.archive?.(rowsOf([sender]));
                }}
              />
            ) : null}
            <OptionItem
              label="Przenieś do Kosza"
              leading={<Trash2 size={20} color={colors.textSecondary} />}
              onPress={() => {
                const { sender } = menu;
                setMenu({ sender, open: false });
                actions.remove(rowsOf([sender]));
              }}
            />
          </>
        ) : null}
      </Sheet>

      {leaveSheet.senders.length > 0 ? (
        <LeaveListsSheet
          key={leaveSheet.turn}
          open={leaveSheet.open}
          senders={leaveSheet.senders}
          folder={activeFolder}
          canSend={canSend}
          onLeft={markLeft}
          onDone={selection.clear}
          onClose={() => setLeaveSheet((current) => ({ ...current, open: false }))}
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  controls: { paddingHorizontal: 12, paddingTop: 12, paddingBottom: 8, gap: 8 },
  scope: { paddingHorizontal: 2 },
  listContent: { paddingBottom: 16 },
  emptyContainer: { flexGrow: 1, justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "flex-start", paddingRight: 4 },
  rowBody: { flex: 1 },
  rowMain: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingLeft: 12,
    paddingRight: 8,
    paddingTop: 10,
    paddingBottom: 6,
  },
  rowText: { flex: 1, gap: 2 },
  senderName: { fontWeight: "500" },
  rowAction: { paddingLeft: 56, paddingBottom: 10, alignItems: "flex-start" },
  leftBadge: { minHeight: 32, flexDirection: "row", alignItems: "center", gap: 6 },
  leaveButton: {
    minHeight: 32,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  leavePressed: { transform: [{ scale: 0.985 }], opacity: 0.9 },
  inactive: { opacity: 0.5 },
  leaveLabel: { fontSize: 13, fontWeight: "500", textAlign: "center" },
  note: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 8, textAlign: "center" },
});
