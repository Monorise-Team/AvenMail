import type { Folder } from "@aven/client";
import { canReadMail, folderLabel } from "@aven/client/display";
import {
  AppText,
  Badge,
  Card,
  EmptyState,
  ListItem,
  ScreenHeader,
  SectionHeader,
  Separator,
  useMobileTheme,
} from "@monorise-team/mobile/ui";
import NoFolders from "lucide-react-native/icons/folder";
import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { describeError, fullName } from "../api";
import { useAppState } from "../app-state";
import { AccountSheet } from "../parts/AccountSheet";
import { FolderIcon } from "../parts/FolderIcon";
import { ListBanner, ListSkeleton } from "../parts/ListStatus";
import { RowAvatar } from "../parts/RowAvatar";
import { useAccount, useFolders } from "../queries";

/** Licznik jak w przeglądarce: tylko przy Odebranych, wersjach roboczych i własnych folderach. */
const unreadCount = ({ role, unread }: Folder): number =>
  role === null || role === "inbox" || role === "drafts" ? unread : 0;

function FolderRow({ folder, selected, onPress }: { folder: Folder; selected: boolean; onPress: () => void }) {
  const { colors, radius } = useMobileTheme();
  const count = unreadCount(folder);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={count > 0 ? `${folderLabel(folder)}, nieprzeczytane: ${count}` : folderLabel(folder)}
      onPress={onPress}
      style={({ pressed }) => [
        styles.folder,
        { borderRadius: radius.row },
        selected ? { backgroundColor: colors.selected } : pressed ? { backgroundColor: colors.pressed } : null,
      ]}
    >
      <FolderIcon role={folder.role} color={selected ? colors.accentText : colors.textSecondary} />
      <AppText numberOfLines={1} style={[styles.folderName, selected ? styles.selected : null]}>
        {folderLabel(folder)}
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
  const known = folders.data?.filter((folder) => folder.role) ?? [];
  const own = folders.data?.filter((folder) => !folder.role) ?? [];
  const row = (folder: Folder) => (
    <FolderRow
      key={folder.path}
      folder={folder}
      selected={folder.path === current}
      onPress={() => {
        openFolder(folder.path);
        onOpen();
      }}
    />
  );
  const accountName = account?.displayName ?? (me ? fullName(me) : account?.email);
  return (
    <>
      <ScreenHeader title="Foldery" />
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
            {known.map(row)}
            {own.length > 0 ? (
              <View style={styles.section}>
                <SectionHeader title="Foldery" />
              </View>
            ) : null}
            {own.map(row)}
          </ScrollView>
        )}
      </Card>
      <AccountSheet open={choosing} onClose={() => setChoosing(false)} />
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
