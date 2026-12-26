import { type ListFilter } from "@aven/client/display";
import { Screen, TabBar, useMobileTheme, type TabBarTab } from "@monorise-team/mobile/ui";
import FolderIcon from "lucide-react-native/icons/folder";
import Mail from "lucide-react-native/icons/mail";
import SettingsIcon from "lucide-react-native/icons/settings";
import { useMemo, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { SelectionBar } from "../parts/SelectionControls";
import { inboxUnread, useFolders, useFoldersOf, useOpenMailboxes } from "../queries";
import { useSelection } from "../use-selection";
import { Folders } from "./Folders";
import { Messages } from "./Messages";
import { Settings } from "./Settings";

type TabKey = "messages" | "folders" | "settings";
const NO_IDS: readonly string[] = [];

/** Trzy zakładki aplikacji. Raz otwarta zostaje w pamięci, żeby powrót nie gubił miejsca na liście. */
export function Tabs() {
  const { gap } = useMobileTheme();
  const { all, accounts, folder } = useOpenMailboxes();
  const accountIds = useMemo(() => accounts.map((item) => item.id), [accounts]);
  const { data: folders } = useFolders(all ? undefined : accountIds[0]);
  const allFolders = useFoldersOf(all ? accountIds : NO_IDS);
  const folderKey = `${all ? `all:${accountIds.join(",")}` : accountIds[0]}:${folder}`;
  const [filterIn, setFilterIn] = useState<{ key: string; filter: ListFilter }>({ key: folderKey, filter: "all" });
  const filter = filterIn.key === folderKey ? filterIn.filter : "all";
  const setFilter = (next: ListFilter) => setFilterIn({ key: folderKey, filter: next });
  const selection = useSelection(`${folderKey}:${filter}`);
  const [active, setActive] = useState<TabKey>("messages");
  const [opened, setOpened] = useState<readonly TabKey[]>(["messages"]);
  const unread = all ? accountIds.reduce((sum, id) => sum + inboxUnread(allFolders.get(id)), 0) : inboxUnread(folders);

  const tabs: readonly TabBarTab<TabKey>[] = [
    { key: "messages", label: "Wiadomości", icon: Mail, count: unread },
    { key: "folders", label: "Foldery", icon: FolderIcon },
    { key: "settings", label: "Ustawienia", icon: SettingsIcon },
  ];
  const showMessages = () => setActive("messages");
  const views: Record<TabKey, ReactNode> = {
    messages: <Messages selection={selection} filter={filter} onFilterChange={setFilter} />,
    folders: <Folders onOpen={showMessages} />,
    settings: <Settings onOpenAccount={showMessages} />,
  };
  return (
    <Screen>
      <View style={[styles.screen, { padding: gap, gap }]}>
        {opened.map((key) => (
          <View key={key} style={[styles.screen, { gap }, key === active ? null : styles.hidden]}>
            {views[key]}
          </View>
        ))}
        {accountIds.length > 0 && selection.active ? (
          <SelectionBar accountIds={accountIds} folder={folder} selection={selection} />
        ) : (
          <TabBar
            tabs={tabs}
            active={active}
            onChange={(key) => {
              setActive(key);
              setOpened((current) => (current.includes(key) ? current : [...current, key]));
            }}
          />
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  hidden: { display: "none" },
});
