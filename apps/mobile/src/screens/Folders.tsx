import type { Folder } from "@aven/client";
import {
  ALL_MAILBOXES_LABEL,
  canReadMail,
  FILES_LABEL,
  flattenFolders,
  folderTree,
  NEWSLETTERS_LABEL,
  unreadCount,
  type FolderNode,
} from "@aven/client/display";
import {
  AppText,
  Badge,
  Card,
  EmptyState,
  IconButton,
  ListItem,
  ScreenHeader,
  SectionHeader,
  Separator,
  useMobileTheme,
  type IconComponent,
} from "@monorise-team/mobile/ui";
import { useNavigation } from "@react-navigation/native";
import { useQueryClient } from "@tanstack/react-query";
import NoFolders from "lucide-react-native/icons/folder";
import FolderPlus from "lucide-react-native/icons/folder-plus";
import Mails from "lucide-react-native/icons/mails";
import Newspaper from "lucide-react-native/icons/newspaper";
import Paperclip from "lucide-react-native/icons/paperclip";
import { useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { describeError, fullName } from "../api";
import { useAppState } from "../app-state";
import type { RootNavigation } from "../navigation";
import { AccountSheet } from "../parts/AccountSheet";
import { FolderIcon } from "../parts/FolderIcon";
import { FolderSheet, hasFolderSheet } from "../parts/FolderSheet";
import { ListBanner, ListSkeleton } from "../parts/ListStatus";
import { RowAvatar } from "../parts/RowAvatar";
import { inboxUnread, useAccount, useFolders, useFoldersOf, useOpenMailboxes } from "../queries";

/** Wcięcie podfolderu. Głębsze poziomy zostają przy ostatnim, żeby nazwa zmieściła się w wierszu. */
const INDENT = 20;
const DEEPEST_INDENT = 4;

const LONG_PRESS = [{ name: "longpress", label: "Działania na folderze" }];
const NO_IDS: readonly string[] = [];

interface FolderRowProps {
  node: FolderNode;
  selected: boolean;
  onPress: () => void;
  /** Brak, gdy z folderem nie da się nic zrobić. */
  onLongPress?: () => void;
}

function FolderRow({ node: { folder, label, depth }, selected, onPress, onLongPress }: FolderRowProps) {
  const { colors, radius } = useMobileTheme();
  const count = unreadCount(folder);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={count > 0 ? `${label}, nieprzeczytane: ${count}` : label}
      accessibilityActions={onLongPress ? LONG_PRESS : undefined}
      onAccessibilityAction={onLongPress}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [
        styles.folder,
        { borderRadius: radius.row, paddingLeft: 12 + INDENT * Math.min(depth, DEEPEST_INDENT) },
        selected ? { backgroundColor: colors.selected } : pressed ? { backgroundColor: colors.pressed } : null,
      ]}
    >
      <FolderIcon role={folder.role} color={selected ? colors.accentText : colors.textSecondary} />
      <AppText numberOfLines={1} style={[styles.folderName, selected ? styles.selected : null]}>
        {label}
      </AppText>
      {count > 0 ? (
        // Plakietka sama ustawia się przy górnej krawędzi wiersza
        <View>
          <Badge label={String(count)} tone="accent" />
        </View>
      ) : null}
    </Pressable>
  );
}

/** Wiersz widoku zbiorczego, np. „Załączniki” albo „Newslettery”, taki sam w obu trybach listy. */
function CollectionRow({ icon: Icon, label, onPress }: { icon: IconComponent; label: string; onPress: () => void }) {
  const { colors, radius } = useMobileTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.folder,
        { borderRadius: radius.row },
        pressed ? { backgroundColor: colors.pressed } : null,
      ]}
    >
      <Icon size={20} color={colors.textSecondary} />
      <AppText numberOfLines={1} style={styles.folderName}>
        {label}
      </AppText>
    </Pressable>
  );
}

/** Skrzynka i jej foldery albo lista skrzynek przy „Wszystkich skrzynkach”: odpowiednik paska bocznego z przeglądarki. */
export function Folders({ onOpen }: { onOpen: () => void }) {
  const { me, capabilities, folder: current, openAccount, openFolder } = useAppState();
  const { colors, radius } = useMobileTheme();
  const queryClient = useQueryClient();
  const { all, accounts } = useOpenMailboxes();
  const accountIds = useMemo(() => accounts.map((item) => item.id), [accounts]);
  const account = useAccount();
  const folders = useFolders(all ? undefined : account?.id);
  const allFolders = useFoldersOf(all ? accountIds : NO_IDS);
  const [choosing, setChoosing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  /** Folder, którego dotyczy arkusz; `turn` zaczyna każdy arkusz od listy działań. */
  const [sheet, setSheet] = useState<{ folder: Folder; open: boolean; turn: number } | null>(null);
  const navigation = useNavigation<RootNavigation>();
  const { system, own } = folderTree(folders.data ?? []);
  const row = (node: FolderNode) => {
    const { folder } = node;
    return (
      <FolderRow
        key={folder.path}
        node={node}
        selected={folder.path === current}
        onPress={() => {
          openFolder(folder.path);
          onOpen();
        }}
        onLongPress={
          hasFolderSheet(folders.data ?? [], folder)
            ? () => setSheet((last) => ({ folder, open: true, turn: (last?.turn ?? 0) + 1 }))
            : undefined
        }
      />
    );
  };
  const accountName = account?.displayName ?? (me ? fullName(me) : account?.email);
  const totalUnread = all ? accountIds.reduce((sum, id) => sum + inboxUnread(allFolders.get(id)), 0) : 0;
  return (
    <>
      <ScreenHeader title="Foldery">
        {!all && account && folders.data ? (
          <IconButton
            icon={FolderPlus}
            label="Nowy folder"
            onPress={() => navigation.navigate("FolderName", { accountId: account.id, parent: null })}
          />
        ) : null}
      </ScreenHeader>
      <Card fill>
        {all ? (
          <>
            <ListItem
              title={ALL_MAILBOXES_LABEL}
              subtitle={`Skrzynki: ${accounts.length}`}
              leading={
                <View style={[styles.allIcon, { backgroundColor: colors.selected }]}>
                  <Mails size={18} color={colors.accentText} />
                </View>
              }
              onPress={() => setChoosing(true)}
            />
            <Separator />
            <ScrollView
              contentContainerStyle={styles.folders}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={() => {
                    setRefreshing(true);
                    void Promise.all(
                      accountIds.map((id) => queryClient.invalidateQueries({ queryKey: ["folders", id] })),
                    ).finally(() => setRefreshing(false));
                  }}
                  tintColor={colors.textMuted}
                  colors={[colors.accentText]}
                  progressBackgroundColor={colors.sheet}
                />
              }
            >
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: true }}
                accessibilityLabel={totalUnread > 0 ? `Odebrane, nieprzeczytane: ${totalUnread}` : "Odebrane"}
                onPress={onOpen}
                style={({ pressed }) => [
                  styles.folder,
                  { borderRadius: radius.row },
                  { backgroundColor: pressed ? colors.pressed : colors.selected },
                ]}
              >
                <FolderIcon role="inbox" color={colors.accentText} />
                <AppText numberOfLines={1} style={[styles.folderName, styles.selected]}>
                  Odebrane
                </AppText>
                {totalUnread > 0 ? (
                  <View>
                    <Badge label={String(totalUnread)} tone="accent" />
                  </View>
                ) : null}
              </Pressable>
              <CollectionRow
                icon={Paperclip}
                label={FILES_LABEL}
                onPress={() => navigation.navigate("Files", { accountId: null })}
              />
              {canReadMail(capabilities) ? (
                <CollectionRow
                  icon={Newspaper}
                  label={NEWSLETTERS_LABEL}
                  onPress={() => navigation.navigate("Newsletters", { accountId: null })}
                />
              ) : null}
              <View style={styles.section}>
                <SectionHeader title="Skrzynki" />
              </View>
              {accounts.map((item) => {
                const count = inboxUnread(allFolders.get(item.id));
                return (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    accessibilityLabel={count > 0 ? `${item.email}, nieprzeczytane: ${count}` : item.email}
                    onPress={() => {
                      openAccount(item.id);
                      onOpen();
                    }}
                    style={({ pressed }) => [
                      styles.folder,
                      { borderRadius: radius.row },
                      pressed ? { backgroundColor: colors.pressed } : null,
                    ]}
                  >
                    <RowAvatar name={item.displayName ?? item.email} seed={item.email} size={28} />
                    <AppText numberOfLines={1} style={styles.folderName}>
                      {item.email}
                    </AppText>
                    {count > 0 ? (
                      <View>
                        <Badge label={String(count)} tone="accent" />
                      </View>
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </>
        ) : (
          <>
            {account ? (
              <>
                <ListItem
                  title={accountName ?? account.email}
                  subtitle={account.email}
                  leading={<RowAvatar name={accountName ?? account.email} seed={account.email} />}
                  onPress={() => setChoosing(true)}
                />
                <Separator />
              </>
            ) : null}
            {!account || !canReadMail(capabilities) ? (
              <EmptyState
                icon={NoFolders}
                title={account ? "Brak uprawnienia do odczytu" : "Brak folderów"}
                description={
                  account
                    ? "Twoja rola nie pozwala na przeglądanie wiadomości."
                    : "Foldery pojawią się tutaj po podłączeniu skrzynki."
                }
              />
            ) : folders.isPending ? (
              <ListSkeleton label="Wczytywanie folderów" />
            ) : (
              <ScrollView
                contentContainerStyle={styles.folders}
                refreshControl={
                  <RefreshControl
                    refreshing={refreshing}
                    onRefresh={() => {
                      setRefreshing(true);
                      void folders.refetch().finally(() => setRefreshing(false));
                    }}
                    tintColor={colors.textMuted}
                    colors={[colors.accentText]}
                    progressBackgroundColor={colors.sheet}
                  />
                }
              >
                {folders.error ? <ListBanner tone="danger" message={describeError(folders.error)} /> : null}
                {system.map(row)}
                <CollectionRow
                  icon={Paperclip}
                  label={FILES_LABEL}
                  onPress={() => navigation.navigate("Files", { accountId: account.id })}
                />
                <CollectionRow
                  icon={Newspaper}
                  label={NEWSLETTERS_LABEL}
                  onPress={() => navigation.navigate("Newsletters", { accountId: account.id })}
                />
                {own.length > 0 ? (
                  <View style={styles.section}>
                    <SectionHeader title="Foldery" />
                  </View>
                ) : null}
                {flattenFolders(own).map(row)}
              </ScrollView>
            )}
          </>
        )}
      </Card>
      <AccountSheet open={choosing} onClose={() => setChoosing(false)} />
      {!all && account && sheet ? (
        <FolderSheet
          key={sheet.turn}
          accountId={account.id}
          folder={sheet.folder}
          open={sheet.open}
          onClose={() => setSheet({ ...sheet, open: false })}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  allIcon: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  folders: { padding: 8, gap: 2 },
  folder: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 12 },
  folderName: { flex: 1 },
  selected: { fontWeight: "600" },
  section: { marginHorizontal: -4 },
});
