import type { Folder, MessageSummary } from "@aven/client";
import { listDate, listPerson } from "@aven/client/display";
import { AppText, EmptyState, ListItem, Separator, useMobileTheme, type IconComponent } from "@monorise-team/mobile/ui";
import { useNavigation } from "@react-navigation/native";
import { useState, type ReactElement } from "react";
import { FlatList, RefreshControl, StyleSheet, View } from "react-native";
import { describeError } from "../api";
import type { RootNavigation } from "../navigation";
import { useFolder } from "../queries";
import { ListBanner, ListSkeleton, LoadingMore } from "./ListStatus";
import { RowAvatar } from "./RowAvatar";

export function MessageRow({
  message,
  role,
  onOpen,
}: {
  message: MessageSummary;
  role: Folder["role"];
  onOpen: () => void;
}) {
  const { colors } = useMobileTheme();
  const person = listPerson(message, role);
  const unread = !message.seen;
  return (
    <ListItem
      title={person.title}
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
      onPress={onOpen}
    >
      <AppText variant="secondary" numberOfLines={1} style={unread ? [styles.unread, { color: colors.text }] : null}>
        {message.subject || "(bez tematu)"}
      </AppText>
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
  keyboardShouldPersistTaps,
}: MessageListProps) {
  const { colors } = useMobileTheme();
  const navigation = useNavigation<RootNavigation>();
  const role = useFolder(accountId, folder)?.role ?? null;
  const [refreshing, setRefreshing] = useState(false);

  if (messages === null && !isError) return <ListSkeleton label="Wczytywanie wiadomości" />;
  return (
    <>
      {isError ? (
        <ListBanner tone="danger" title="Nie udało się pobrać wiadomości" message={describeError(error)} />
      ) : null}
      <FlatList
        data={messages ?? []}
        keyExtractor={(message) => String(message.uid)}
        renderItem={({ item }) => (
          <MessageRow
            message={item}
            role={role}
            onOpen={() => navigation.navigate("Message", { accountId, folder, uid: item.uid })}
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
  unread: { fontWeight: "600" },
});
