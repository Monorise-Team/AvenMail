import type { Folder, MailAccount } from "@aven/client";
import {
  canShowStarredFirst,
  groupList,
  listDate,
  listPerson,
  mailboxNames,
  rowSource,
  searchCountLabel,
  threadSenders,
  type ListGrouping,
  type Thread,
  type ThreadGroup,
} from "@aven/client/display";
import {
  AppText,
  Badge,
  EmptyState,
  ListItem,
  Separator,
  useMobileTheme,
  type IconComponent,
} from "@monorise-team/mobile/ui";
import { useNavigation } from "@react-navigation/native";
import Paperclip from "lucide-react-native/icons/paperclip";
import Star from "lucide-react-native/icons/star";
import { useMemo, useState, type ReactElement } from "react";
import { Keyboard, RefreshControl, SectionList, StyleSheet, View } from "react-native";
import { describeError } from "../api";
import { useAppState } from "../app-state";
import type { RootNavigation } from "../navigation";
import { useFolder } from "../queries";
import { isSelected } from "../selection";
import type { ListSelection } from "../use-selection";
import { ListBanner, ListSkeleton, LoadingMore } from "./ListStatus";
import { RowAvatar } from "./RowAvatar";

export interface MessageRowProps {
  thread: Thread;
  role: Folder["role"];
  /** Nazwa skrzynki na wspólnej liście kilku skrzynek. */
  mailbox?: { name: string; email: string };
  /** Podane w trakcie zaznaczania. */
  selected?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
}

export function MessageRow({ thread, role, mailbox, selected, onPress, onLongPress }: MessageRowProps) {
  const { colors } = useMobileTheme();
  const message = thread.latest;
  const count = thread.messages.length;
  const person = listPerson(message, role);
  const unread = thread.messages.some((item) => !item.seen);
  const hasFiles = thread.messages.some((item) => item.hasAttachments);
  const hasStar = thread.messages.some((item) => item.flagged);
  return (
    <ListItem
      title={threadSenders(thread, role)}
      meta={listDate(message.date)}
      unread={unread}
      leading={
        <View>
          <RowAvatar name={person.name} seed={person.address} />
          {unread ? (
            <View
              accessible
              aria-label="Nieprzeczytana"
              style={[styles.dot, { backgroundColor: colors.accent, borderColor: colors.sheet }]}
            />
          ) : null}
        </View>
      }
      selected={selected}
      onPress={onPress}
      onLongPress={onLongPress}
    >
      <View style={styles.subjectRow}>
        <AppText
          variant="secondary"
          numberOfLines={1}
          style={[styles.subject, unread ? [styles.unread, { color: colors.text }] : null]}
        >
          {message.subject || "(bez tematu)"}
        </AppText>
        {mailbox ? (
          <AppText
            variant="muted"
            numberOfLines={1}
            accessibilityLabel={`Skrzynka ${mailbox.email}`}
            style={styles.mailbox}
          >
            {mailbox.name}
          </AppText>
        ) : null}
        {hasFiles ? (
          <View accessible aria-label="Ma załączniki">
            <Paperclip size={16} color={colors.textMuted} />
          </View>
        ) : null}
        {hasStar ? (
          <View accessible aria-label="Z gwiazdką">
            <Star size={16} color={colors.warning} fill={colors.warning} />
          </View>
        ) : null}
        {count > 1 ? (
          <View accessible aria-label={searchCountLabel(count)}>
            <Badge label={String(count)} />
          </View>
        ) : null}
      </View>
      {message.preview ? (
        <AppText variant="muted" numberOfLines={1}>
          {message.preview}
        </AppText>
      ) : null}
    </ListItem>
  );
}

interface MessageSection extends ThreadGroup {
  readonly data: Thread[];
}

export interface MessageListProps {
  /** Skrzynki na liście, w kolejności użytej w numerach wierszy (`rowNumber`). */
  accountIds: readonly string[];
  folder: string;
  threads: readonly Thread[] | null;
  /** Skrzynki do wyświetlenia nazwy przy temacie na wspólnej liście. */
  mailboxes?: readonly Pick<MailAccount, "id" | "email">[];
  /** Skrzynki, których wiadomości nie udało się pobrać na wspólnej liście. */
  failed?: readonly { accountId: string; error: string }[];
  error: unknown;
  isError: boolean;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => Promise<unknown>;
  onRefresh?: () => Promise<unknown>;
  emptyIcon: IconComponent;
  emptyTitle: string;
  emptyDescription: string;
  header?: ReactElement;
  grouping?: ListGrouping;
  starredFirst?: boolean;
  selection: ListSelection;
  keyboardShouldPersistTaps?: "always" | "never" | "handled";
}

/** Lista wiadomości folderu, wspólnej listy albo wyników wyszukiwania z nagłówkami grup i doczytywaniem starszych stron. */
export function MessageList({
  accountIds,
  folder,
  threads,
  mailboxes,
  failed,
  error,
  isError,
  hasNextPage,
  isFetchingNextPage,
  fetchNextPage,
  onRefresh,
  emptyIcon,
  emptyTitle,
  emptyDescription,
  header,
  grouping,
  starredFirst,
  selection,
  keyboardShouldPersistTaps,
}: MessageListProps) {
  const { colors } = useMobileTheme();
  const { preferences } = useAppState();
  const navigation = useNavigation<RootNavigation>();
  const singleFolder = useFolder(accountIds.length === 1 ? accountIds[0] : undefined, folder);
  const role: Folder["role"] = accountIds.length > 1 ? "inbox" : (singleFolder?.role ?? null);
  const [refreshing, setRefreshing] = useState(false);
  const names = useMemo(() => (mailboxes ? mailboxNames(mailboxes) : null), [mailboxes]);
  const emails = useMemo(
    () => (mailboxes ? new Map(mailboxes.map((item) => [item.id, item.email])) : null),
    [mailboxes],
  );
  const activeGrouping = grouping ?? preferences.listGrouping;
  const activeStarredFirst = (starredFirst ?? preferences.starredFirst) && canShowStarredFirst(role);
  const sections = useMemo<MessageSection[]>(
    () =>
      threads === null
        ? []
        : groupList(threads, activeGrouping, role, { starredFirst: activeStarredFirst }).map((group) => ({
            ...group,
            data: [...group.threads],
          })),
    [threads, activeGrouping, role, activeStarredFirst],
  );

  if (threads === null && !isError) return <ListSkeleton label="Wczytywanie wiadomości" />;
  return (
    <>
      {isError ? (
        <ListBanner tone="danger" title="Nie udało się pobrać wiadomości" message={describeError(error)} />
      ) : null}
      {failed?.map(({ accountId, error: reason }) => {
        const email = emails?.get(accountId) ?? accountId;
        return (
          <ListBanner
            key={accountId}
            tone="warning"
            title={`Nie udało się pobrać wiadomości ze skrzynki ${email}`}
            message={reason}
          />
        );
      })}
      <SectionList
        sections={sections}
        keyExtractor={(thread) => String(thread.latest.uid)}
        // Przyklejony nagłówek potrzebuje kryjącego tła, a biały pas na szklanej karcie wygląda źle
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) =>
          section.title ? (
            <View style={styles.sectionHeader}>
              <AppText variant="caption" accessibilityRole="header" numberOfLines={1} style={styles.sectionTitle}>
                {section.title}
              </AppText>
              {section.unread > 0 ? (
                <AppText
                  variant="caption"
                  aria-label={`nieprzeczytane: ${section.unread}`}
                  style={styles.sectionUnread}
                >
                  {section.unread}
                </AppText>
              ) : null}
            </View>
          ) : null
        }
        renderItem={({ item }) => {
          const source = rowSource(item.latest.uid);
          const sourceAccountId = accountIds[source.mailbox];
          const mailboxName = sourceAccountId ? names?.get(sourceAccountId) : undefined;
          const mailboxEmail = sourceAccountId ? emails?.get(sourceAccountId) : undefined;
          return (
            <MessageRow
              thread={item}
              role={role}
              mailbox={mailboxName && mailboxEmail ? { name: mailboxName, email: mailboxEmail } : undefined}
              selected={selection.active ? isSelected(selection.uids, item) : undefined}
              onPress={() => {
                if (selection.active) selection.toggle(item);
                else if (sourceAccountId) {
                  navigation.navigate("Message", { accountId: sourceAccountId, folder, uid: source.uid });
                }
              }}
              onLongPress={() => {
                // Działania stają na dole ekranu, więc klawiatura z wyszukiwania nie może ich zasłonić
                Keyboard.dismiss();
                selection.toggle(item);
              }}
            />
          );
        }}
        ItemSeparatorComponent={Separator}
        ListHeaderComponent={header}
        ListEmptyComponent={
          threads === null ? undefined : (
            <EmptyState icon={emptyIcon} title={emptyTitle} description={emptyDescription} />
          )
        }
        ListFooterComponent={<LoadingMore visible={isFetchingNextPage} />}
        keyboardShouldPersistTaps={keyboardShouldPersistTaps}
        onEndReached={() => {
          if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
        }}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void onRefresh().finally(() => setRefreshing(false));
              }}
              tintColor={colors.textMuted}
              colors={[colors.accentText]}
              progressBackgroundColor={colors.sheet}
            />
          ) : undefined
        }
      />
    </>
  );
}

const styles = StyleSheet.create({
  dot: { position: "absolute", top: -2, right: -2, width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
  subjectRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  subject: { flex: 1 },
  mailbox: { maxWidth: "40%", flexShrink: 1, fontSize: 11 },
  unread: { fontWeight: "600" },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 6,
  },
  sectionTitle: { flex: 1 },
  sectionUnread: { fontVariant: ["tabular-nums"] },
});
