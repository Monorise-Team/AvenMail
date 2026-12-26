import type { Folder } from "@aven/client";
import { canReadMail, flattenFolders, folderTree, unreadCount, type FolderNode } from "@aven/client/display";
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
} from "@monorise-team/mobile/ui";
import { useNavigation } from "@react-navigation/native";
import NoFolders from "lucide-react-native/icons/folder";
import FolderPlus from "lucide-react-native/icons/folder-plus";
import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { describeError, fullName } from "../api";
import { useAppState } from "../app-state";
import type { RootNavigation } from "../navigation";
import { AccountSheet } from "../parts/AccountSheet";
import { FolderIcon } from "../parts/FolderIcon";
import { FolderSheet, hasFolderSheet } from "../parts/FolderSheet";
import { ListBanner, ListSkeleton } from "../parts/ListStatus";
import { RowAvatar } from "../parts/RowAvatar";
import { useAccount, useFolders } from "../queries";

/** Wcięcie podfolderu. Głębsze poziomy zostają przy ostatnim, żeby nazwa zmieściła się w wierszu. */
const INDENT = 20;
const DEEPEST_INDENT = 4;

const LONG_PRESS = [{ name: "longpress", label: "Działania na folderze" }];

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

/** Skrzynka i jej foldery: odpowiednik paska bocznego z przeglądarki. */
export function Folders({ onOpen }: { onOpen: () => void }) {
  const { me, capabilities, folder: current, openFolder } = useAppState();
  const { colors } = useMobileTheme();
  const account = useAccount();
  const folders = useFolders(account?.id);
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
  return (
    <>
      <ScreenHeader title="Foldery">
        {account && folders.data ? (
          <IconButton
            icon={FolderPlus}
            label="Nowy folder"
            onPress={() => navigation.navigate("FolderName", { accountId: account.id, parent: null })}
          />
        ) : null}
      </ScreenHeader>
      <Card fill>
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
            {own.length > 0 ? (
              <View style={styles.section}>
                <SectionHeader title="Foldery" />
              </View>
            ) : null}
            {flattenFolders(own).map(row)}
          </ScrollView>
        )}
      </Card>
      <AccountSheet open={choosing} onClose={() => setChoosing(false)} />
      {account && sheet ? (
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
  folders: { padding: 8, gap: 2 },
  folder: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 12 },
  folderName: { flex: 1 },
  selected: { fontWeight: "600" },
  section: { marginHorizontal: -4 },
});
