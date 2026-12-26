import type { MailAccount } from "@aven/client";
import { canManageMailboxes, canReadMail, canSendMail, folderLabel, newDraft } from "@aven/client/display";
import { Button, Card, EmptyState, IconButton, ProductIcon, ScreenHeader } from "@monorise-team/mobile/ui";
import { useNavigation } from "@react-navigation/native";
import InboxIcon from "lucide-react-native/icons/inbox";
import Plus from "lucide-react-native/icons/plus";
import SearchIcon from "lucide-react-native/icons/search";
import ShieldAlert from "lucide-react-native/icons/shield-alert";
import PenSquare from "lucide-react-native/icons/square-pen";
import { fullName, describeError } from "../api";
import { useAppState } from "../app-state";
import type { RootNavigation } from "../navigation";
import { ListSkeleton } from "../parts/ListStatus";
import { MessageList } from "../parts/MessageList";
import { SelectionHeader, type SelectionProps } from "../parts/SelectionControls";
import { useAccount, useAccounts, useFolder, useMessages } from "../queries";
import type { ListSelection } from "../use-selection";

function FolderMessageList({ accountId, folder, selection }: SelectionProps) {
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

function MessagesContent({ account, selection }: { account: MailAccount | undefined; selection: ListSelection }) {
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
  return (
    <FolderMessageList key={`${account.id}:${folder}`} accountId={account.id} folder={folder} selection={selection} />
  );
}

/** Wiadomości wybranego folderu, od najnowszych. */
export function Messages({ selection }: { selection: ListSelection }) {
  const { capabilities, folder: path } = useAppState();
  const navigation = useNavigation<RootNavigation>();
  const account = useAccount();
  const folder = useFolder(account?.id, path);
  return (
    <>
      {account && selection.active ? (
        <SelectionHeader accountId={account.id} folder={path} selection={selection} />
      ) : (
        <ScreenHeader
          title={folder ? folderLabel(folder) : path === "INBOX" ? "Odebrane" : path}
          subtitle={account?.email}
          leading={<ProductIcon product="avenmail" size={28} />}
        >
          {account && canReadMail(capabilities) ? (
            <IconButton
              icon={SearchIcon}
              label="Szukaj"
              onPress={() => navigation.navigate("Search", { accountId: account.id, folder: path })}
            />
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
        <MessagesContent account={account} selection={selection} />
      </Card>
    </>
  );
}
