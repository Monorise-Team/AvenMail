import type { Folder, MessageSummary } from "@aven/client";
import { listDate, listPerson, searchCountLabel, threadSenders, type Thread } from "@aven/client/display";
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
import { useMemo, useState, type ReactElement } from "react";
import { FlatList, Keyboard, RefreshControl, StyleSheet, View } from "react-native";
import { describeError } from "../api";
import { useAppState } from "../app-state";
import type { RootNavigation } from "../navigation";
import { useFolder } from "../queries";
import { isSelected } from "../selection";
import { threadsForFolder } from "../threads";
import type { ListSelection } from "../use-selection";
import { ListBanner, ListSkeleton, LoadingMore } from "./ListStatus";
import { RowAvatar } from "./RowAvatar";

export interface MessageRowProps {
  thread: Thread;
  role: Folder["role"];
  /** Podane w trakcie zaznaczania. */
  selected?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
}

export function MessageRow({ thread, role, selected, onPress, onLongPress }: MessageRowProps) {
  const { colors } = useMobileTheme();
  const message = thread.latest;
  const count = thread.messages.length;
  const person = listPerson(message, role);
  const unread = thread.messages.some((item) => !item.seen);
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

export interface MessageListProps {
  accountId: string;
  folder: string;
  messages: MessageSummary[] | null;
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
  selection: ListSelection;
  keyboardShouldPersistTaps?: "always" | "never" | "handled";
}

/** Lista wiadomości folderu albo wyników wyszukiwania z doczytywaniem starszych stron. */
export function MessageList({
  accountId,
  folder,
  messages,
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
  selection,
  keyboardShouldPersistTaps,
}: MessageListProps) {
  const { colors } = useMobileTheme();
  const { preferences } = useAppState();
  const navigation = useNavigation<RootNavigation>();
  const role = useFolder(accountId, folder)?.role ?? null;
  const [refreshing, setRefreshing] = useState(false);
  const rows = useMemo(
    () => (messages === null ? [] : threadsForFolder(messages, preferences.groupThreads, role)),
    [messages, preferences.groupThreads, role],
  );

  if (messages === null && !isError) return <ListSkeleton label="Wczytywanie wiadomości" />;
  return (
    <>
      {isError ? (
        <ListBanner tone="danger" title="Nie udało się pobrać wiadomości" message={describeError(error)} />
      ) : null}
      <FlatList
        data={rows}
        keyExtractor={(thread) => String(thread.latest.uid)}
        renderItem={({ item }) => (
          <MessageRow
            thread={item}
            role={role}
            selected={selection.active ? isSelected(selection.uids, item) : undefined}
            onPress={() => {
              if (selection.active) selection.toggle(item);
              else navigation.navigate("Message", { accountId, folder, uid: item.latest.uid });
            }}
            onLongPress={() => {
              // Działania stają na dole ekranu, więc klawiatura z wyszukiwania nie może ich zasłonić
              Keyboard.dismiss();
              selection.toggle(item);
            }}
          />
        )}
        ItemSeparatorComponent={Separator}
        ListHeaderComponent={header}
        ListEmptyComponent={
          messages === null ? undefined : (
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
  unread: { fontWeight: "600" },
});
