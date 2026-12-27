"use client";

import { ApiError, type AvenClient } from "@aven/client";
import {
  ALL_MAILBOXES_LABEL,
  ALL_MAILBOXES_SEARCH,
  canManageMailboxes,
  canManageTemplates,
  canReadMail,
  canSendMail,
  canShowStarredFirst,
  contactFromQuery,
  contactSearchFolder,
  DEFAULT_FILES_CHOICE,
  draftFromMailto,
  draftFromMessage,
  errorMessage,
  filteredSearch,
  folderLabel,
  formatAddresses,
  groupList,
  groupThreads,
  isInside,
  isStored,
  mailboxNames,
  mayHaveThread,
  mergeMailboxes,
  moveTargets,
  normalizeSearch,
  pathAfterMove,
  permanentRemovalQuestion,
  resolveAccessDenialMessage,
  rowNumber,
  rowSource,
  searchPlaceholder,
  STARRED_SEARCH,
  threadInMailbox,
  visibleThreads,
  withStarred,
  type Draft,
  type LibraryFile,
  type ListFilter,
  type NewsletterSender,
  type Thread,
} from "@aven/client/display";
import type { Folder, MailAccount, Me, Message, MessageRef, MessageSummary } from "@aven/contracts";
import {
  AppShell,
  Button,
  Card,
  cn,
  ConfirmDialog,
  createSequenceTracker,
  EmptyState,
  ShortcutsHelp,
  TitleBar,
  ToastProvider,
  TooltipProvider,
  useCommandPalette,
  useToast,
  type SequenceTracker,
} from "@monorise-team/ui";
import {
  infiniteQueryOptions,
  QueryClient,
  QueryClientProvider,
  queryOptions,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Inbox, Plus, RefreshCw, ShieldAlert } from "lucide-react";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react";
import { readAccountParam } from "../lib/access.js";
import { useAccounts } from "../lib/accounts.js";
import { ALL_MAILBOXES, allMailboxesQuery, INBOX_PATH } from "../lib/all-mailboxes.js";
import { MailContext, useMailClient, type MailContextValue, type Platform } from "../lib/context.js";
import { downloadInBrowser } from "../lib/files.js";
import { useFolderActions } from "../lib/folder-actions.js";
import { takeMailLink } from "../lib/mail-links.js";
import { refreshFiles } from "../lib/mailbox-files.js";
import { refreshNewsletters } from "../lib/newsletters.js";
import { useMessageActions } from "../lib/message-actions.js";
import { openMessageWindow, parseMessageWindow, type WindowedMessage } from "../lib/message-window.js";
import {
  foldersQuery,
  unreadInInbox,
  unreadTitle,
  useDocumentTitle,
  useFoldersOf,
  useNewMail,
  type NewMailTarget,
} from "../lib/new-mail.js";
import { useOutbox, type ArchiveSource, type ReplyOrigin, type ReturnedMessage } from "../lib/outbox.js";
import { changePreferences, readPreferences, usePreferences } from "../lib/preferences.js";
import { printMessage } from "../lib/print.js";
import { richDraft, richForward, richNew, richReply } from "../lib/rich-drafts.js";
import {
  FIXED_SHORTCUTS,
  SHORTCUT_ACTIONS,
  shortcutsFor,
  useShortcuts,
  type ShortcutActionId,
} from "../lib/shortcuts.js";
import { companySignatureQuery } from "../lib/templates.js";
import { threadQuery } from "../lib/thread-query.js";
import { useMessageImages } from "../lib/trusted-senders.js";
import { APPEARANCE_SECTION, openHash, parseView, SHORTCUTS_SECTION, useHash, VIEW_HASHES } from "../lib/views.js";
import { announceSignOut, useWindowSync } from "../lib/window-sync.js";
import { useWriting, type Reading } from "../lib/writing.js";
import { AccountDialog } from "./AccountDialog.js";
import { ComposerDock } from "./ComposerDock.js";
import { ContactCardProvider } from "./ContactCard.js";
import { FilesView } from "./FilesView.js";
import { FolderDialogs } from "./FolderDialogs.js";
import { MailboxDialog } from "./MailboxDialog.js";
import { MailCommands } from "./MailCommands.js";
import { MailPreferences } from "./MailPreferences.js";
import { MailSidebar } from "./MailSidebar.js";
import { messageAt, MessageList } from "./MessageList.js";
import type { WriteActions } from "./MessageMenu.js";
import { MessageWindowEnd } from "./MessageWindowEnd.js";
import { DEFAULT_NEWSLETTERS_CHOICE, NewslettersView } from "./NewslettersView.js";
import { Reader } from "./Reader.js";
import { MailboxSettings, SettingsView } from "./SettingsView.js";
import { ShortcutSettings } from "./ShortcutSettings.js";
import { LoadErrorView, LoadingView, NoAccessView, SignIn, SupportEndedView } from "./SignIn.js";
import { SupportView } from "./SupportView.js";
import { TemplateSettings } from "./TemplateSettings.js";

const PAGE_SIZE = 50;
const MARK_READ_DELAY_MS = 2_000;

/** Wspólna definicja wyszukiwania w jednej skrzynce, żeby „Z gwiazdką na górze” dzieliło pamięć z filtrem. */
const searchQuery = (client: AvenClient, accountId: string | null, folder: string, query: string | null) =>
  infiniteQueryOptions({
    queryKey: ["messages", accountId, folder, "search", query] as const,
    queryFn: ({ pageParam }) => client.mail.search(accountId!, folder, query!, pageParam, PAGE_SIZE),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
  });

/** Jak często AvenMail sprawdza, czy zgoda na dostęp serwisowy jeszcze trwa (ADR-0119). */
const SUPPORT_CHECK_MS = 60_000;

const isSignedOut = (error: unknown): boolean => error instanceof ApiError && error.status === 401;

export interface MailAppProps {
  client: AvenClient;
  platform: Platform;
  /** Logowanie kontem Monorise w aplikacji na komputer (zob. MailContextValue.signIn). */
  signIn?: (cancelled: AbortSignal) => Promise<string | null>;
  /** Wylogowanie w aplikacji na komputer (zob. MailContextValue.signOut). */
  signOut?: () => Promise<void>;
  /** Zapis pliku w aplikacji na komputer (zob. MailContextValue.saveFile); domyślnie robi to przeglądarka. */
  saveFile?: MailContextValue["saveFile"];
}

/** Cała poczta: logowanie, skrzynki, foldery, lista, czytanie i pisanie. Wspólna dla przeglądarki i komputera. */
export function MailApp({ client, platform, signIn, signOut, saveFile = downloadInBrowser }: MailAppProps) {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: true } } }),
  );
  const context = useMemo(
    () => ({ client, platform, signIn, signOut, saveFile }),
    [client, platform, signIn, signOut, saveFile],
  );
  return (
    <MailContext value={context}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          {/* Po prawej stoi okno pisania */}
          <ToastProvider position="bottom-left">
            <Session />
          </ToastProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </MailContext>
  );
}

function Session() {
  const { client, signOut } = useMailClient();
  const queryClient = useQueryClient();
  const hash = useHash();
  const [busy, setBusy] = useState(false);
  useWindowSync();
  // W trybie wsparcia sprawdzamy sesję co minutę i po powrocie do okna, żeby po końcu zgody dane firmy zniknęły
  // z ekranu także bez kliknięcia.
  const me = useQuery({
    queryKey: ["me"],
    queryFn: () => client.session.me(),
    retry: false,
    refetchInterval: ({ state }) => (state.data?.support && !isSignedOut(state.error) ? SUPPORT_CHECK_MS : false),
    refetchOnWindowFocus: ({ state }) => (state.data?.support ? "always" : true),
  });

  const handleSignOut = useCallback(async () => {
    setBusy(true);
    try {
      if (signOut) await signOut();
      else await client.session.signOut().catch(() => null);
      announceSignOut();
      // Ostatni profil zostaje do odpowiedzi serwera: po nim widać, czy skończyła się sesja osoby, czy operatora
      queryClient.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== "me" });
      await me.refetch();
    } finally {
      setBusy(false);
    }
  }, [client, me, queryClient, signOut]);

  if (me.isPending) {
    return <LoadingView />;
  }
  if (isSignedOut(me.error)) {
    if (me.data?.support) return <SupportEndedView />;
    return (
      <SignIn
        onSignedIn={() => {
          void queryClient.invalidateQueries();
        }}
      />
    );
  }
  // Chwilowa awaria przy odświeżaniu profilu nie zamyka otwartej poczty ani pisanej wiadomości
  if (!me.data) {
    return <LoadErrorView error={errorMessage(me.error)} onRetry={() => void me.refetch()} />;
  }

  if (me.data.support) {
    return <SupportView me={me.data} support={me.data.support} busy={busy} onSignOut={() => void handleSignOut()} />;
  }

  const accessDenialMessage = resolveAccessDenialMessage(me.data.capabilities);
  if (accessDenialMessage) {
    return (
      <NoAccessView
        me={me.data}
        message={accessDenialMessage}
        busy={busy || me.isFetching}
        onRetry={() => void me.refetch()}
        onSignOut={() => void handleSignOut()}
      />
    );
  }

  const windowed = parseMessageWindow(hash);
  return (
    <Mailbox
      // Osobne okno i zwykła poczta nie mają wspólnego stanu
      key={windowed ? hash : "mail"}
      windowed={windowed}
      me={me.data}
      busy={busy}
      onSignOut={() => void handleSignOut()}
    />
  );
}

interface Selection {
  folder: string;
  uid: number | null;
}

const INBOX: Selection = { folder: INBOX_PATH, uid: null };
type HotkeyTarget = ShortcutActionId | "settings" | "appearance";
/** Otwarte okna, które zasłaniają pocztę; okno pisania stoi obok niej, więc nie ma `data-state`. */
const MODAL = '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]';
/** Skróty, które mają sens przy jednej wiadomości w osobnym oknie. */
const WINDOW_SHORTCUTS: ReadonlySet<HotkeyTarget> = new Set([
  "reply",
  "replyAll",
  "forward",
  "star",
  "seen",
  "archive",
  "move",
  "junk",
  "remove",
]);
const NO_FOLDERS: readonly Folder[] = [];
const NO_ACCOUNTS: readonly MailAccount[] = [];
const NO_IDS: readonly string[] = [];
const NOTHING_CHECKED: ReadonlySet<number> = new Set();
const NOTHING_COLLAPSED: ReadonlySet<string> = new Set();

interface MailboxProps {
  me: Me;
  busy: boolean;
  /** Osobne okno z jedną wiadomością; `null` w zwykłej poczcie. */
  windowed: WindowedMessage | null;
  onSignOut: () => void;
}

function Mailbox({ me, busy, windowed, onSignOut }: MailboxProps) {
  // Czytany tutaj, a nie w `Session`: po `openHash` zmiana stanu poczty i nowy widok wchodzą w jednym rysowaniu
  const hash = useHash();
  const { client, platform } = useMailClient();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const view = parseView(hash);
  const userName = me.employee.fullName || me.account.email || "Konto Monorise";
  const allowRead = canReadMail(me.capabilities);
  const allowSend = canSendMail(me.capabilities);
  const allowManageMailboxes = canManageMailboxes(me.capabilities);
  const allowManageTemplates = canManageTemplates(me.capabilities);

  const accounts = useAccounts();
  const preferences = usePreferences();
  const shortcuts = useShortcuts();
  const [accountId, setAccountId] = useState<string | null>(() =>
    typeof window === "undefined" ? null : (windowed?.accountId ?? readAccountParam(window.location.search)),
  );
  const [allWanted, setAllWanted] = useState(
    () => typeof window !== "undefined" && !accountId && readPreferences().allMailboxes,
  );
  const [selection, setSelection] = useState<Selection>(
    windowed ? { folder: windowed.folder, uid: windowed.uid } : INBOX,
  );
  const [filter, setFilter] = useState<ListFilter>("all");
  const [searchInput, setSearchInput] = useState("");
  const [activeSearch, setActiveSearch] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [accountDialog, setAccountDialog] = useState(false);
  /** Nowa skrzynka, której podpowiadamy podpis firmowy. */
  const [suggested, setSuggested] = useState<{ account: MailAccount; signature: string } | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const palette = useCommandPalette();
  /** Wybór w „Załącznikach” i „Newsletterach”; folder jest wspólny z `account`, bo w innej skrzynce może go nie być. */
  const [filesChoice, setFilesChoice] = useState({ ...DEFAULT_FILES_CHOICE, folderOf: "" });
  const [newslettersChoice, setNewslettersChoice] = useState({ ...DEFAULT_NEWSLETTERS_CHOICE, folderOf: "" });
  /** Przewinięcie „Załączników” i „Newsletterów” dla każdego zestawu skrzynek, na powrót z wiadomości. */
  const [scrolls, setScrolls] = useState<Readonly<Record<string, number>>>({});

  const clearSearch = useCallback(() => {
    setSearchInput("");
    setActiveSearch(null);
  }, []);

  // W innej skrzynce ten sam numer to inna wiadomość, więc osobne okno nie szuka jej gdzie indziej
  const account: MailAccount | undefined =
    accounts.data?.find((a) => a.id === accountId) ?? (windowed ? undefined : accounts.data?.[0]);
  const activeId = account?.id ?? null;
  /** Wspólna lista ma sens dopiero przy dwóch skrzynkach. */
  const hasAll = allowRead && (accounts.data?.length ?? 0) > 1;
  /**
   * „Wszystkie skrzynki”: na liście są Odebrane każdej z nich, a `account` i `selection` wskazują otwartą wiadomość.
   * Wiersze listy mają numery z `rowNumber`; przy jednej skrzynce to po prostu UID.
   */
  const all = hasAll && allWanted;
  const mailboxIds = useMemo(
    () => (all && accounts.data ? accounts.data.map(({ id }) => id) : activeId ? [activeId] : NO_IDS),
    [accounts.data, activeId, all],
  );
  const rowOf = (from: string, uid: number): number => rowNumber(Math.max(0, mailboxIds.indexOf(from)), uid);

  const folders = useQuery({ ...foldersQuery(client, activeId), enabled: Boolean(activeId && allowRead) });
  const allFolders = useFoldersOf(all ? mailboxIds : NO_IDS);
  const foldersIn = (id: string): readonly Folder[] =>
    (id === activeId ? folders.data : allFolders.get(id)) ?? NO_FOLDERS;
  const allUnread = all ? new Map([...allFolders].map(([id, list]) => [id, unreadInInbox(list)])) : null;
  const unread = allUnread
    ? [...allUnread.values()].reduce((sum, count) => sum + count, 0)
    : unreadInInbox(folders.data);

  const effectiveSearch = filteredSearch(filter, activeSearch);
  const currentFolder = folders.data?.find((folder) => folder.path === selection.folder);
  const folderRole = all ? "inbox" : currentFolder?.role;
  const folderName = all ? ALL_MAILBOXES_LABEL : currentFolder ? folderLabel(currentFolder) : selection.folder;
  const starredFirstActive =
    !windowed && preferences.starredFirst && canShowStarredFirst(folderRole, filter, activeSearch);

  const messages = useInfiniteQuery({
    queryKey: ["messages", activeId, selection.folder],
    queryFn: ({ pageParam }) => client.mail.messages(activeId!, selection.folder, pageParam, PAGE_SIZE),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
    enabled: Boolean(activeId && allowRead && !all && !effectiveSearch),
  });
  const search = useInfiniteQuery({
    ...searchQuery(client, activeId, selection.folder, effectiveSearch),
    enabled: Boolean(activeId && allowRead && !all && effectiveSearch),
  });
  const mailboxes = useInfiniteQuery({
    ...allMailboxesQuery(client, queryClient, mailboxIds, effectiveSearch),
    enabled: all,
  });
  const starredOwn = useInfiniteQuery({
    ...searchQuery(client, activeId, selection.folder, STARRED_SEARCH),
    enabled: Boolean(activeId && allowRead && !all && starredFirstActive),
  });
  const starredAll = useInfiniteQuery({
    ...allMailboxesQuery(client, queryClient, mailboxIds, STARRED_SEARCH),
    enabled: all && starredFirstActive,
  });
  const activeFeed = all ? mailboxes : effectiveSearch ? search : messages;
  const starredFeed = all ? starredAll : starredOwn;
  const { refetch: refetchList } = activeFeed;
  const ownFeed = effectiveSearch ? search : messages;
  const list: MessageSummary[] = useMemo(
    () => ownFeed.data?.pages.flatMap((page) => page.messages) ?? [],
    [ownFeed.data],
  );
  const threading = preferences.groupThreads && folderRole !== "drafts";
  const merged = useMemo(
    () => (all ? mergeMailboxes(mailboxes.data?.pages ?? [], mailboxIds, threading) : null),
    [all, mailboxes.data, mailboxIds, threading],
  );
  const baseRows: readonly Thread[] = useMemo(
    () =>
      merged?.threads ?? (threading ? groupThreads(list) : list.map((item) => ({ latest: item, messages: [item] }))),
    [list, merged, threading],
  );
  const starredRows = useMemo((): readonly Thread[] | null => {
    if (!starredFirstActive) return null;
    if (all) {
      return starredAll.data ? mergeMailboxes(starredAll.data.pages, mailboxIds, threading).threads : null;
    }
    return starredOwn.data
      ? starredOwn.data.pages.flatMap((page) => page.messages.map((item) => ({ latest: item, messages: [item] })))
      : null;
  }, [all, mailboxIds, starredAll.data, starredFirstActive, starredOwn.data, threading]);
  const rows: readonly Thread[] = useMemo(
    () => (starredFirstActive ? withStarred(baseRows, starredRows, threading) : baseRows),
    [baseRows, starredFirstActive, starredRows, threading],
  );
  const groups = useMemo(
    () => groupList(rows, preferences.listGrouping, folderRole, { starredFirst: starredFirstActive }),
    [rows, preferences.listGrouping, folderRole, starredFirstActive],
  );
  const names = useMemo(() => mailboxNames(accounts.data ?? NO_ACCOUNTS), [accounts.data]);
  /** Skrzynki, z których są wiersze listy, pliki i newslettery. */
  const shownAccounts = useMemo(
    () =>
      (accounts.data ?? NO_ACCOUNTS)
        .filter(({ id }) => mailboxIds.includes(id))
        .map(({ id, email }) => ({ id, email, name: names.get(id) ?? email })),
    [accounts.data, mailboxIds, names],
  );
  const emailOf = (id: string): string | undefined => accounts.data?.find((item) => item.id === id)?.email;
  const mailboxOf = (row: number) => {
    const id = mailboxIds[rowSource(row).mailbox];
    const email = id && emailOf(id);
    return email ? { name: names.get(id) ?? email, email } : undefined;
  };
  /** Foldery skrzynki, z której są te wiersze; wiersze z kilku skrzynek nie mają wspólnych folderów. */
  const foldersOf = (threads: readonly Thread[]): readonly Folder[] => {
    const [from, ...others] = new Set(threads.map(({ latest }) => mailboxIds[rowSource(latest.uid).mailbox]));
    return from && !others.length ? foldersIn(from) : NO_FOLDERS;
  };

  const rowAt = (number: number): Thread | undefined =>
    rows.find((row) => row.latest.uid === number || row.messages.some((item) => item.uid === number));

  const submitSearch = useCallback(() => {
    const normalized = normalizeSearch(searchInput);
    if (!normalized) return;
    if (normalized === activeSearch) void refetchList();
    else setActiveSearch(normalized);
  }, [activeSearch, refetchList, searchInput]);

  const messageQuery = (from: string | null, folder: string, uid: number | null) =>
    queryOptions({
      queryKey: ["message", from, folder, uid],
      queryFn: () => client.mail.message(from!, folder, uid!),
      staleTime: 5 * 60_000,
      retry: (count, error) => !(error instanceof ApiError && error.code === "NOT_FOUND") && count < 1,
    });
  const message = useQuery({
    ...messageQuery(activeId, selection.folder, selection.uid),
    enabled: Boolean(activeId && selection.uid && allowRead),
  });
  // Po temacie widać na pasku systemu, które okno jest które
  useDocumentTitle((windowed && message.data?.subject) || unreadTitle(windowed ? 0 : unread));

  // Otwarta wersja robocza mogła zostać zastąpiona nowszym UID: wracamy do listy bez komunikatu błędu
  const messageNotFound = message.error instanceof ApiError && message.error.code === "NOT_FOUND";
  const openUid = messageNotFound ? null : selection.uid;
  const openRow = openUid !== null && activeId ? rowOf(activeId, openUid) : null;
  const selectedRow = openRow !== null ? rowAt(openRow) : undefined;
  const selectedRowUid = selectedRow ? selectedRow.latest.uid : openRow;
  /** Otwarta rozmowa z numerami wiadomości z jej skrzynki, dla czytnika i okna pisania. */
  const openedThread = useMemo(() => selectedRow && threadInMailbox(selectedRow), [selectedRow]);

  const refreshLists = useCallback(async () => {
    if (all) {
      // Najpierw foldery: po nich widać, czy skrzynka z odrzuconym hasłem już działa
      await queryClient.invalidateQueries({ queryKey: ["folders"] });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["messages"] }),
        queryClient.invalidateQueries({ queryKey: ["thread"] }),
      ]);
      return;
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["folders", activeId] }),
      queryClient.invalidateQueries({ queryKey: ["messages", activeId] }),
      queryClient.invalidateQueries({ queryKey: ["thread", activeId] }),
    ]);
  }, [activeId, all, queryClient]);

  /** Lista, której dotyczy zaznaczenie i zwinięte grupy; zmiana widoku czyści oba stany. */
  const listKey = JSON.stringify([
    all,
    mailboxIds,
    selection.folder,
    activeSearch,
    filter,
    preferences.listGrouping,
    preferences.starredFirst,
  ]);
  const [checkedIn, setCheckedIn] = useState({
    listKey,
    mailboxIds,
    folder: selection.folder,
    rows: NOTHING_CHECKED,
  });
  const checked = checkedIn.listKey === listKey ? checkedIn.rows : NOTHING_CHECKED;
  const checkedRows = rows.filter((row) => row.messages.some(({ uid }) => checked.has(uid)));
  const setChecked = (numbers: Iterable<number>) =>
    setCheckedIn({ listKey, mailboxIds, folder: selection.folder, rows: new Set(numbers) });
  const [collapsedIn, setCollapsedIn] = useState({ listKey, ids: NOTHING_COLLAPSED });
  const collapsed = collapsedIn.listKey === listKey ? collapsedIn.ids : NOTHING_COLLAPSED;
  const toggleGroup = (id: string) =>
    setCollapsedIn((current) => {
      const next = new Set(current.listKey === listKey ? current.ids : NOTHING_COLLAPSED);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return { listKey, ids: next };
    });
  /** Wiersze w kolejności z ekranu: wszystkie i bez tych ze zwiniętych grup. */
  const orderedRows = useMemo(() => visibleThreads(groups, () => false), [groups]);
  const visibleRows = useMemo(() => visibleThreads(groups, ({ id }) => collapsed.has(id)), [groups, collapsed]);
  /** Wiadomość, w której ktoś kliknął „Pokaż obrazy”. */
  const [imagesShownKey, setImagesShownKey] = useState<string | null>(null);
  const activeIdRef = useRef<string | null>(activeId);
  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);
  /** Otwarte menu z folderami dla zaznaczonych albo otwartej wiadomości. */
  const [moving, setMoving] = useState(false);
  /** Od tego wiersza zaznacza kliknięcie z klawiszem Shift. */
  const checkedFrom = useRef<number | null>(null);
  const pendingReadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelPendingRead = useCallback(() => {
    if (pendingReadTimer.current !== null) {
      clearTimeout(pendingReadTimer.current);
      pendingReadTimer.current = null;
    }
  }, []);

  const actions = useMessageActions({
    accountIds: mailboxIds,
    folder: selection.folder,
    foldersIn,
    emailOf,
    onTaken: (uids, from, folder) => {
      if (activeIdRef.current === from) {
        setSelection((current) =>
          current.folder === folder && current.uid && uids.includes(current.uid) ? { ...current, uid: null } : current,
        );
      }
      setCheckedIn((current) => {
        const mailbox = current.mailboxIds.indexOf(from);
        if (mailbox < 0 || current.folder !== folder) return current;
        const taken = new Set(uids.map((uid) => rowNumber(mailbox, uid)));
        return { ...current, rows: new Set([...current.rows].filter((row) => !taken.has(row))) };
      });
    },
  });
  const setFlags = (numbers: readonly number[], flags: { seen?: boolean; flagged?: boolean }) => {
    if (flags.seen !== undefined) cancelPendingRead();
    actions.setFlags(numbers, flags);
  };
  // Przekazujemy osobny obiekt do listy i palety, żeby `actions.asked` i `actions.archive` pozostały poza refem
  const openWindow = (message: WindowedMessage) => {
    if (openMessageWindow(message)) return;
    toast({
      tone: "warning",
      title: "Przeglądarka zablokowała nowe okno",
      description: "Pozwól tej stronie otwierać okna i spróbuj ponownie.",
    });
  };
  const openRowWindow = (number: number) => {
    const { mailbox, uid } = rowSource(number);
    const from = mailboxIds[mailbox];
    if (from) openWindow({ accountId: from, folder: selection.folder, uid });
  };
  // Okno aplikacji na komputer nie może otwierać następnych
  const canOpenWindow = platform === "web" && !windowed;
  const menuActions = { ...actions, setFlags, openWindow: canOpenWindow ? openRowWindow : undefined };

  const openMessage = (number: number) => {
    const { mailbox, uid } = rowSource(number);
    const from = mailboxIds[mailbox];
    if (!from) return;
    setImagesShownKey(null);
    if (all) setAccountId(from);
    setSelection((current) => ({ ...current, uid }));
    const row = rowAt(number);
    checkedFrom.current = row?.latest.uid ?? number;
    // Razem z wiadomością, a nie po niej, żeby rozmowa nie dochodziła z opóźnieniem
    if (threading && row && mayHaveThread(row.latest, row)) {
      void queryClient.prefetchQuery(threadQuery(client, from, selection.folder, uid));
    }
  };
  const check = (number: number, range = false) => {
    const target = rowAt(number);
    if (!target) return;
    const from = range ? visibleRows.findIndex((row) => row.latest.uid === checkedFrom.current) : -1;
    checkedFrom.current = target.latest.uid;
    if (from >= 0) {
      const to = visibleRows.findIndex((row) => row.latest.uid === target.latest.uid);
      if (to >= 0) {
        const between = visibleRows.slice(Math.min(from, to), Math.max(from, to) + 1);
        setChecked([...checked, ...between.flatMap((row) => row.messages.map((item) => item.uid))]);
        return;
      }
    }
    const rowUids = new Set(target.messages.map((item) => item.uid));
    const allChecked = target.messages.every((item) => checked.has(item.uid));
    setChecked(allChecked ? [...checked].filter((other) => !rowUids.has(other)) : [...checked, ...rowUids]);
  };

  // Otwarta rozmowa staje się przeczytana według ustawienia; zmiana ustawienia w trakcie nie działa wstecz
  const opened = openUid ? message.data : undefined;
  const openedKey = opened ? `${activeId ?? ""}\0${selection.folder}\0${opened.uid}` : null;
  const images = useMessageImages(opened, {
    shown: openedKey !== null && imagesShownKey === openedKey,
    onShow: () => setImagesShownKey(openedKey),
    enabled: allowRead,
  });
  const printOpened =
    platform === "web" && opened ? () => void printMessage(opened, { remoteImages: images.visible }) : undefined;
  const onMessageOpened = useEffectEvent(() => {
    if (!opened || openRow === null) return;
    const unread = new Set<number>();
    if (!opened.seen) unread.add(openRow);
    for (const item of selectedRow?.messages ?? []) {
      if (!item.seen) unread.add(item.uid);
    }
    if (unread.size === 0) return;
    const numbers = [...unread];
    if (preferences.markRead === "instant") {
      actions.setFlags(numbers, { seen: true });
    } else if (preferences.markRead === "delayed") {
      pendingReadTimer.current = setTimeout(() => {
        pendingReadTimer.current = null;
        if (readPreferences().markRead === "delayed") actions.setFlags(numbers, { seen: true });
      }, MARK_READ_DELAY_MS);
    }
  });
  useEffect(() => {
    if (openedKey !== null) onMessageOpened();
    return cancelPendingRead;
  }, [openedKey, cancelPendingRead]);

  /** Ostatnio otwarty wiersz i jego miejsce na liście, żeby J i K szły dalej także po jego zamknięciu. */
  const lastOpened = useRef({ listKey, uid: 0, index: 0 });
  useEffect(() => {
    const index = orderedRows.findIndex((row) => row.latest.uid === selectedRowUid);
    if (selectedRowUid && index >= 0) lastOpened.current = { listKey, uid: selectedRowUid, index };
  }, [orderedRows, listKey, selectedRowUid]);
  const step = (by: 1 | -1) => {
    const last = lastOpened.current.listKey === listKey ? lastOpened.current : null;
    const at = orderedRows.findIndex((row) => row.latest.uid === (selectedRowUid ?? last?.uid));
    // Na miejscu wiadomości zabranej z listy jest już następna
    let next = at >= 0 ? at + by : (last?.index ?? 0) + Math.min(by, 0);
    next = Math.max(0, Math.min(orderedRows.length - 1, next));
    let item = orderedRows[next];
    while (item && !visibleRows.includes(item)) item = orderedRows[(next += by)];
    if (item) openMessage(item.latest.uid);
  };

  const reading = useMemo<Reading | null>(
    () =>
      activeId && openUid !== null
        ? {
            accountId: activeId,
            folder: selection.folder,
            uids: [openUid, ...(openedThread?.messages.map(({ uid }) => uid) ?? [])],
          }
        : null,
    [activeId, openUid, openedThread, selection.folder],
  );
  const writing = useWriting(reading);
  /** Miejsce pod otwartą wiadomością; `null`, gdy czytnika nie ma na ekranie, np. w „Ustawieniach”. */
  const [composeSlot, setComposeSlot] = useState<HTMLElement | null>(null);
  const openWriting = (message: Parameters<typeof writing.open>[0]) =>
    writing.open({ ...message, draft: richDraft(message.draft) });
  const startNew = (start?: Partial<Draft>) => {
    if (account) openWriting({ accountId: account.id, draft: richNew(account, start) });
  };
  // Adres e-mail kliknięty na innej stronie (`lib/mail-links.ts`)
  const openMailLink = useEffectEvent(() => {
    const href = takeMailLink();
    if (href && allowSend) startNew(draftFromMailto(href));
  });
  useEffect(() => {
    if (accounts.isSuccess && !windowed) openMailLink();
  }, [accounts.isSuccess, hash, windowed]);

  const replyArchiveSource = (from: string, folder: string, uid: number): ArchiveSource | undefined => {
    const role = foldersIn(from).find(({ path }) => path === folder)?.role;
    // Jak „Archiwizuj” w czytniku (serwer tworzy Archive przy pierwszym użyciu), dodatkowo bez Wysłanych
    if (role === "archive" || role === "all" || role === "drafts" || role === "sent") return undefined;
    const row = folder === selection.folder ? rowAt(rowOf(from, uid)) : undefined;
    return { accountId: from, folder, uids: row ? threadInMailbox(row).messages.map((item) => item.uid) : [uid] };
  };

  /** Pobiera wiadomość, jeśli nie jest otwarta, i zaczyna z niej pisać. */
  const writeFrom = async (
    from: string,
    folder: string,
    uid: number,
    start: (message: Message) => Draft,
    origin?: Pick<ReturnedMessage, "source" | "origin">,
  ) => {
    const query = messageQuery(from, folder, uid);
    try {
      const draft = start(queryClient.getQueryData(query.queryKey) ?? (await queryClient.fetchQuery(query)));
      openWriting({ accountId: from, draft, ...origin });
    } catch (error) {
      toast({ tone: "danger", title: "Nie udało się otworzyć wiadomości", description: errorMessage(error) });
    }
  };
  /** Odpowiedź i przekazanie wychodzą ze skrzynki, do której przyszła wiadomość. */
  const respond = (kind: ReplyOrigin["kind"], from: string, folder: string, uid: number) => {
    const own = accounts.data?.find(({ id }) => id === from);
    if (!own) return;
    // Odpowiedź na inną wiadomość niż otwarta, np. z menu na liście, ma własne okno
    const beside =
      reading !== null && from === reading.accountId && (folder !== reading.folder || reading.uids.includes(uid));
    const origin: ReplyOrigin = {
      kind,
      folder,
      uid,
      opened: beside ? { folder: reading.folder, uid: reading.uids[0]! } : undefined,
    };
    if (writing.resumeReply(from, origin)) return;
    void writeFrom(
      from,
      folder,
      uid,
      (message) =>
        kind === "forward" ? richForward(message, folder, own) : richReply(message, own, kind === "replyAll"),
      { origin, source: kind === "forward" ? undefined : replyArchiveSource(from, folder, uid) },
    );
  };
  const respondToRow = (kind: ReplyOrigin["kind"], number: number) => {
    const { mailbox, uid } = rowSource(number);
    const from = mailboxIds[mailbox];
    if (from) respond(kind, from, selection.folder, uid);
  };
  const write: WriteActions | undefined =
    allowSend && account
      ? {
          onReply: (number) => respondToRow("reply", number),
          onReplyAll: (number) => respondToRow("replyAll", number),
          onForward: (number) => respondToRow("forward", number),
          onContinueDraft: (number) => {
            const { folder } = selection;
            const { mailbox, uid } = rowSource(number);
            const from = mailboxIds[mailbox];
            if (!from || writing.resumeDraft(from, { folder, uid })) return;
            void writeFrom(from, folder, uid, (source) => draftFromMessage(source, folder));
          },
        }
      : undefined;

  const handleDraftRemoved = useCallback(
    (from: string, ref: MessageRef) => {
      queryClient.removeQueries({ queryKey: ["message", from, ref.folder, ref.uid] });
      if (from !== activeId) return;
      setSelection((current) =>
        current.folder === ref.folder && current.uid === ref.uid ? { ...current, uid: null } : current,
      );
    },
    [activeId, queryClient],
  );
  const outbox = useOutbox({
    onReturned: openWriting,
    onDraftRemoved: handleDraftRemoved,
  });

  const openAccount = useCallback(
    (id: string) => {
      setImagesShownKey(null);
      setAllWanted(false);
      setAccountId(id);
      setSelection(INBOX);
      setFilter("all");
      clearSearch();
    },
    [clearSearch],
  );

  const handleCreated = async (created: MailAccount) => {
    openAccount(created.id);
    if (!allowSend) return;
    // Bez podpisu firmowego nowa skrzynka działa tak samo
    const signature = await queryClient.fetchQuery(companySignatureQuery(client)).catch(() => null);
    if (signature) setSuggested({ account: created, signature });
  };

  /** Wybór z menu, paska albo palety zostaje na następny raz. */
  const chooseAccount = (id: string) => {
    openAccount(id);
    changePreferences({ allMailboxes: false });
    openHash(VIEW_HASHES.mail);
  };
  const chooseAll = () => {
    if (all) closeMessage();
    else {
      // W tym czasie listę mogły zmienić działania w pojedynczych skrzynkach
      void queryClient.invalidateQueries({ queryKey: ["messages", ALL_MAILBOXES], refetchType: "none" });
      setAllWanted(true);
      showFolder(INBOX_PATH);
    }
    changePreferences({ allMailboxes: true });
    openHash(VIEW_HASHES.mail);
  };

  const openFolder = (path: string, uid: number | null = null) => {
    setAllWanted(false);
    showFolder(path, uid);
  };
  const showFolder = (path: string, uid: number | null = null) => {
    setImagesShownKey(null);
    setSelection({ folder: path, uid });
    setFilter("all");
    clearSearch();
    openHash(VIEW_HASHES.mail);
  };
  const openFileMessage = ({ accountId: from, message: { folder, uid } }: LibraryFile) => {
    // Wspólna lista ma tylko Odebrane; wiadomość z innego folderu otwieramy w jej skrzynce
    if (folder !== INBOX_PATH) setAllWanted(false);
    setAccountId(from);
    showFolder(folder, uid);
  };
  /** Wiadomości nadawcy newslettera w jego folderze, a przy wspólnej liście ze wszystkich skrzynek. */
  const openSender = ({ from }: NewsletterSender, folder: string) => {
    showFolder(folder);
    const query = contactFromQuery(from.address);
    if (!query) return;
    setSearchInput(query);
    setActiveSearch(query);
  };
  const sendFile = ({ accountId: from, file: { name, size, source } }: LibraryFile) => {
    const own = accounts.data?.find(({ id }) => id === from);
    if (!own || !isStored(source)) return;
    openWriting({ accountId: from, draft: richNew(own, { attachments: [{ name, size, ref: source }] }) });
  };
  const folderActions = useFolderActions(activeId, {
    onMoved: (account, folder, path) => {
      if (account !== activeIdRef.current) return;
      setSelection((current) => ({ ...current, folder: pathAfterMove(current.folder, folder, path) }));
    },
    onRemoved: (account, folder) => {
      if (account !== activeIdRef.current) return;
      setSelection((current) => (isInside(folder, current.folder) ? INBOX : current));
    },
  });
  useNewMail({
    accounts: accounts.data ?? NO_ACCOUNTS,
    activeId,
    allIds: all ? mailboxIds : null,
    folder: selection.folder,
    enabled: allowRead && !windowed,
    onOpen: (target: NewMailTarget) => {
      setAccountId(target.accountId);
      showFolder(target.folder, target.uid);
    },
  });

  const closeMessage = useCallback(() => {
    setImagesShownKey(null);
    setSelection((current) => ({ ...current, uid: null }));
  }, []);

  /** Otwarta rozmowa jako wiersz listy, także gdy samej listy z nią jeszcze nie ma. */
  const unlisted = opened && openRow !== null ? { ...opened, uid: openRow } : undefined;
  const openedRow: Thread | undefined =
    opened && (selectedRow ?? (unlisted && { latest: unlisted, messages: [unlisted] }));

  /** Wiersze (rozmowy), których dotyczy skrót: zaznaczone, otwarty albo ten, na którym stoi klawiatura. */
  const shortcutTargets = (): readonly Thread[] => {
    if (checkedRows.length) return checkedRows;
    if (openedRow) return [openedRow];
    const focused = messageAt(document.activeElement);
    return focused !== null ? rows.filter((row) => row.latest.uid === focused) : [];
  };

  const focusSearch = () => {
    searchRef.current?.focus();
    searchRef.current?.select();
  };

  const hotkeyCandidates = useMemo(() => {
    const candidates: { id: HotkeyTarget; shortcut: string }[] = [
      { id: "settings", shortcut: FIXED_SHORTCUTS.settings },
      { id: "appearance", shortcut: FIXED_SHORTCUTS.appearance },
    ];
    for (const action of SHORTCUT_ACTIONS) {
      const shortcut = shortcuts.keys[action.id];
      if (!shortcut) continue;
      if (view === "mail" || action.category === "Przechodzenie") {
        candidates.push({ id: action.id, shortcut });
      }
    }
    if (view === "mail" && shortcuts.keys.remove) {
      candidates.push({ id: "remove", shortcut: "Delete" });
    }
    return windowed ? candidates.filter(({ id }) => WINDOW_SHORTCUTS.has(id)) : candidates;
  }, [shortcuts.keys, view, windowed]);

  /** Wykonuje skrót i mówi, czy działanie zostało uruchomione. */
  const runShortcut = (id: HotkeyTarget): boolean => {
    if (id === "settings") {
      openHash(VIEW_HASHES.settings);
      return true;
    }
    if (id === "appearance") {
      openHash(APPEARANCE_SECTION.href);
      return true;
    }
    if (id === "goInbox") {
      if (!allowRead || !account) return false;
      if (all) chooseAll();
      else openFolder(folders.data?.find(({ role }) => role === "inbox")?.path ?? INBOX_PATH);
      return true;
    }
    if (id === "goSent" || id === "goDrafts" || id === "goArchive") {
      if (!allowRead || !account) return false;
      const role = id === "goSent" ? "sent" : id === "goDrafts" ? "drafts" : "archive";
      const target = folders.data?.find((folder) => folder.role === role);
      if (!target) return false;
      openFolder(target.path);
      return true;
    }
    if (id === "goFiles" || id === "goNewsletters") {
      if (!allowRead || !account || (!all && !folders.data)) return false;
      openHash(id === "goFiles" ? VIEW_HASHES.files : VIEW_HASHES.newsletters);
      return true;
    }

    const targets = allowRead ? shortcutTargets() : [];
    const uids = targets.flatMap((row) => row.messages.map(({ uid }) => uid));
    const { archive } = actions;
    const targetFolders = foldersOf(targets);
    const junk = targetFolders.find(({ role }) => role === "junk");
    switch (id) {
      case "next":
      case "previous":
        if (allowRead) step(id === "next" ? 1 : -1);
        return allowRead;
      case "compose":
        if (allowSend) startNew();
        return allowSend;
      case "reply":
      case "replyAll":
      case "forward":
        if (!write || !opened || openRow === null || opened.draft) return false;
        (id === "reply"
          ? preferences.defaultReply === "all"
            ? write.onReplyAll
            : write.onReply
          : id === "replyAll"
            ? write.onReplyAll
            : write.onForward)(openRow);
        return true;
      case "star": {
        const allStarred = targets.every((row) => row.messages.some(({ flagged }) => flagged));
        actions.setFlags(allStarred ? uids : targets.map(({ latest }) => latest.uid), { flagged: !allStarred });
        return uids.length > 0;
      }
      case "seen":
        setFlags(uids, { seen: targets.every((row) => row.messages.every(({ seen }) => !seen)) });
        return uids.length > 0;
      case "select": {
        const uid = messageAt(document.activeElement) ?? selectedRowUid;
        if (allowRead && uid) check(uid);
        return Boolean(allowRead && uid);
      }
      case "archive":
        archive?.(uids);
        return Boolean(archive && uids.length);
      case "move":
        if (!(checkedRows.length || opened) || !moveTargets(targetFolders, selection.folder).length) return false;
        setMoving(true);
        return true;
      case "junk":
        if (junk) actions.move(uids, junk.path);
        return Boolean(junk && uids.length);
      case "remove":
        actions.remove(uids);
        return uids.length > 0;
      case "search":
        if (!allowRead || !activeId) return false;
        focusSearch();
        return true;
    }
  };

  // Jeden tracker dla poczty i stałych skrótów `g o` / `g w`, żeby sekwencja nie uruchamiała też skrótu z drugiego klawisza
  const onKey = useEffectEvent((event: KeyboardEvent, tracker: SequenceTracker) => {
    const target = event.target instanceof HTMLElement ? event.target : null;
    // Escape, który właśnie zamknął okno, np. podgląd pliku, nie zamyka też wiadomości pod nim
    if (event.defaultPrevented || event.isComposing || moving || document.querySelector(MODAL)) {
      tracker.reset();
      return;
    }
    if (target?.closest("[data-composer]")) {
      tracker.reset();
      return;
    }
    if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) {
      tracker.reset();
      return;
    }
    if (event.key === "Escape") {
      tracker.reset();
      if (view !== "mail" || windowed) return;
      if (checkedRows.length) setChecked(NOTHING_CHECKED);
      else closeMessage();
      event.preventDefault();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key === "a") {
      tracker.reset();
      if (view !== "mail" || windowed) return;
      // Przy otwartej wiadomości Ctrl+A zaznacza jej tekst, chyba że osoba jest na liście
      if (!allowRead || !visibleRows.length || (openUid && messageAt(target) === null)) return;
      setChecked(visibleRows.flatMap((row) => row.messages.map(({ uid }) => uid)));
      event.preventDefault();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "p") {
      tracker.reset();
      if (view !== "mail" || platform !== "web" || !opened) return;
      event.preventDefault();
      void printMessage(opened, { remoteImages: images.visible });
      return;
    }
    if (event.repeat && tracker.hasPending()) return;
    const result = tracker.match(event, hotkeyCandidates);
    if (result.status === "pending") {
      event.preventDefault();
      return;
    }
    if (result.status === "matched") {
      const { id } = result.item;
      if (event.repeat && id !== "next" && id !== "previous") return;
      if (runShortcut(id)) event.preventDefault();
    }
  });
  useEffect(() => {
    const tracker = createSequenceTracker();
    const onKeyDown = (event: KeyboardEvent) => onKey(event, tracker);
    const onBlur = () => tracker.reset();
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", onBlur);
    return () => {
      tracker.reset();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  const refreshView = () =>
    void (view === "files"
      ? refreshFiles(queryClient)
      : view === "newsletters"
        ? refreshNewsletters(queryClient)
        : refreshLists());
  const helpCategories = useMemo(() => shortcutsFor(platform, shortcuts.keys), [platform, shortcuts.keys]);
  const compose = allowSend ? () => startNew() : undefined;
  const titleBar =
    platform === "desktop" ? (
      <TitleBar insetStart={84} className="justify-center">
        <span className="uppercase">AvenMail</span>
        {account ? (
          <>
            <span aria-hidden>·</span>
            <span className="text-accent">{all ? ALL_MAILBOXES_LABEL : account.email}</span>
          </>
        ) : null}
      </TitleBar>
    ) : undefined;

  let content: ReactNode;
  /** Klucz widoku nad listą plików albo nadawców; inne skrzynki to inna lista. */
  const collectionKey = `${view}:${mailboxIds.join()}`;
  const collectionScroll = {
    savedScroll: scrolls[collectionKey] ?? 0,
    onLeave: (top: number) => setScrolls((current) => ({ ...current, [collectionKey]: top })),
  };
  const openedNumbers = openedRow?.messages.map(({ uid }) => uid) ?? [];
  const commandThreads: readonly Thread[] =
    view !== "mail" ? [] : checkedRows.length ? checkedRows : openedRow ? [openedRow] : [];
  if (view === "settings") {
    content = (
      <SettingsView
        hash={hash}
        own={{
          mail: <MailPreferences canRead={allowRead} />,
          templates:
            allowSend || allowManageTemplates ? <TemplateSettings canManage={allowManageTemplates} /> : undefined,
          shortcuts: <ShortcutSettings onShowShortcuts={() => setHelpOpen(true)} />,
          mailboxes: (
            <MailboxSettings
              person={me}
              userName={userName}
              canManage={allowManageMailboxes}
              canSend={allowSend}
              onAdd={() => setAccountDialog(true)}
              onRemoved={(id) => {
                if (id !== activeId) return;
                setAccountId(null);
                setSelection(INBOX);
                setFilter("all");
                clearSearch();
              }}
            />
          ),
        }}
      />
    );
  } else if (accounts.isPending) {
    content = (
      <>
        {windowed ? null : <Card surface="middle" className="w-96" />}
        <Card surface="reading" className="flex-1" />
      </>
    );
  } else if (accounts.error) {
    content = (
      <Card surface="reading" className="flex flex-1 items-center justify-center">
        <EmptyState
          icon={<ShieldAlert />}
          title="Nie udało się pobrać skrzynek"
          description={errorMessage(accounts.error)}
          action={
            <Button variant="primary" icon={<RefreshCw />} onClick={() => void accounts.refetch()}>
              Spróbuj ponownie
            </Button>
          }
        />
      </Card>
    );
  } else if (windowed && (!account || !allowRead)) {
    content = (
      <MessageWindowEnd
        title="Nie można otworzyć wiadomości"
        description="Ta skrzynka nie jest podłączona do Twojego konta albo nie masz do niej dostępu."
      />
    );
  } else if (!account) {
    content = (
      <Card surface="reading" className="flex flex-1 items-center justify-center">
        <EmptyState
          icon={<Inbox />}
          title={`Witaj, ${userName}`}
          description={
            allowManageMailboxes
              ? "Dodaj pierwszą skrzynkę: wystarczy adres i hasło. Serwery podpowiemy dla znanych dostawców."
              : "Nie masz jeszcze podłączonej skrzynki pocztowej. Poproś administratora firmy o uprawnienie zarządzania skrzynkami."
          }
          action={
            allowManageMailboxes ? (
              <Button variant="primary" size="lg" icon={<Plus />} onClick={() => setAccountDialog(true)}>
                Dodaj skrzynkę
              </Button>
            ) : null
          }
        />
      </Card>
    );
  } else if (view === "files" && allowRead) {
    content = (
      <FilesView
        key={collectionKey}
        accounts={shownAccounts}
        folders={all ? NO_FOLDERS : (folders.data ?? NO_FOLDERS)}
        choice={{ ...filesChoice, folder: !all && filesChoice.folderOf === activeId ? filesChoice.folder : null }}
        onChoose={(change) =>
          setFilesChoice((current) => ({
            ...current,
            ...change,
            ...("folder" in change && { folderOf: activeId ?? "" }),
          }))
        }
        {...collectionScroll}
        onOpenMessage={openFileMessage}
        onSend={allowSend ? sendFile : undefined}
      />
    );
  } else if (view === "newsletters" && allowRead) {
    const { folderOf, ...choice } = newslettersChoice;
    content = (
      <NewslettersView
        key={collectionKey}
        accounts={shownAccounts}
        foldersIn={foldersIn}
        choice={{ ...choice, folder: !all && folderOf === activeId ? choice.folder : INBOX_PATH }}
        onChoose={(change) =>
          setNewslettersChoice((current) => ({
            ...current,
            ...change,
            ...("folder" in change && { folderOf: activeId ?? "" }),
          }))
        }
        onUnsubscribed={(key) =>
          setNewslettersChoice((current) => ({
            ...current,
            unsubscribed: new Set([...current.unsubscribed, key]),
          }))
        }
        {...collectionScroll}
        onOpenMessages={openSender}
        canSend={allowSend}
      />
    );
  } else {
    content = (
      <ContactCardProvider
        accountId={account.id}
        ownAddress={account.email}
        folders={folders.data ?? NO_FOLDERS}
        onCompose={allowSend ? (to) => startNew({ to: formatAddresses([to]) }) : undefined}
        onOpenMessage={(folder, uid) =>
          windowed ? openWindow({ accountId: account.id, folder, uid }) : openFolder(folder, uid)
        }
        onSearch={
          windowed
            ? undefined
            : (address) => {
                const query = contactFromQuery(address);
                if (!query) return;
                openFolder(contactSearchFolder(folders.data ?? NO_FOLDERS, selection.folder));
                setSearchInput(query);
                setActiveSearch(query);
              }
        }
      >
        <div
          className={cn(
            "flex min-h-0 min-w-0 flex-1 gap-card",
            preferences.readingPane === "bottom" ? "min-[901px]:flex-col" : "flex-row",
          )}
        >
          {windowed ? null : (
            <MessageList
              folder={selection.folder}
              folderName={folderName}
              folderRole={folderRole}
              foldersOf={foldersOf}
              mailboxOf={all ? mailboxOf : undefined}
              failed={merged?.failed.map(({ accountId: id, error }) => ({ email: emailOf(id) ?? "", error })) ?? []}
              searchPlaceholder={all ? ALL_MAILBOXES_SEARCH : searchPlaceholder(folderName)}
              allowRead={allowRead}
              readingPane={preferences.readingPane}
              filter={filter}
              grouping={preferences.listGrouping}
              starredFirst={preferences.starredFirst}
              groups={groups}
              collapsed={collapsed}
              activeSearch={activeSearch}
              searchInput={searchInput}
              searchRef={searchRef}
              hidden={openUid !== null}
              selectedUid={selectedRowUid}
              checked={checked}
              threads={rows}
              total={merged ? merged.total : ownFeed.data?.pages[0]?.total}
              isPending={activeFeed.isPending || (!activeFeed.error && starredFirstActive && starredFeed.isPending)}
              isFetching={activeFeed.isFetching || (starredFirstActive && starredFeed.isFetching)}
              error={activeFeed.error}
              hasNextPage={activeFeed.hasNextPage}
              isFetchingNextPage={activeFeed.isFetchingNextPage}
              onFilterChange={setFilter}
              onGroupingChange={(listGrouping) => changePreferences({ listGrouping })}
              onStarredFirstChange={(starredFirst) => changePreferences({ starredFirst })}
              onToggleGroup={toggleGroup}
              onSearchInputChange={setSearchInput}
              onSearchSubmit={submitSearch}
              onSearchClear={clearSearch}
              actions={menuActions}
              write={write}
              shortcuts={shortcuts.keys}
              moving={moving && checkedRows.length > 0}
              onMovingChange={setMoving}
              onSelect={(number) => {
                openMessage(number);
                setChecked(NOTHING_CHECKED);
              }}
              onCheck={check}
              onCheckAll={() => setChecked(visibleRows.flatMap((row) => row.messages.map(({ uid }) => uid)))}
              onUncheckAll={() => setChecked(NOTHING_CHECKED)}
              onRefresh={() => void refreshLists()}
              onLoadMore={() => void activeFeed.fetchNextPage()}
            />
          )}

          {windowed && openUid === null ? (
            <MessageWindowEnd
              title="Tej wiadomości już tu nie ma"
              description="Jest teraz w innym folderze albo została usunięta."
            />
          ) : (
            <Reader
              open={openUid !== null}
              readingPane={windowed ? "hidden" : preferences.readingPane}
              defaultReply={preferences.defaultReply}
              groupThreads={threading}
              threadGroup={openedThread}
              accountId={activeId ?? ""}
              folder={selection.folder}
              folders={folders.data ?? NO_FOLDERS}
              message={opened}
              loading={Boolean(openUid) && message.isPending}
              error={message.error && !messageNotFound ? errorMessage(message.error) : null}
              images={images}
              write={
                write && activeId
                  ? {
                      onReply: (uid, folder) => respond("reply", activeId, folder, uid),
                      onReplyAll: (uid, folder) => respond("replyAll", activeId, folder, uid),
                      onForward: (uid, folder) => respond("forward", activeId, folder, uid),
                    }
                  : undefined
              }
              actions={{
                onBack: windowed ? undefined : closeMessage,
                onOpenWindow: canOpenWindow ? () => openRow !== null && openRowWindow(openRow) : undefined,
                onContinueDraft: write && (() => openRow !== null && write.onContinueDraft(openRow)),
                onReply: () => openRow !== null && write?.onReply(openRow),
                onReplyAll: () => openRow !== null && write?.onReplyAll(openRow),
                onForward: () => openRow !== null && write?.onForward(openRow),
                onToggleFlag: () =>
                  opened && openRow !== null && actions.setFlags([openRow], { flagged: !opened.flagged }),
                onToggleSeen: () => opened && openRow !== null && setFlags([openRow], { seen: !opened.seen }),
                onArchive: actions.archive && (() => actions.archive?.(openedNumbers)),
                onMove: (to) => actions.move(openedNumbers, to),
                moving: moving && checkedRows.length === 0,
                onMovingChange: setMoving,
                onDelete: () => actions.remove(openedNumbers),
                onPrint: printOpened,
                onMailto: allowSend ? (href) => startNew(draftFromMailto(href)) : undefined,
              }}
              shortcuts={shortcuts.keys}
              composeSlot={setComposeSlot}
            />
          )}
        </div>
      </ContactCardProvider>
    );
  }

  return (
    <AppShell titleBar={titleBar}>
      {windowed ? null : (
        <MailSidebar
          me={me}
          view={view}
          busy={busy}
          accounts={accounts.data ?? []}
          account={account}
          unread={allUnread}
          folders={folders}
          folder={selection.folder}
          allowRead={allowRead}
          allowManageMailboxes={allowManageMailboxes}
          onOpenAccount={chooseAccount}
          onOpenAll={hasAll ? chooseAll : undefined}
          onOpenFolder={(path) => openFolder(path)}
          folderActions={folderActions}
          onDropMessages={({ folder, uids }, to) => {
            if (folder === selection.folder) actions.move(uids, to);
          }}
          onAddAccount={() => setAccountDialog(true)}
          onCompose={compose}
          onSignOut={() => {
            // Zaczęte wiadomości trafiają do wersji roboczych, a czekająca na „Cofnij” wychodzi przed końcem sesji;
            // gdy coś się nie uda, zostaje w oknie pisania
            void Promise.all([writing.saveAll(), outbox.flush()]).then((done) => {
              if (done.every(Boolean)) onSignOut();
            });
          }}
        />
      )}
      {content}
      {allowManageMailboxes ? (
        <AccountDialog
          open={accountDialog}
          onOpenChange={setAccountDialog}
          onCreated={(created) => void handleCreated(created)}
        />
      ) : null}
      {suggested ? (
        <MailboxDialog
          person={me}
          account={suggested.account}
          suggestion={suggested.signature}
          onClose={() => setSuggested(null)}
        />
      ) : null}
      {allowSend ? (
        <ComposerDock
          person={me}
          writing={writing}
          accounts={accounts.data ?? NO_ACCOUNTS}
          inlineSlot={composeSlot}
          onSend={({ source, origin }, message, archive) =>
            outbox.send({
              ...message,
              source,
              origin,
              onSent: archive && source ? () => actions.archiveAfterSend(source, message.subject) : undefined,
            })
          }
          onClose={({ id }, saved) => {
            writing.close(id);
            if (saved) toast({ title: "Zapisano w wersjach roboczych" });
          }}
          onDraftRemoved={handleDraftRemoved}
        />
      ) : null}
      {windowed ? null : (
        <>
          <MailCommands
            open={palette.open}
            onOpenChange={palette.onOpenChange}
            accounts={accounts.data ?? NO_ACCOUNTS}
            accountId={activeId}
            all={all}
            folder={selection.folder}
            folders={folders.data ?? NO_FOLDERS}
            threadFolders={foldersOf(commandThreads)}
            threads={commandThreads}
            hasChecked={checkedRows.length > 0}
            actions={menuActions}
            write={write}
            shortcuts={shortcuts.keys}
            onPrint={printOpened}
            onCompose={account && compose}
            onSearch={(query) => {
              openHash(VIEW_HASHES.mail);
              if (query) {
                setSearchInput(query);
                setActiveSearch(query);
              }
              // Zamykana paleta oddaje jeszcze fokus temu, co miało go wcześniej
              else setTimeout(focusSearch, 50);
            }}
            onRefresh={refreshView}
            onNewFolder={() => folderActions.ask({ kind: "create", parent: null })}
            onOpenFolder={(path) => openFolder(path)}
            onOpenAccount={chooseAccount}
            onOpenAll={hasAll ? chooseAll : undefined}
            onShowShortcuts={() => setHelpOpen(true)}
          />
          <FolderDialogs folders={folders.data ?? NO_FOLDERS} actions={folderActions} />
          <ShortcutsHelp
            open={helpOpen}
            onOpenChange={setHelpOpen}
            categories={helpCategories}
            description={
              <>
                Klawisze zmienisz w „Ustawieniach”, w sekcji{" "}
                <a
                  href={SHORTCUTS_SECTION.href}
                  className="font-medium text-accent-strong underline-offset-2 hover:underline"
                  onClick={(event) => {
                    event.preventDefault();
                    setHelpOpen(false);
                    openHash(SHORTCUTS_SECTION.href);
                  }}
                >
                  „Skróty”
                </a>
                .
              </>
            }
            bindShortcut
          />
        </>
      )}
      <ConfirmDialog
        open={actions.asked !== null}
        onOpenChange={(open) => {
          if (!open) actions.cancelRemoval();
        }}
        title="Usunąć na stałe?"
        description={permanentRemovalQuestion(actions.asked?.length ?? 1)}
        confirmLabel="Usuń na stałe"
        danger
        onConfirm={actions.confirmRemoval}
      />
    </AppShell>
  );
}
