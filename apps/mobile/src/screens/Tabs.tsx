import { type ListFilter } from "@aven/client/display";
import { Screen, TabBar, useMobileTheme, type TabBarTab } from "@monorise-team/mobile/ui";
import FolderIcon from "lucide-react-native/icons/folder";
import Mail from "lucide-react-native/icons/mail";
import SettingsIcon from "lucide-react-native/icons/settings";
import { useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useAppState } from "../app-state";
import { SelectionBar } from "../parts/SelectionControls";
import { useAccount, useFolders } from "../queries";
import { useSelection } from "../use-selection";
import { Folders } from "./Folders";
import { Messages } from "./Messages";
import { Settings } from "./Settings";

type TabKey = "messages" | "folders" | "settings";

/** Trzy zakładki aplikacji. Raz otwarta zostaje w pamięci, żeby powrót nie gubił miejsca na liście. */
export function Tabs() {
  const { gap } = useMobileTheme();
  const account = useAccount();
  const { folder } = useAppState();
  const { data: folders } = useFolders(account?.id);
  const folderKey = `${account?.id}:${folder}`;
  const [filterIn, setFilterIn] = useState<{ key: string; filter: ListFilter }>({ key: folderKey, filter: "all" });
  const filter = filterIn.key === folderKey ? filterIn.filter : "all";
  const setFilter = (next: ListFilter) => setFilterIn({ key: folderKey, filter: next });
  const selection = useSelection(`${folderKey}:${filter}`);
  const [active, setActive] = useState<TabKey>("messages");
  const [opened, setOpened] = useState<readonly TabKey[]>(["messages"]);
  const unread = folders?.find(({ role }) => role === "inbox")?.unread ?? 0;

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
        {account && selection.active ? (
          <SelectionBar accountId={account.id} folder={folder} selection={selection} />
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
