import type { MailAccount, MessageSummary } from "@aven/client";
import {
  canManageMailboxes,
  canReadMail,
  canSendMail,
  displayName,
  emptyDraft,
  folderLabel,
  listDate,
} from "@aven/client/display";
import {
  AppText,
  Button,
  Card,
  EmptyState,
  ListItem,
  ProductIcon,
  ScreenHeader,
  Separator,
  useMobileTheme,
} from "@monorise-team/mobile/ui";
import { useNavigation } from "@react-navigation/native";
import InboxIcon from "lucide-react-native/icons/inbox";
import PenSquare from "lucide-react-native/icons/square-pen";
import Plus from "lucide-react-native/icons/plus";
import ShieldAlert from "lucide-react-native/icons/shield-alert";
import { useState } from "react";
import { FlatList, RefreshControl, StyleSheet, View } from "react-native";
import { describeError, fullName } from "../api";
import { useAppState } from "../app-state";
import type { RootNavigation } from "../navigation";
import { ListBanner, ListSkeleton, LoadingMore } from "../parts/ListStatus";
import { RowAvatar } from "../parts/RowAvatar";
import { useAccount, useAccounts, useFolder, useMessages } from "../queries";

function MessageRow({ message, onOpen }: { message: MessageSummary; onOpen: () => void }) {
  const { colors } = useMobileTheme();
  const sender = displayName(message.from);
  const unread = !message.seen;
  return (
    <ListItem
      title={sender}
      meta={listDate(message.date)}
      unread={unread}
      leading={
        <View>
          <RowAvatar name={sender} seed={message.from?.address ?? "?"} />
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

function MessageList({ accountId, folder }: { accountId: string; folder: string }) {
  const { colors } = useMobileTheme();
  const navigation = useNavigation<RootNavigation>();
  const { messages, error, isError, hasNextPage, isFetchingNextPage, fetchNextPage, refresh } = useMessages(
    accountId,
    folder,
  );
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
            onOpen={() => navigation.navigate("Message", { accountId, folder, uid: item.uid })}
          />
        )}
        ItemSeparatorComponent={Separator}
        ListEmptyComponent={
          messages === null ? undefined : (
            <EmptyState icon={InboxIcon} title="Pusto" description="W tym folderze nie ma wiadomości." />
          )
        }
        ListFooterComponent={<LoadingMore visible={isFetchingNextPage} />}
        onEndReached={() => {
          if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
        }}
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
      />
    </>
  );
}

/** Pierwsze uruchomienie: osoba nie ma jeszcze żadnej skrzynki. */
function NoAccounts() {
  const { me, capabilities } = useAppState();
  const navigation = useNavigation<RootNavigation>();
  const canAdd = canManageMailboxes(capabilities);
  return (
    <EmptyState
      icon={InboxIcon}
      title={me ? `Witaj, ${fullName(me)}` : "Witaj"}
      description={
        canAdd
          ? "Dodaj pierwszą skrzynkę: wystarczy adres i hasło. Serwery podpowiemy dla znanych dostawców."
          : "Nie masz jeszcze podłączonej skrzynki pocztowej. Poproś administratora firmy o uprawnienie zarządzania skrzynkami."
      }
      action={
        canAdd ? { label: "Dodaj skrzynkę", icon: Plus, onPress: () => navigation.navigate("AddAccount") } : undefined
      }
    />
  );
}

function MessagesContent({ account }: { account: MailAccount | undefined }) {
  const { capabilities, folder } = useAppState();
  const accounts = useAccounts();
  if (accounts.isPending) return <ListSkeleton label="Wczytywanie skrzynek" />;
  if (!accounts.data) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Nie udało się pobrać skrzynek"
        description={describeError(accounts.error)}
        action={{ label: "Spróbuj ponownie", busy: accounts.isFetching, onPress: () => void accounts.refetch() }}
      />
    );
  }
  if (!account) return <NoAccounts />;
  if (!canReadMail(capabilities)) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Brak uprawnienia do odczytu"
        description="Twoja rola nie pozwala na przeglądanie wiadomości."
      />
    );
  }
  // Inny folder to inna lista, z własnym miejscem przewinięcia
  return <MessageList key={`${account.id}:${folder}`} accountId={account.id} folder={folder} />;
}

/** Wiadomości wybranego folderu, od najnowszych. */
export function Messages() {
  const { capabilities, folder: path } = useAppState();
  const navigation = useNavigation<RootNavigation>();
  const account = useAccount();
  const folder = useFolder(account?.id, path);
  return (
    <>
      <ScreenHeader
        title={folder ? folderLabel(folder) : path === "INBOX" ? "Odebrane" : path}
        subtitle={account?.email}
        leading={<ProductIcon product="avenmail" size={28} />}
      >
        {account && canSendMail(capabilities) ? (
          <Button
            size="sm"
            icon={PenSquare}
            label="Napisz"
            onPress={() => navigation.navigate("Compose", { accountId: account.id, draft: emptyDraft })}
          />
        ) : null}
      </ScreenHeader>
      <Card fill>
        <MessagesContent account={account} />
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  dot: { position: "absolute", top: -2, right: -2, width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
  unread: { fontWeight: "600" },
});
