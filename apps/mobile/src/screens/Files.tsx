import {
  ALL_MAILBOXES_LABEL,
  AUTO_PAGES,
  canSendMail,
  DEFAULT_FILES_CHOICE,
  FILE_FILTER_LABELS,
  FILE_FILTERS,
  FILE_PERIOD_LABELS,
  fileDetails,
  filePerson,
  FILES_LABEL,
  filterFiles,
  folderLabel,
  formatSize,
  groupByDate,
  isStored,
  listDate,
  mailboxNames,
  newDraft,
  type FileFilter,
  type FilePeriod,
  type FilesLayout,
  type LibraryFile,
  type MailFile,
} from "@aven/client/display";
import {
  AppText,
  Button,
  Card,
  EmptyState,
  IconButton,
  OptionItem,
  Screen,
  ScreenHeader,
  Separator,
  Sheet,
  Skeleton,
  TextField,
  useMobileTheme,
} from "@monorise-team/mobile/ui";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useQuery } from "@tanstack/react-query";
import Ellipsis from "lucide-react-native/icons/ellipsis";
import Eye from "lucide-react-native/icons/eye";
import LayoutGrid from "lucide-react-native/icons/layout-grid";
import List from "lucide-react-native/icons/list";
import Mail from "lucide-react-native/icons/mail";
import Paperclip from "lucide-react-native/icons/paperclip";
import SearchX from "lucide-react-native/icons/search-x";
import ShieldAlert from "lucide-react-native/icons/shield-alert";
import SlidersHorizontal from "lucide-react-native/icons/sliders-horizontal";
import PenSquare from "lucide-react-native/icons/square-pen";
import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Keyboard,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  type FlatListProps,
} from "react-native";
import { describeError } from "../api";
import { useAppState } from "../app-state";
import { buildFileRows, GRID_GAP, GRID_PADDING, gridColumns, type FileListRow } from "../file-rows";
import type { RootStackParams } from "../navigation";
import { FileKindIcon, useOpenFile } from "../parts/Attachments";
import { FilesScopeSheet } from "../parts/FilesScopeSheet";
import { ListBanner } from "../parts/ListStatus";
import { canThumbnail, thumbnailQuery, useAccounts, useFiles, useFolders } from "../queries";

/** Miniatury plików, które tylko przemknęły przy przewijaniu, nie pobierają się. */
const VIEWABILITY_CONFIG = { minimumViewTime: 150, itemVisiblePercentThreshold: 10 };
const NO_ACCOUNTS: readonly { id: string; email: string }[] = [];
const NOTHING_SEEN: ReadonlySet<string> = new Set();

function LibraryThumbnail({
  accountId,
  file,
  enabled,
  size = 44,
  iconSize = 22,
}: {
  accountId: string;
  file: MailFile;
  enabled: boolean;
  size?: number;
  iconSize?: number;
}) {
  const [broken, setBroken] = useState(false);
  const { data } = useQuery({ ...thumbnailQuery(accountId, file), enabled: enabled && canThumbnail(file) });
  if (data && !broken) {
    return (
      <Image
        source={{ uri: data }}
        resizeMode="cover"
        style={StyleSheet.absoluteFill}
        onError={() => setBroken(true)}
      />
    );
  }
  return <FileKindIcon file={file} size={size} iconSize={iconSize} />;
}

interface TileProps {
  item: LibraryFile;
  person: string;
  date: string;
  details: string;
  label: string;
  seen: boolean;
  busy: boolean;
  disabled: boolean;
  onOpen: () => void;
  onMore: () => void;
}

function GridTile({ item, person, date, details, label, seen, busy, disabled, onOpen, onMore }: TileProps) {
  const { colors, radius } = useMobileTheme();
  const { accountId, file } = item;
  return (
    <View style={styles.tileWrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ busy, disabled }}
        disabled={disabled}
        onPress={onOpen}
        onLongPress={onMore}
        style={({ pressed }) => [
          styles.tile,
          {
            borderRadius: radius.row,
            borderColor: colors.border,
            backgroundColor: pressed ? colors.pressed : colors.control,
          },
        ]}
      >
        <View style={styles.cover}>
          <LibraryThumbnail accountId={accountId} file={file} enabled={seen} />
          {busy ? (
            <View style={[styles.busyOverlay, { backgroundColor: colors.screen }]}>
              <ActivityIndicator size={20} color={colors.textMuted} />
            </View>
          ) : null}
        </View>
        <View style={styles.tileCaption}>
          <AppText variant="secondary" numberOfLines={1}>
            {file.name}
          </AppText>
          <View style={styles.personRow}>
            <AppText variant="muted" numberOfLines={1} style={styles.person}>
              {person}
            </AppText>
            <AppText variant="muted" style={styles.date}>
              {`· ${date}`}
            </AppText>
          </View>
          <AppText variant="muted" numberOfLines={1}>
            {details}
          </AppText>
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Więcej: ${file.name}`}
        hitSlop={8}
        onPress={onMore}
        style={({ pressed }) => [
          styles.cornerMore,
          { backgroundColor: pressed ? colors.pressed : colors.screen, borderColor: colors.border },
        ]}
      >
        <Ellipsis size={16} color={colors.text} />
      </Pressable>
    </View>
  );
}

function FileRow({
  item,
  person,
  subject,
  date,
  details,
  label,
  seen,
  busy,
  disabled,
  onOpen,
  onMore,
}: TileProps & { subject: string }) {
  const { colors, radius } = useMobileTheme();
  const { accountId, file } = item;
  return (
    <View style={styles.listRow}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ busy, disabled }}
        disabled={disabled}
        onPress={onOpen}
        onLongPress={onMore}
        style={({ pressed }) => [styles.listMain, pressed ? { backgroundColor: colors.pressed } : null]}
      >
        <View style={[styles.rowThumb, { borderRadius: radius.row }]}>
          <LibraryThumbnail accountId={accountId} file={file} enabled={seen} size={44} iconSize={22} />
          {busy ? (
            <View style={[styles.busyOverlay, { backgroundColor: colors.screen }]}>
              <ActivityIndicator size={16} color={colors.textMuted} />
            </View>
          ) : null}
        </View>
        <View style={styles.rowText}>
          <AppText numberOfLines={1}>{file.name}</AppText>
          <AppText variant="muted" numberOfLines={1}>
            {`${person} · ${subject}`}
          </AppText>
        </View>
        <View style={styles.rowMeta}>
          <AppText variant="muted" style={styles.rowDate}>
            {date}
          </AppText>
          <AppText variant="muted" numberOfLines={1}>
            {details}
          </AppText>
        </View>
      </Pressable>
      <IconButton icon={Ellipsis} label={`Więcej: ${file.name}`} onPress={onMore} />
    </View>
  );
}

function FilesSkeleton({ layout, columns }: { layout: FilesLayout; columns: number }) {
  if (layout === "list") {
    return (
      <View accessible aria-busy aria-label="Pobieranie spisu plików" style={styles.skeletonList}>
        {Array.from({ length: 8 }, (_, index) => (
          <Skeleton key={index} style={styles.skeletonRow} />
        ))}
      </View>
    );
  }
  const rows = Math.ceil(8 / columns);
  return (
    <View accessible aria-busy aria-label="Pobieranie spisu plików" style={styles.skeletonGrid}>
      {Array.from({ length: rows }, (_, rowIndex) => (
        <View key={rowIndex} style={styles.gridRow}>
          {Array.from({ length: columns }, (_, colIndex) => (
            <Skeleton key={colIndex} style={styles.skeletonTile} />
          ))}
        </View>
      ))}
    </View>
  );
}

/** „Załączniki”: pliki z otwartej skrzynki albo ze wszystkich skrzynek w jednym miejscu, od najnowszych. */
export function Files({ route, navigation }: NativeStackScreenProps<RootStackParams, "Files">) {
  const { accountId } = route.params;
  const all = accountId === null;
  const { capabilities, preferences, changePreferences } = useAppState();
  const { colors, gap, radius } = useMobileTheme();
  const { filesLayout } = preferences;
  const accountsQuery = useAccounts();
  const allAccounts = accountsQuery.data ?? NO_ACCOUNTS;
  const account = all ? undefined : accountsQuery.data?.find((item) => item.id === accountId);
  const accountIds = useMemo(
    () => (all ? allAccounts.map((item) => item.id) : accountId ? [accountId] : []),
    [all, allAccounts, accountId],
  );
  const several = accountIds.length > 1;
  const names = useMemo(() => mailboxNames(allAccounts), [allAccounts]);
  const emails = useMemo(() => new Map(allAccounts.map((item) => [item.id, item.email])), [allAccounts]);
  const foldersQuery = useFolders(all ? undefined : accountId);

  const [folder, setFolder] = useState<string | null>(DEFAULT_FILES_CHOICE.folder);
  const [period, setPeriod] = useState<FilePeriod>(DEFAULT_FILES_CHOICE.period);
  const [filter, setFilter] = useState<FileFilter>(DEFAULT_FILES_CHOICE.filter);
  const [text, setText] = useState(DEFAULT_FILES_CHOICE.text);
  const [scopeOpen, setScopeOpen] = useState(false);
  const [menu, setMenu] = useState<{ item: LibraryFile; open: boolean } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [listWidth, setListWidth] = useState(0);
  const [seenKeys, setSeenKeys] = useState<ReadonlySet<string>>(NOTHING_SEEN);

  const activeFolder = all ? null : folder;
  const {
    data,
    error,
    isPending,
    isFetching,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
    files: libraryFiles,
    failed,
    refresh,
  } = useFiles(accountIds, activeFolder, period);
  const files = useMemo(() => filterFiles(libraryFiles, filter, text), [libraryFiles, filter, text]);
  const groups = useMemo(() => groupByDate(files, ({ message }) => message.date), [files]);
  const columns = gridColumns(listWidth);
  const rows = useMemo(() => buildFileRows(groups, filesLayout, columns), [groups, filesLayout, columns]);
  const openFileMutation = useOpenFile();
  const { mutate: openAttachment, isPending: opening, variables: openingVars } = openFileMutation;
  const busyKey = opening ? openingVars.file.key : null;

  const narrowed = filter !== "all" || text.trim() !== "";
  const scopeActive = activeFolder !== null || period !== DEFAULT_FILES_CHOICE.period;
  const loadedPages = data?.pages.length ?? 0;

  const folderName = (path: string): string => {
    const found = foldersQuery.data?.find((item) => item.path === path);
    return found ? folderLabel(found) : path;
  };
  const scopeSummary = scopeActive
    ? [activeFolder ? folderName(activeFolder) : null, FILE_PERIOD_LABELS[period]].filter(Boolean).join(" · ")
    : null;

  const onViewableItemsChanged = useCallback<NonNullable<FlatListProps<FileListRow>["onViewableItemsChanged"]>>(
    ({ viewableItems }) => {
      setSeenKeys((current) => {
        let next: Set<string> | null = null;
        for (const token of viewableItems) {
          const row = token.item;
          if (!row) continue;
          if (row.kind === "grid") {
            for (const item of row.items) {
              if (!current.has(item.file.key)) {
                next ??= new Set(current);
                next.add(item.file.key);
              }
            }
          } else if (row.kind === "item" && !current.has(row.item.file.key)) {
            next ??= new Set(current);
            next.add(row.item.file.key);
          }
        }
        return next ?? current;
      });
    },
    [],
  );

  const entryOf = (item: LibraryFile) => {
    const { file, message } = item;
    const person = filePerson(item, emails.get(item.accountId));
    const date = listDate(message.date);
    const busy = busyKey === file.key;
    const mailboxName = several ? names.get(item.accountId) : undefined;
    return {
      item,
      person,
      date,
      subject: message.subject || "(bez tematu)",
      details: busy ? "Pobieranie…" : [fileDetails(file), ...(mailboxName ? [mailboxName] : [])].join(" · "),
      label: `Otwórz ${file.name}, ${person}, ${date}, ${formatSize(file.size)}`,
      seen: seenKeys.has(file.key),
      busy,
      disabled: opening,
      onOpen: () => openAttachment({ accountId: item.accountId, file }),
      onMore: () => {
        Keyboard.dismiss();
        setMenu({ item, open: true });
      },
    };
  };

  const layoutLabel = filesLayout === "grid" ? "Pokaż jako listę" : "Pokaż miniatury";
  const menuAccount = menu ? accountsQuery.data?.find((item) => item.id === menu.item.accountId) : undefined;
  const canSendMenuFile = Boolean(menu && canSendMail(capabilities) && menuAccount && isStored(menu.item.file.source));
  const showFooter = Boolean(isFetchNextPageError || hasNextPage || (data && period !== "all"));

  return (
    <Screen>
      <View style={[styles.fill, { padding: gap, gap }]}>
        <ScreenHeader
          title={FILES_LABEL}
          subtitle={all ? ALL_MAILBOXES_LABEL : account?.email}
          onBack={() => navigation.goBack()}
        >
          <IconButton
            icon={filesLayout === "grid" ? List : LayoutGrid}
            label={layoutLabel}
            onPress={() => changePreferences({ filesLayout: filesLayout === "grid" ? "list" : "grid" })}
          />
          <View style={scopeActive ? { backgroundColor: colors.selected, borderRadius: radius.control } : undefined}>
            <IconButton
              icon={SlidersHorizontal}
              label="Zakres plików"
              onPress={() => {
                Keyboard.dismiss();
                setScopeOpen(true);
              }}
            />
          </View>
        </ScreenHeader>

        <Card fill>
          <View style={styles.controls}>
            <TextField
              label="Szukaj po nazwie, osobie albo temacie"
              placeholder="Szukaj po nazwie, osobie albo temacie"
              autoCorrect={false}
              autoCapitalize="none"
              autoComplete="off"
              clearButtonMode="while-editing"
              returnKeyType="search"
              value={text}
              onChangeText={setText}
            />
            <ScrollView
              horizontal
              style={styles.chipsScroll}
              contentContainerStyle={styles.chips}
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {FILE_FILTERS.map((item) => {
                const selected = filter === item;
                return (
                  <Pressable
                    key={item}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setFilter(item)}
                    style={({ pressed }) => [
                      styles.chip,
                      { borderRadius: radius.control },
                      selected
                        ? { backgroundColor: colors.selected }
                        : pressed
                          ? { backgroundColor: colors.pressed }
                          : null,
                    ]}
                  >
                    <AppText
                      variant="secondary"
                      numberOfLines={1}
                      style={selected ? { color: colors.accentText, fontWeight: "600" } : undefined}
                    >
                      {FILE_FILTER_LABELS[item]}
                    </AppText>
                  </Pressable>
                );
              })}
            </ScrollView>
            {scopeSummary ? (
              <AppText variant="muted" numberOfLines={1} style={styles.scope}>
                {scopeSummary}
              </AppText>
            ) : null}
          </View>
          <Separator />

          {failed.map(({ accountId: failedId, error: reason }) => (
            <ListBanner
              key={failedId}
              tone="warning"
              message={`Bez plików ze skrzynki ${emails.get(failedId) ?? ""}. ${reason}`}
            />
          ))}

          <View style={styles.fill} onLayout={(event) => setListWidth(event.nativeEvent.layout.width)}>
            {accountsQuery.isPending || (accountIds.length > 0 && isPending) ? (
              <FilesSkeleton layout={filesLayout} columns={columns} />
            ) : error && !data ? (
              <EmptyState
                icon={ShieldAlert}
                title="Nie udało się pobrać spisu plików"
                description={describeError(error)}
                action={{ label: "Spróbuj ponownie", busy: isFetching, onPress: () => void refresh() }}
              />
            ) : (
              <FlatList
                data={rows}
                keyExtractor={(row) => row.key}
                extraData={{ seenKeys, busyKey, opening }}
                contentContainerStyle={rows.length === 0 ? styles.emptyContainer : styles.listContent}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                viewabilityConfig={VIEWABILITY_CONFIG}
                onViewableItemsChanged={onViewableItemsChanged}
                onEndReached={() => {
                  // Przy pustym wyniku po filtrowaniu nie dociągamy kolejnych stron w pętli
                  if (
                    hasNextPage &&
                    !isFetching &&
                    !isFetchNextPageError &&
                    loadedPages < AUTO_PAGES &&
                    files.length > 0
                  ) {
                    void fetchNextPage();
                  }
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
                renderItem={({ item: row }) => {
                  if (row.kind === "header") {
                    return (
                      <View style={styles.sectionHeader}>
                        <AppText variant="caption" accessibilityRole="header" numberOfLines={1}>
                          {row.title}
                        </AppText>
                      </View>
                    );
                  }
                  if (row.kind === "grid") {
                    const emptySlots = columns - row.items.length;
                    return (
                      <View style={styles.gridRow}>
                        {row.items.map((item) => {
                          const entry = entryOf(item);
                          return <GridTile key={item.file.key} {...entry} />;
                        })}
                        {emptySlots > 0
                          ? Array.from({ length: emptySlots }, (_, index) => (
                              <View key={`spacer:${index}`} style={styles.tileSpacer} />
                            ))
                          : null}
                      </View>
                    );
                  }
                  const entry = entryOf(row.item);
                  return (
                    <View>
                      {row.first ? null : <Separator />}
                      <FileRow {...entry} />
                    </View>
                  );
                }}
                ListEmptyComponent={
                  narrowed ? (
                    <EmptyState
                      icon={SearchX}
                      title="Nic nie pasuje"
                      description={
                        hasNextPage
                          ? "Wśród pokazanych dotąd plików nie ma takiego. Możesz sprawdzić starsze."
                          : "Zmień szukany tekst, rodzaj plików albo okres."
                      }
                      action={{
                        label: "Pokaż wszystkie",
                        variant: "secondary",
                        onPress: () => {
                          setFilter("all");
                          setText("");
                        },
                      }}
                    />
                  ) : (
                    <EmptyState
                      icon={Paperclip}
                      title="Nie ma tu załączników"
                      description={
                        period === "all"
                          ? "Pojawią się tu pliki z wiadomości, które wyślesz albo dostaniesz."
                          : "W wybranym okresie nie było wiadomości z plikami."
                      }
                    />
                  )
                }
                ListFooterComponent={
                  showFooter ? (
                    <View style={styles.footer}>
                      {isFetchNextPageError ? (
                        <AppText variant="error" accessibilityRole="alert" style={styles.footerError}>
                          {describeError(error)}
                        </AppText>
                      ) : null}
                      {hasNextPage ? (
                        <Button
                          variant="secondary"
                          label={isFetchingNextPage ? "Ładowanie…" : "Pokaż starsze"}
                          busy={isFetchingNextPage}
                          disabled={isFetchingNextPage}
                          onPress={() => void fetchNextPage()}
                        />
                      ) : data && period !== "all" ? (
                        <Button
                          variant="secondary"
                          label="Szukaj też w starszych wiadomościach"
                          onPress={() => setPeriod("all")}
                        />
                      ) : null}
                    </View>
                  ) : undefined
                }
              />
            )}
          </View>
        </Card>
      </View>

      <FilesScopeSheet
        open={scopeOpen}
        period={period}
        folder={activeFolder}
        folders={all ? undefined : foldersQuery.data}
        onPeriodChange={setPeriod}
        onFolderChange={setFolder}
        onClose={() => setScopeOpen(false)}
      />

      <Sheet
        open={menu?.open ?? false}
        title={menu?.item.file.name ?? ""}
        onClose={() => setMenu((current) => (current ? { ...current, open: false } : null))}
      >
        {menu ? (
          <>
            <OptionItem
              label="Otwórz"
              leading={<Eye size={20} color={colors.textSecondary} />}
              disabled={opening}
              onPress={() => {
                const { item } = menu;
                setMenu({ item, open: false });
                openAttachment({ accountId: item.accountId, file: item.file });
              }}
            />
            <OptionItem
              label="Pokaż wiadomość"
              leading={<Mail size={20} color={colors.textSecondary} />}
              onPress={() => {
                const { item } = menu;
                setMenu({ item, open: false });
                navigation.navigate("Message", {
                  accountId: item.accountId,
                  folder: item.message.folder,
                  uid: item.message.uid,
                });
              }}
            />
            {canSendMenuFile && menuAccount && isStored(menu.item.file.source) ? (
              <OptionItem
                label="Wyślij w nowej wiadomości"
                leading={<PenSquare size={20} color={colors.textSecondary} />}
                onPress={() => {
                  const { item } = menu;
                  if (!isStored(item.file.source)) return;
                  setMenu({ item, open: false });
                  navigation.navigate("Compose", {
                    accountId: menuAccount.id,
                    draft: newDraft(menuAccount, {
                      attachments: [{ name: item.file.name, size: item.file.size, ref: item.file.source }],
                    }),
                  });
                }}
              />
            ) : null}
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  controls: { paddingHorizontal: 12, paddingTop: 12, paddingBottom: 8, gap: 8 },
  chipsScroll: { flexGrow: 0 },
  chips: { gap: 4 },
  chip: { minHeight: 40, paddingHorizontal: 12, alignItems: "center", justifyContent: "center" },
  scope: { paddingHorizontal: 2 },
  listContent: { paddingBottom: 16 },
  emptyContainer: { flexGrow: 1, justifyContent: "center" },
  sectionHeader: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6 },
  gridRow: { flexDirection: "row", gap: GRID_GAP, paddingHorizontal: GRID_PADDING, paddingBottom: GRID_GAP },
  tileWrap: { flex: 1 },
  tileSpacer: { flex: 1 },
  tile: { flex: 1, overflow: "hidden", borderWidth: 1 },
  cover: { height: 104, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  busyOverlay: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", opacity: 0.8 },
  tileCaption: { paddingHorizontal: 10, paddingVertical: 8, gap: 2 },
  personRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  person: { flexShrink: 1 },
  date: { flexShrink: 0 },
  cornerMore: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  listRow: { flexDirection: "row", alignItems: "center", paddingRight: 4 },
  listMain: {
    flex: 1,
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingLeft: 12,
    paddingVertical: 8,
  },
  rowThumb: { width: 44, height: 44, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  rowText: { flex: 1, gap: 2 },
  rowMeta: { maxWidth: "38%", flexShrink: 0, alignItems: "flex-end", gap: 2 },
  rowDate: { fontVariant: ["tabular-nums"] },
  skeletonGrid: { padding: GRID_PADDING, gap: GRID_GAP },
  skeletonTile: { flex: 1, height: 164 },
  skeletonList: { padding: 12, gap: 12 },
  skeletonRow: { height: 48 },
  footer: { alignItems: "center", gap: 8, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  footerError: { textAlign: "center" },
});
