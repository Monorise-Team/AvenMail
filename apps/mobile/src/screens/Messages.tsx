import type { MailAccount } from "@aven/client";
import {
  ALL_MAILBOXES_LABEL,
  canManageMailboxes,
  canReadMail,
  canSendMail,
  filteredSearch,
  filterEmptyState,
  folderLabel,
  LIST_FILTER_LABELS,
  newDraft,
  type ListFilter,
} from "@aven/client/display";
import {
  AppText,
  Button,
  Card,
  EmptyState,
  IconButton,
  ProductIcon,
  ScreenHeader,
  Separator,
  useMobileTheme,
  type IconComponent,
} from "@monorise-team/mobile/ui";
import { useNavigation } from "@react-navigation/native";
import InboxIcon from "lucide-react-native/icons/inbox";
import ListFilterIcon from "lucide-react-native/icons/list-filter";
import MailOpen from "lucide-react-native/icons/mail-open";
import Paperclip from "lucide-react-native/icons/paperclip";
import Plus from "lucide-react-native/icons/plus";
import SearchIcon from "lucide-react-native/icons/search";
import ShieldAlert from "lucide-react-native/icons/shield-alert";
import PenSquare from "lucide-react-native/icons/square-pen";
import Star from "lucide-react-native/icons/star";
import { useMemo, useState } from "react";
import { Keyboard, StyleSheet, View } from "react-native";
import { describeError, fullName } from "../api";
import { useAppState } from "../app-state";
import type { RootNavigation } from "../navigation";
import { ListSkeleton } from "../parts/ListStatus";
import { ListViewSheet } from "../parts/ListViewSheet";
import { MessageList } from "../parts/MessageList";
import { SelectionHeader, type SelectionProps } from "../parts/SelectionControls";
import {
  INBOX_PATH,
  useAccount,
  useAccounts,
  useAllMessages,
  useFolder,
  useMessages,
  useOpenMailboxes,
  useSearch,
} from "../queries";
import type { ListSelection } from "../use-selection";

const FILTER_EMPTY_ICONS: Readonly<Record<Exclude<ListFilter, "all">, IconComponent>> = {
  unread: MailOpen,
  starred: Star,
  attachments: Paperclip,
  read: MailOpen,
};

function UnfilteredMessageList({ accountIds, folder, selection }: SelectionProps) {
  const accountId = accountIds[0]!;
  const { threads, error, isError, hasNextPage, isFetchingNextPage, fetchNextPage, refresh } = useMessages(
    accountId,
    folder,
  );
  return (
    <MessageList
      accountIds={accountIds}
      folder={folder}
      threads={threads}
      error={error}
      isError={isError}
      hasNextPage={hasNextPage}
      isFetchingNextPage={isFetchingNextPage}
      fetchNextPage={fetchNextPage}
      onRefresh={refresh}
      emptyIcon={InboxIcon}
      emptyTitle="Pusto"
      emptyDescription="W tym folderze nie ma wiadomości."
      selection={selection}
    />
  );
}

function FilteredMessageList({
  accountIds,
  folder,
  filter,
  query,
  selection,
}: SelectionProps & { filter: Exclude<ListFilter, "all">; query: string }) {
  const accountId = accountIds[0]!;
  const { threads, error, isError, hasNextPage, isFetchingNextPage, fetchNextPage, refresh } = useSearch(
    accountId,
    folder,
    query,
  );
  const empty = filterEmptyState(filter);
  return (
    <MessageList
      accountIds={accountIds}
      folder={folder}
      threads={threads}
      error={error}
      isError={isError}
      hasNextPage={hasNextPage}
      isFetchingNextPage={isFetchingNextPage}
      fetchNextPage={fetchNextPage}
      onRefresh={refresh}
      emptyIcon={FILTER_EMPTY_ICONS[filter]}
      emptyTitle={empty.title}
      emptyDescription={empty.description}
      starredFirst={false}
      selection={selection}
    />
  );
}

function SharedMessageList({
  accounts,
  accountIds,
  folder,
  filter,
  query,
  selection,
}: SelectionProps & { accounts: readonly MailAccount[]; filter: ListFilter; query: string | null }) {
  const { threads, failed, error, isError, hasNextPage, isFetchingNextPage, fetchNextPage, refresh } = useAllMessages(
    accountIds,
    query,
  );
  const empty = filter === "all" ? null : filterEmptyState(filter);
  return (
    <MessageList
      accountIds={accountIds}
      folder={folder}
      threads={threads}
      mailboxes={accounts}
      failed={failed}
      error={error}
      isError={isError}
      hasNextPage={hasNextPage}
      isFetchingNextPage={isFetchingNextPage}
      fetchNextPage={fetchNextPage}
      onRefresh={refresh}
      emptyIcon={filter === "all" ? InboxIcon : FILTER_EMPTY_ICONS[filter]}
      emptyTitle={empty ? empty.title : "Pusto"}
      emptyDescription={empty ? empty.description : "W Odebranych Twoich skrzynek nie ma wiadomości."}
      starredFirst={filter === "all" ? undefined : false}
      selection={selection}
    />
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

function MessagesContent({
  all,
  openAccounts,
  accountIds,
  folder,
  filter,
  filterQuery,
  selection,
}: {
  all: boolean;
  openAccounts: readonly MailAccount[];
  accountIds: readonly string[];
  folder: string;
  filter: ListFilter;
  filterQuery: string | null;
  selection: ListSelection;
}) {
  const { capabilities } = useAppState();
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
  if (openAccounts.length === 0) return <NoAccounts />;
  if (!canReadMail(capabilities)) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Brak uprawnienia do odczytu"
        description="Twoja rola nie pozwala na przeglądanie wiadomości."
      />
    );
  }
  // Inny folder, skrzynka albo filtr to inna lista, z własnym miejscem przewinięcia; nie pytamy serwera naraz.
  const listKey = `${all ? `all:${accountIds.join(",")}` : accountIds[0]}:${folder}:${filter}`;
  if (all) {
    return (
      <SharedMessageList
        key={listKey}
        accounts={openAccounts}
        accountIds={accountIds}
        folder={folder}
        filter={filter}
        query={filterQuery}
        selection={selection}
      />
    );
  }
  if (filter !== "all" && filterQuery !== null) {
    return (
      <FilteredMessageList
        key={listKey}
        accountIds={accountIds}
        folder={folder}
        filter={filter}
        query={filterQuery}
        selection={selection}
      />
    );
  }
  return <UnfilteredMessageList key={listKey} accountIds={accountIds} folder={folder} selection={selection} />;
}

/** Wiadomości wybranego folderu albo wszystkich skrzynek, od najnowszych. */
export function Messages({
  selection,
  filter,
  onFilterChange,
}: {
  selection: ListSelection;
  filter: ListFilter;
  onFilterChange: (filter: ListFilter) => void;
}) {
  const { capabilities, preferences, changePreferences } = useAppState();
  const { colors, radius } = useMobileTheme();
  const navigation = useNavigation<RootNavigation>();
  const { all, accounts: openAccounts, folder: path } = useOpenMailboxes();
  const accountIds = useMemo(() => openAccounts.map((item) => item.id), [openAccounts]);
  const account = useAccount();
  const folder = useFolder(all ? undefined : account?.id, path);
  const [viewOpen, setViewOpen] = useState(false);
  const filterQuery = filteredSearch(filter, null);
  const filterActive = filter !== "all";
  const viewLabel = filterActive ? `Widok listy: ${LIST_FILTER_LABELS[filter]}` : "Widok listy";
  const title = folder ? folderLabel(folder) : path === INBOX_PATH ? "Odebrane" : path;
  const subtitle = all ? ALL_MAILBOXES_LABEL : account?.email;
  return (
    <>
      {accountIds.length > 0 && selection.active ? (
        <SelectionHeader accountIds={accountIds} folder={path} selection={selection} query={filterQuery} />
      ) : (
        <ScreenHeader title={title} subtitle={subtitle} leading={<ProductIcon product="avenmail" size={28} />}>
          {account && canReadMail(capabilities) ? (
            <>
              <View
                style={filterActive ? { backgroundColor: colors.selected, borderRadius: radius.control } : undefined}
              >
                <IconButton
                  icon={ListFilterIcon}
                  label={viewLabel}
                  onPress={() => {
                    Keyboard.dismiss();
                    setViewOpen(true);
                  }}
                />
              </View>
              <IconButton
                icon={SearchIcon}
                label="Szukaj"
                onPress={() => navigation.navigate("Search", { accountId: all ? null : account.id, folder: path })}
              />
            </>
          ) : null}
          {account && canSendMail(capabilities) ? (
            <Button
              size="sm"
              icon={PenSquare}
              label="Napisz"
              onPress={() => navigation.navigate("Compose", { accountId: account.id, draft: newDraft(account) })}
            />
          ) : null}
        </ScreenHeader>
      )}
      <Card fill>
        {account && canReadMail(capabilities) && filterActive ? (
          <>
            <View style={styles.filterBar}>
              <AppText variant="muted" numberOfLines={1} style={styles.filterLabel}>
                {LIST_FILTER_LABELS[filter]}
              </AppText>
              <Button size="sm" variant="secondary" label="Pokaż wszystkie" onPress={() => onFilterChange("all")} />
            </View>
            <Separator />
          </>
        ) : null}
        <MessagesContent
          all={all}
          openAccounts={openAccounts}
          accountIds={accountIds}
          folder={path}
          filter={filter}
          filterQuery={filterQuery}
          selection={selection}
        />
      </Card>
      <ListViewSheet
        open={viewOpen}
        filter={filter}
        grouping={preferences.listGrouping}
        starredFirst={preferences.starredFirst}
        role={all ? "inbox" : folder?.role}
        onFilterChange={onFilterChange}
        onGroupingChange={(listGrouping) => changePreferences({ listGrouping })}
        onStarredFirstChange={(starredFirst) => changePreferences({ starredFirst })}
        onClose={() => setViewOpen(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  filterBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingLeft: 16,
    paddingRight: 8,
    paddingVertical: 6,
  },
  filterLabel: { flex: 1, fontWeight: "500" },
});
