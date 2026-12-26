import type { MailAccount } from "@aven/client";
import {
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
import { useState } from "react";
import { Keyboard, StyleSheet, View } from "react-native";
import { describeError, fullName } from "../api";
import { useAppState } from "../app-state";
import type { RootNavigation } from "../navigation";
import { ListSkeleton } from "../parts/ListStatus";
import { ListViewSheet } from "../parts/ListViewSheet";
import { MessageList } from "../parts/MessageList";
import { SelectionHeader, type SelectionProps } from "../parts/SelectionControls";
import { useAccount, useAccounts, useFolder, useMessages, useSearch } from "../queries";
import type { ListSelection } from "../use-selection";

const FILTER_EMPTY_ICONS: Readonly<Record<Exclude<ListFilter, "all">, IconComponent>> = {
  unread: MailOpen,
  starred: Star,
  attachments: Paperclip,
  read: MailOpen,
};

function UnfilteredMessageList({ accountId, folder, selection }: SelectionProps) {
  const { messages, error, isError, hasNextPage, isFetchingNextPage, fetchNextPage, refresh } = useMessages(
    accountId,
    folder,
  );
  return (
    <MessageList
      accountId={accountId}
      folder={folder}
      messages={messages}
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
  accountId,
  folder,
  filter,
  query,
  selection,
}: SelectionProps & { filter: Exclude<ListFilter, "all">; query: string }) {
  const { messages, error, isError, hasNextPage, isFetchingNextPage, fetchNextPage, refresh } = useSearch(
    accountId,
    folder,
    query,
  );
  const empty = filterEmptyState(filter);
  return (
    <MessageList
      accountId={accountId}
      folder={folder}
      messages={messages}
      error={error}
      isError={isError}
      hasNextPage={hasNextPage}
      isFetchingNextPage={isFetchingNextPage}
      fetchNextPage={fetchNextPage}
      onRefresh={refresh}
      emptyIcon={FILTER_EMPTY_ICONS[filter]}
      emptyTitle={empty.title}
      emptyDescription={empty.description}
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
  account,
  filter,
  filterQuery,
  selection,
}: {
  account: MailAccount | undefined;
  filter: ListFilter;
  filterQuery: string | null;
  selection: ListSelection;
}) {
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
  // Inny folder albo filtr to inna lista, z własnym miejscem przewinięcia; oba hooki nie pytają serwera naraz.
  const listKey = `${account.id}:${folder}:${filter}`;
  if (filter !== "all" && filterQuery !== null) {
    return (
      <FilteredMessageList
        key={listKey}
        accountId={account.id}
        folder={folder}
        filter={filter}
        query={filterQuery}
        selection={selection}
      />
    );
  }
  return <UnfilteredMessageList key={listKey} accountId={account.id} folder={folder} selection={selection} />;
}

/** Wiadomości wybranego folderu, od najnowszych. */
export function Messages({
  selection,
  filter,
  onFilterChange,
}: {
  selection: ListSelection;
  filter: ListFilter;
  onFilterChange: (filter: ListFilter) => void;
}) {
  const { capabilities, folder: path, preferences, changePreferences } = useAppState();
  const { colors, radius } = useMobileTheme();
  const navigation = useNavigation<RootNavigation>();
  const account = useAccount();
  const folder = useFolder(account?.id, path);
  const [viewOpen, setViewOpen] = useState(false);
  const filterQuery = filteredSearch(filter, null);
  const filterActive = filter !== "all";
  const viewLabel = filterActive ? `Widok listy: ${LIST_FILTER_LABELS[filter]}` : "Widok listy";
  return (
    <>
      {account && selection.active ? (
        <SelectionHeader accountId={account.id} folder={path} selection={selection} query={filterQuery} />
      ) : (
        <ScreenHeader
          title={folder ? folderLabel(folder) : path === "INBOX" ? "Odebrane" : path}
          subtitle={account?.email}
          leading={<ProductIcon product="avenmail" size={28} />}
        >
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
                onPress={() => navigation.navigate("Search", { accountId: account.id, folder: path })}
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
        <MessagesContent account={account} filter={filter} filterQuery={filterQuery} selection={selection} />
      </Card>
      <ListViewSheet
        open={viewOpen}
        filter={filter}
        grouping={preferences.listGrouping}
        role={folder?.role}
        onFilterChange={onFilterChange}
        onGroupingChange={(listGrouping) => changePreferences({ listGrouping })}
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
