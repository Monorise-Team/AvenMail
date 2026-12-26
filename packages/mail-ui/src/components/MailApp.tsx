"use client";

import { ApiError, type AvenClient } from "@aven/client";
import {
  canManageMailboxes,
  canReadMail,
  canSendMail,
  contactFromQuery,
  contactSearchFolder,
  draftFromMailto,
  draftFromMessage,
  errorMessage,
  filteredSearch,
  folderLabel,
  formatAddresses,
  groupList,
  groupThreads,
  isInside,
  mayHaveThread,
  normalizeSearch,
  pathAfterMove,
  permanentRemovalQuestion,
  resolveAccessDenialMessage,
  visibleThreads,
  type Draft,
  type ListFilter,
  type Thread,
} from "@aven/client/display";
import type { Folder, MailAccount, Me, Message, MessageRef, MessageSummary } from "@aven/contracts";
import {
  AppShell,
  Button,
  Card,
  cn,
  ConfirmDialog,
  EmptyState,
  ShortcutsHelp,
  TitleBar,
  ToastProvider,
  TooltipProvider,
  useCommandPalette,
  useToast,
} from "@monorise-team/ui";
import {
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
import { MailContext, useMailClient, type MailContextValue, type Platform } from "../lib/context.js";
import { downloadInBrowser } from "../lib/files.js";
import { useFolderActions } from "../lib/folder-actions.js";
import { useMessageActions } from "../lib/message-actions.js";
import { foldersQuery, useNewMail, useUnreadTitle, type NewMailTarget } from "../lib/new-mail.js";
import { useOutbox, type ArchiveSource, type ReturnedMessage } from "../lib/outbox.js";
import { changePreferences, readPreferences, usePreferences } from "../lib/preferences.js";
import { printMessage } from "../lib/print.js";
import { richDraft, richForward, richNew, richReply } from "../lib/rich-drafts.js";
import { shortcutsFor } from "../lib/shortcuts.js";
import { threadQuery } from "../lib/thread-query.js";
import { openHash, parseView, useHash, VIEW_HASHES } from "../lib/views.js";
import { AccountDialog } from "./AccountDialog.js";
import { useSettingsHotkeys } from "./AppSidebar.js";
import { Composer } from "./Composer.js";
import { ContactCardProvider } from "./ContactCard.js";
import { FolderDialogs } from "./FolderDialogs.js";
import { MailCommands } from "./MailCommands.js";
import { MailPreferences } from "./MailPreferences.js";
import { MailSidebar } from "./MailSidebar.js";
import { messageAt, MessageList } from "./MessageList.js";
import type { WriteActions } from "./MessageMenu.js";
import { Reader } from "./Reader.js";
import { MailboxSettings, SettingsView } from "./SettingsView.js";
import { LoadErrorView, LoadingView, NoAccessView, SignIn, SupportEndedView } from "./SignIn.js";
import { SupportView } from "./SupportView.js";

const PAGE_SIZE = 50;
const MARK_READ_DELAY_MS = 2_000;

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
          <ToastProvider>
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
  const [busy, setBusy] = useState(false);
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

  return <Mailbox me={me.data} busy={busy} onSignOut={() => void handleSignOut()} />;
}

interface Selection {
  folder: string;
  uid: number | null;
}

/** Wiadomość w oknie pisania; `ReturnedMessage`, gdy wróciła po „Cofnij” albo nieudanym wysłaniu. */
interface Writing extends Pick<ReturnedMessage, "accountId" | "draft" | "problem" | "source"> {
  id: number;
  unsaved?: boolean;
}

let writingCount = 0;
/** Każda wiadomość dostaje nowe okno pisania, także gdy otwiera się w chwili zamknięcia poprzedniej. */
function nextWritingId(): number {
  writingCount += 1;
  return writingCount;
}

const INBOX: Selection = { folder: "INBOX", uid: null };
const NO_FOLDERS: readonly Folder[] = [];
const NO_ACCOUNTS: readonly MailAccount[] = [];
const NOTHING_CHECKED: ReadonlySet<number> = new Set();
const NOTHING_COLLAPSED: ReadonlySet<string> = new Set();

function Mailbox({ me, busy, onSignOut }: { me: Me; busy: boolean; onSignOut: () => void }) {
  const { client, platform } = useMailClient();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const hash = useHash();
  const view = parseView(hash);
  const userName = me.employee.fullName || me.account.email || "Konto Monorise";
  const allowRead = canReadMail(me.capabilities);
  const allowSend = canSendMail(me.capabilities);
  const allowManageMailboxes = canManageMailboxes(me.capabilities);

  const accounts = useAccounts();
  const preferences = usePreferences();
  const [accountId, setAccountId] = useState<string | null>(() =>
    typeof window === "undefined" ? null : readAccountParam(window.location.search),
  );
  const [selection, setSelection] = useState<Selection>(INBOX);
  const [filter, setFilter] = useState<ListFilter>("all");
  const [searchInput, setSearchInput] = useState("");
  const [activeSearch, setActiveSearch] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [accountDialog, setAccountDialog] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const palette = useCommandPalette();
  /** Wiadomości do pisania; otwarta jest pierwsza, a cofnięta w trakcie pisania innej czeka za nią. */
  const [writing, setWriting] = useState<readonly Writing[]>([]);

  const clearSearch = useCallback(() => {
    setSearchInput("");
    setActiveSearch(null);
  }, []);

  const account: MailAccount | undefined = accounts.data?.find((a) => a.id === accountId) ?? accounts.data?.[0];
  const activeId = account?.id ?? null;

  const folders = useQuery({ ...foldersQuery(client, activeId), enabled: Boolean(activeId && allowRead) });
  useUnreadTitle(folders.data);

  const effectiveSearch = filteredSearch(filter, activeSearch);

  const messages = useInfiniteQuery({
    queryKey: ["messages", activeId, selection.folder],
    queryFn: ({ pageParam }) => client.mail.messages(activeId!, selection.folder, pageParam, PAGE_SIZE),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
    enabled: Boolean(activeId && allowRead && !effectiveSearch),
  });
  const search = useInfiniteQuery({
    queryKey: ["messages", activeId, selection.folder, "search", effectiveSearch],
    queryFn: ({ pageParam }) => client.mail.search(activeId!, selection.folder, effectiveSearch!, pageParam, PAGE_SIZE),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
    enabled: Boolean(activeId && allowRead && effectiveSearch),
  });
  const { refetch: refetchSearch } = search;
  const activeFeed = effectiveSearch ? search : messages;
  const currentFolder = folders.data?.find((folder) => folder.path === selection.folder);
  const folderName = currentFolder ? folderLabel(currentFolder) : selection.folder;
  const list: MessageSummary[] = useMemo(
    () => activeFeed.data?.pages.flatMap((page) => page.messages) ?? [],
    [activeFeed.data],
  );
  const threading = preferences.groupThreads && currentFolder?.role !== "drafts";
  const rows: readonly Thread[] = useMemo(
    () => (threading ? groupThreads(list) : list.map((item) => ({ latest: item, messages: [item] }))),
    [list, threading],
  );
  const groups = useMemo(
    () => groupList(rows, preferences.listGrouping, currentFolder?.role),
    [rows, preferences.listGrouping, currentFolder?.role],
  );

  const rowOfUid = (uid: number): Thread | undefined =>
    rows.find((row) => row.latest.uid === uid || row.messages.some((item) => item.uid === uid));

  const submitSearch = useCallback(() => {
    const normalized = normalizeSearch(searchInput);
    if (!normalized) return;
    if (normalized === activeSearch) void refetchSearch();
    else setActiveSearch(normalized);
  }, [activeSearch, refetchSearch, searchInput]);

  const messageQuery = (uid: number | null, folder = selection.folder) =>
    queryOptions({
      queryKey: ["message", activeId, folder, uid],
      queryFn: () => client.mail.message(activeId!, folder, uid!),
      staleTime: 5 * 60_000,
      retry: (count, error) => !(error instanceof ApiError && error.code === "NOT_FOUND") && count < 1,
    });
  const message = useQuery({
    ...messageQuery(selection.uid),
    enabled: Boolean(activeId && selection.uid && allowRead),
  });

  // Otwarta wersja robocza mogła zostać zastąpiona nowszym UID: wracamy do listy bez komunikatu błędu
  const messageNotFound = message.error instanceof ApiError && message.error.code === "NOT_FOUND";
  const openUid = messageNotFound ? null : selection.uid;
  const selectedRow = openUid !== null ? rowOfUid(openUid) : undefined;
  const selectedRowUid = selectedRow ? selectedRow.latest.uid : openUid;

  const refreshLists = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["folders", activeId] }),
      queryClient.invalidateQueries({ queryKey: ["messages", activeId] }),
      queryClient.invalidateQueries({ queryKey: ["thread", activeId] }),
    ]);
  }, [activeId, queryClient]);

  /** Lista, której dotyczy zaznaczenie i zwinięte grupy; zmiana widoku czyści oba stany. */
  const listKey = JSON.stringify([activeId, selection.folder, activeSearch, filter, preferences.listGrouping]);
  const [checkedIn, setCheckedIn] = useState({
    listKey,
    accountId: activeId,
    folder: selection.folder,
    uids: NOTHING_CHECKED,
  });
  const checked = checkedIn.listKey === listKey ? checkedIn.uids : NOTHING_CHECKED;
  const checkedRows = rows.filter((row) => row.messages.some(({ uid }) => checked.has(uid)));
  const setChecked = (uids: Iterable<number>) =>
    setCheckedIn({ listKey, accountId: activeId, folder: selection.folder, uids: new Set(uids) });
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
  const [remoteImagesKey, setRemoteImagesKey] = useState<string | null>(null);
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

  const actions = useMessageActions(
    activeId,
    selection.folder,
    folders.data ?? NO_FOLDERS,
    (uids, targetAccountId, targetFolder) => {
      if (activeIdRef.current !== targetAccountId) return;
      const taken = new Set(uids);
      setSelection((current) =>
        current.folder === targetFolder && current.uid && taken.has(current.uid) ? { ...current, uid: null } : current,
      );
      setCheckedIn((current) => {
        if (current.accountId !== targetAccountId || current.folder !== targetFolder) return current;
        return { ...current, uids: new Set([...current.uids].filter((uid) => !taken.has(uid))) };
      });
    },
  );
  const setFlags = (uids: readonly number[], flags: { seen?: boolean; flagged?: boolean }) => {
    if (flags.seen !== undefined) cancelPendingRead();
    actions.setFlags(uids, flags);
  };
  // Przekazujemy osobny obiekt do listy i palety, żeby `actions.asked` i `actions.archive` pozostały poza refem
  const menuActions = { ...actions, setFlags };

  const openMessage = (uid: number) => {
    setRemoteImagesKey(null);
    setSelection((current) => ({ ...current, uid }));
    const row = rowOfUid(uid);
    checkedFrom.current = row?.latest.uid ?? uid;
    // Razem z wiadomością, a nie po niej, żeby rozmowa nie dochodziła z opóźnieniem
    if (activeId && threading && row && mayHaveThread(row.latest, row)) {
      void queryClient.prefetchQuery(threadQuery(client, activeId, selection.folder, uid));
    }
  };
  const check = (uid: number, range = false) => {
    const target = rowOfUid(uid);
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
  const openedRemoteImages = openedKey !== null && remoteImagesKey === openedKey;
  const printOpened =
    platform === "web" && opened ? () => void printMessage(opened, { remoteImages: openedRemoteImages }) : undefined;
  const onMessageOpened = useEffectEvent(() => {
    if (!opened) return;
    const unreadUids = new Set<number>();
    if (!opened.seen) unreadUids.add(opened.uid);
    for (const item of selectedRow?.messages ?? []) {
      if (!item.seen) unreadUids.add(item.uid);
    }
    if (unreadUids.size === 0) return;
    const uids = [...unreadUids];
    if (preferences.markRead === "instant") {
      actions.setFlags(uids, { seen: true });
    } else if (preferences.markRead === "delayed") {
      pendingReadTimer.current = setTimeout(() => {
        pendingReadTimer.current = null;
        if (readPreferences().markRead === "delayed") actions.setFlags(uids, { seen: true });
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

  const openWriting = (message: Omit<Writing, "id">) => {
    const id = nextWritingId();
    setWriting((current) => [...current, { ...message, draft: richDraft(message.draft), id }]);
  };
  const startWriting = (draft: Draft) => {
    if (activeId) openWriting({ accountId: activeId, draft });
  };
  const startNew = (start?: Partial<Draft>) => {
    if (account) startWriting(richNew(account, start));
  };
  // Skrzynka mogła zostać w tym czasie odłączona
  const writingNow = writing.find(({ accountId: id }) => accounts.data?.some((item) => item.id === id));
  const writingFrom = accounts.data?.find(({ id }) => id === writingNow?.accountId);
  const isWriting = useRef(false);
  useEffect(() => {
    isWriting.current = writingNow !== undefined;
  }, [writingNow]);

  const replyArchiveSource = (uid: number, folder: string): ArchiveSource | undefined => {
    if (!activeId) return undefined;
    const role = folders.data?.find(({ path }) => path === folder)?.role;
    // Jak „Archiwizuj” w czytniku (serwer tworzy Archive przy pierwszym użyciu), dodatkowo bez Wysłanych
    if (role === "archive" || role === "all" || role === "drafts" || role === "sent") return undefined;
    const uids = folder === selection.folder ? (rowOfUid(uid)?.messages.map((item) => item.uid) ?? [uid]) : [uid];
    return uids.length ? { accountId: activeId, folder, uids } : undefined;
  };

  /** Pobiera wiadomość, jeśli nie jest otwarta, i zaczyna z niej pisać. */
  const writeFrom = async (uid: number, folder: string, start: (message: Message) => Draft, source?: ArchiveSource) => {
    const query = messageQuery(uid, folder);
    try {
      const draft = start(queryClient.getQueryData(query.queryKey) ?? (await queryClient.fetchQuery(query)));
      if (activeId) openWriting({ accountId: activeId, draft, source });
    } catch (error) {
      toast({ tone: "danger", title: "Nie udało się otworzyć wiadomości", description: errorMessage(error) });
    }
  };
  const write: WriteActions | undefined =
    allowSend && account
      ? {
          onReply: (uid, folder = selection.folder) =>
            void writeFrom(uid, folder, (source) => richReply(source, account, false), replyArchiveSource(uid, folder)),
          onReplyAll: (uid, folder = selection.folder) =>
            void writeFrom(uid, folder, (source) => richReply(source, account, true), replyArchiveSource(uid, folder)),
          onForward: (uid, folder = selection.folder) =>
            void writeFrom(uid, folder, (source) => richForward(source, folder, account)),
          onContinueDraft: (uid) =>
            void writeFrom(uid, selection.folder, (source) => draftFromMessage(source, selection.folder)),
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
    onReturned: (returned) => {
      if (isWriting.current) {
        toast({
          tone: returned.problem ? "danger" : "neutral",
          title: "Wiadomość nie została wysłana",
          description: "Otworzy się, gdy skończysz tę, którą teraz piszesz.",
        });
      }
      openWriting(returned);
    },
    onDraftRemoved: handleDraftRemoved,
  });

  const openAccount = useCallback(
    (id: string) => {
      setRemoteImagesKey(null);
      setAccountId(id);
      setSelection(INBOX);
      setFilter("all");
      clearSearch();
    },
    [clearSearch],
  );

  const openFolder = (path: string, uid: number | null = null) => {
    setRemoteImagesKey(null);
    setSelection({ folder: path, uid });
    setFilter("all");
    clearSearch();
    openHash(VIEW_HASHES.mail);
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
    folder: selection.folder,
    enabled: allowRead,
    onOpen: (target: NewMailTarget) => {
      setAccountId(target.accountId);
      openFolder(target.folder, target.uid);
    },
  });

  const closeMessage = useCallback(() => {
    setRemoteImagesKey(null);
    setSelection((current) => ({ ...current, uid: null }));
  }, []);

  useSettingsHotkeys();

  /** Wiersze (rozmowy), których dotyczy skrót: zaznaczone, otwarty albo ten, na którym stoi klawiatura. */
  const shortcutTargets = (): readonly Thread[] => {
    if (checkedRows.length) return checkedRows;
    if (opened) return [selectedRow ?? { latest: opened, messages: [opened] }];
    const focused = messageAt(document.activeElement);
    return focused !== null ? rows.filter((row) => row.latest.uid === focused) : [];
  };

  const focusSearch = () => {
    searchRef.current?.focus();
    searchRef.current?.select();
  };

  /** Wykonuje skrót i mówi, czy klawisz był skrótem. */
  const runShortcut = (key: string): boolean => {
    const targets = allowRead ? shortcutTargets() : [];
    const uids = targets.flatMap((row) => row.messages.map(({ uid }) => uid));
    const { archive } = actions;
    const junk = folders.data?.find(({ role }) => role === "junk");
    switch (key) {
      case "j":
      case "k":
        if (allowRead) step(key === "j" ? 1 : -1);
        return allowRead;
      case "c":
        if (allowSend) startNew();
        return allowSend;
      case "r":
      case "a":
      case "f":
        if (!write || !opened || opened.draft) return false;
        (key === "r"
          ? preferences.defaultReply === "all"
            ? write.onReplyAll
            : write.onReply
          : key === "a"
            ? write.onReplyAll
            : write.onForward)(opened.uid);
        return true;
      case "s": {
        const allStarred = targets.every((row) => row.messages.some(({ flagged }) => flagged));
        actions.setFlags(allStarred ? uids : targets.map(({ latest }) => latest.uid), { flagged: !allStarred });
        return uids.length > 0;
      }
      case "u":
        setFlags(uids, { seen: targets.every((row) => row.messages.every(({ seen }) => !seen)) });
        return uids.length > 0;
      case "x": {
        const uid = messageAt(document.activeElement) ?? selectedRowUid;
        if (allowRead && uid) check(uid);
        return Boolean(allowRead && uid);
      }
      case "e":
        archive?.(uids);
        return Boolean(archive && uids.length);
      case "v":
        if (allowRead && (checkedRows.length || opened)) setMoving(true);
        else return false;
        return true;
      case "!":
        if (junk) actions.move(uids, junk.path);
        return Boolean(junk && uids.length);
      case "#":
      case "Delete":
        actions.remove(uids);
        return uids.length > 0;
      case "/":
        if (!allowRead || !activeId) return false;
        focusSearch();
        return true;
      case "Escape":
        if (checkedRows.length) setChecked(NOTHING_CHECKED);
        else closeMessage();
        return true;
      default:
        return false;
    }
  };

  const windowOpen =
    writingNow || accountDialog || actions.asked || folderActions.asking || moving || palette.open || helpOpen;
  // Skróty klawiszowe jak w desktopowym Aven; w „Ustawieniach” nie zmieniają niewidocznej poczty
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null;
    // Escape, który właśnie zamknął okno, np. podgląd pliku, nie zamyka też wiadomości pod nim
    if (event.defaultPrevented || windowOpen || view !== "mail") return;
    if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
    if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key === "a") {
      // Przy otwartej wiadomości Ctrl+A zaznacza jej tekst, chyba że osoba jest na liście
      if (!allowRead || !visibleRows.length || (openUid && messageAt(target) === null)) return;
      setChecked(visibleRows.flatMap((row) => row.messages.map(({ uid }) => uid)));
      event.preventDefault();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "p") {
      if (platform !== "web" || !opened || document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      event.preventDefault();
      void printMessage(opened, { remoteImages: openedRemoteImages });
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (runShortcut(event.key)) event.preventDefault();
  });
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const shortcuts = useMemo(() => shortcutsFor(platform), [platform]);
  const compose = allowSend ? () => startNew() : undefined;
  const titleBar =
    platform === "desktop" ? (
      <TitleBar insetStart={84} className="justify-center">
        <span className="uppercase">AvenMail</span>
        {account ? (
          <>
            <span aria-hidden>·</span>
            <span className="text-accent">{account.email}</span>
          </>
        ) : null}
      </TitleBar>
    ) : undefined;

  let content: ReactNode;
  const openedThreadUids = selectedRow ? selectedRow.messages.map(({ uid }) => uid) : opened ? [opened.uid] : [];
  const commandThreads: readonly Thread[] =
    view !== "mail"
      ? []
      : checkedRows.length
        ? checkedRows
        : opened
          ? [selectedRow ?? { latest: opened, messages: [opened] }]
          : [];
  if (view === "settings") {
    content = (
      <SettingsView
        hash={hash}
        own={{
          mail: <MailPreferences onShowShortcuts={() => setHelpOpen(true)} />,
          mailboxes: (
            <MailboxSettings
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
        <Card surface="middle" className="w-96" />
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
  } else {
    content = (
      <ContactCardProvider
        accountId={account.id}
        ownAddress={account.email}
        folders={folders.data ?? NO_FOLDERS}
        onCompose={allowSend ? (to) => startNew({ to: formatAddresses([to]) }) : undefined}
        onOpenMessage={(folder, uid) => openFolder(folder, uid)}
        onSearch={(address) => {
          const query = contactFromQuery(address);
          if (!query) return;
          const targetFolder = contactSearchFolder(folders.data ?? NO_FOLDERS, selection.folder);
          openHash(VIEW_HASHES.mail);
          if (targetFolder !== selection.folder || preferences.readingPane === "hidden") {
            setRemoteImagesKey(null);
            setSelection({ folder: targetFolder, uid: null });
          }
          setFilter("all");
          setSearchInput(query);
          setActiveSearch(query);
        }}
      >
        <div
          className={cn(
            "flex min-h-0 min-w-0 flex-1 gap-card",
            preferences.readingPane === "bottom" ? "min-[901px]:flex-col" : "flex-row",
          )}
        >
          <MessageList
            folder={selection.folder}
            folderName={folderName}
            folders={folders.data ?? NO_FOLDERS}
            allowRead={allowRead}
            readingPane={preferences.readingPane}
            filter={filter}
            grouping={preferences.listGrouping}
            groups={groups}
            collapsed={collapsed}
            activeSearch={activeSearch}
            searchInput={searchInput}
            searchRef={searchRef}
            hidden={openUid !== null}
            selectedUid={selectedRowUid}
            checked={checked}
            threads={rows}
            total={activeFeed.data?.pages[0]?.total}
            isPending={activeFeed.isPending}
            isFetching={activeFeed.isFetching}
            error={activeFeed.error}
            hasNextPage={activeFeed.hasNextPage}
            isFetchingNextPage={activeFeed.isFetchingNextPage}
            onFilterChange={setFilter}
            onGroupingChange={(listGrouping) => changePreferences({ listGrouping })}
            onToggleGroup={toggleGroup}
            onSearchInputChange={setSearchInput}
            onSearchSubmit={submitSearch}
            onSearchClear={clearSearch}
            actions={menuActions}
            write={write}
            moving={moving && checkedRows.length > 0}
            onMovingChange={setMoving}
            onSelect={(uid) => {
              openMessage(uid);
              setChecked(NOTHING_CHECKED);
            }}
            onCheck={check}
            onCheckAll={() => setChecked(visibleRows.flatMap((row) => row.messages.map(({ uid }) => uid)))}
            onUncheckAll={() => setChecked(NOTHING_CHECKED)}
            onRefresh={() => void refreshLists()}
            onLoadMore={() => void activeFeed.fetchNextPage()}
          />

          <Reader
            open={openUid !== null}
            readingPane={preferences.readingPane}
            defaultReply={preferences.defaultReply}
            groupThreads={threading}
            threadGroup={selectedRow}
            accountId={activeId ?? ""}
            folder={selection.folder}
            folders={folders.data ?? NO_FOLDERS}
            message={opened}
            loading={Boolean(openUid) && message.isPending}
            error={message.error && !messageNotFound ? errorMessage(message.error) : null}
            remoteImages={openedRemoteImages}
            onShowRemoteImages={() => setRemoteImagesKey(openedKey)}
            write={
              write
                ? {
                    onReply: (uid, folder) => write.onReply(uid, folder),
                    onReplyAll: (uid, folder) => write.onReplyAll(uid, folder),
                    onForward: (uid, folder) => write.onForward(uid, folder),
                  }
                : undefined
            }
            actions={{
              onBack: closeMessage,
              onContinueDraft: write && (() => opened && write.onContinueDraft(opened.uid)),
              onReply: () => opened && write?.onReply(opened.uid),
              onReplyAll: () => opened && write?.onReplyAll(opened.uid),
              onForward: () => opened && write?.onForward(opened.uid),
              onToggleFlag: () => opened && actions.setFlags([opened.uid], { flagged: !opened.flagged }),
              onToggleSeen: () => opened && setFlags([opened.uid], { seen: !opened.seen }),
              onArchive: actions.archive && (() => opened && actions.archive?.(openedThreadUids)),
              onMove: (to) => opened && actions.move(openedThreadUids, to),
              moving: moving && checkedRows.length === 0,
              onMovingChange: setMoving,
              onDelete: () => opened && actions.remove(openedThreadUids),
              onPrint: printOpened,
              onMailto: allowSend ? (href) => startNew(draftFromMailto(href)) : undefined,
            }}
          />
        </div>
      </ContactCardProvider>
    );
  }

  return (
    <AppShell titleBar={titleBar}>
      <MailSidebar
        me={me}
        view={view}
        busy={busy}
        accounts={accounts.data ?? []}
        account={account}
        folders={folders}
        folder={selection.folder}
        allowRead={allowRead}
        allowManageMailboxes={allowManageMailboxes}
        onOpenAccount={(id) => {
          openAccount(id);
          openHash(VIEW_HASHES.mail);
        }}
        onOpenFolder={(path) => openFolder(path)}
        folderActions={folderActions}
        onDropMessages={({ folder, uids }, to) => {
          if (folder === selection.folder) actions.move(uids, to);
        }}
        onAddAccount={() => setAccountDialog(true)}
        onCompose={compose}
        onSignOut={() => {
          // Wiadomość czekająca na „Cofnij” wychodzi przed końcem sesji; niewysłana zostaje w oknie pisania
          void outbox.flush().then((sent) => {
            if (sent) onSignOut();
          });
        }}
      />
      {content}
      {allowManageMailboxes ? (
        <AccountDialog open={accountDialog} onOpenChange={setAccountDialog} onCreated={openAccount} />
      ) : null}
      {writingNow && writingFrom && allowSend ? (
        <Composer
          key={writingNow.id}
          accountId={writingFrom.id}
          from={writingFrom.displayName ? `${writingFrom.displayName} <${writingFrom.email}>` : writingFrom.email}
          draft={writingNow.draft}
          unsaved={writingNow.unsaved}
          problem={writingNow.problem}
          canArchive={Boolean(writingNow.source)}
          onSend={(msg, archive) =>
            outbox.send({
              ...msg,
              source: writingNow.source,
              onSent:
                archive && writingNow.source
                  ? () => actions.archiveAfterSend(writingNow.source!, msg.subject)
                  : undefined,
            })
          }
          onClose={() => setWriting((current) => current.filter(({ id }) => id !== writingNow.id))}
          onDraftRemoved={(ref) => handleDraftRemoved(writingFrom.id, ref)}
        />
      ) : null}
      <MailCommands
        open={palette.open}
        onOpenChange={palette.onOpenChange}
        accounts={accounts.data ?? NO_ACCOUNTS}
        accountId={activeId}
        folder={selection.folder}
        folders={folders.data ?? NO_FOLDERS}
        threads={commandThreads}
        hasChecked={checkedRows.length > 0}
        actions={menuActions}
        write={write}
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
        onRefresh={() => void refreshLists()}
        onNewFolder={() => folderActions.ask({ kind: "create", parent: null })}
        onOpenFolder={(path) => openFolder(path)}
        onOpenAccount={(id) => {
          openAccount(id);
          openHash(VIEW_HASHES.mail);
        }}
        onShowShortcuts={() => setHelpOpen(true)}
      />
      <FolderDialogs folders={folders.data ?? NO_FOLDERS} actions={folderActions} />
      <ShortcutsHelp open={helpOpen} onOpenChange={setHelpOpen} categories={shortcuts} bindShortcut />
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
