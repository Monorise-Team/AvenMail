import {
  ApiError,
  type Folder,
  type MailAccount,
  type Message,
  type MessagePage,
  type ThreadMessage,
} from "@aven/client";
import {
  canReadMail,
  canShowStarredFirst,
  changeFolder,
  changeMailboxes,
  changePages,
  isPicture,
  isStored,
  limitConcurrency,
  loadMailboxesPage,
  mergeFiles,
  mergeMailboxes,
  nextMailboxesPage,
  periodStart,
  sortTemplates,
  STARRED_SEARCH,
  withInvitationAnswer,
  withoutMessages,
  withStarred,
  type AutomaticStep,
  type FilePeriod,
  type FolderChange,
  type LibraryFile,
  type MailboxesPage,
  type MailboxesPageParam,
  type MailFile,
  type Thread,
} from "@aven/client/display";
import {
  MAX_BATCH,
  type BatchAction,
  type FilesPage,
  type FolderRole,
  type InvitationAnswer,
  type NewsletterList,
} from "@aven/contracts";
import {
  infiniteQueryOptions,
  queryOptions,
  useInfiniteQuery,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
  type QueryState,
  type UseQueryResult,
} from "@tanstack/react-query";
import { useCallback, useEffect, useMemo } from "react";
import { client, describeError } from "./api";
import { useAppState } from "./app-state";
import { thumbnailUri } from "./files";
import type { MessageRef } from "./navigation";
import { findThreadGroup, threadsForFolder, uniqueMessages, type ThreadPosition } from "./threads";

/*
 * Poczta w pamięci aplikacji (ADR-0124): nic z tych danych nie trafia do pamięci telefonu, a wylogowanie je usuwa.
 * Klucze i czasy są takie jak w przeglądarce.
 */
const PAGE_SIZE = 50;
const MESSAGE_STALE_TIME = 5 * 60_000;
const THREAD_STALE_TIME = 60_000;
const TEMPLATES_STALE_TIME = 5 * 60_000;
/** W kluczu zapytania stoi tam, gdzie zwykle identyfikator skrzynki. */
export const ALL_MAILBOXES = "all";
/** Każda skrzynka ma folder o tej nazwie (RFC 9051). */
export const INBOX_PATH = "INBOX";
const FILES = "files";
const NEWSLETTERS = "newsletters";

const NO_ACCOUNTS: readonly MailAccount[] = [];
const NO_IDS: readonly string[] = [];
const NO_FILES: readonly LibraryFile[] = [];
const NO_FAILED: readonly { accountId: string; error: string }[] = [];
const NO_NEWSLETTERS: ReadonlyMap<string, NewsletterList | undefined> = new Map();

type Pages = InfiniteData<MessagePage, number>;
type MailboxesPages = InfiniteData<MailboxesPage, MailboxesPageParam>;
type MailboxesFilesPages = InfiniteData<MailboxesPage<FilesPage>, MailboxesPageParam>;

const foldersKey = (accountId: string | undefined) => ["folders", accountId] as const;
const messagesKey = (accountId: string | undefined, folder?: string) =>
  folder === undefined ? (["messages", accountId] as const) : (["messages", accountId, folder] as const);
const searchKey = (accountId: string, folder: string, query: string) =>
  ["messages", accountId, folder, "search", query] as const;
const allMessagesKey = (accountIds: readonly string[], query: string | null) =>
  ["messages", ALL_MAILBOXES, INBOX_PATH, accountIds, ...(query !== null ? ["search", query] : [])] as const;
const filesKey = (accountIds: readonly string[], folder: string | null, period: FilePeriod) =>
  [FILES, accountIds, folder, period] as const;
const newslettersKey = (accountId: string, folder: string) => [NEWSLETTERS, accountId, folder] as const;
const contactsKey = (accountId: string) => ["contacts", accountId] as const;
const messageKey = ({ accountId, folder, uid }: MessageRef) => ["message", accountId, folder, uid] as const;
const threadPrefix = (accountId: string) => ["thread", accountId] as const;
const threadKey = ({ accountId, folder, uid }: MessageRef) => ["thread", accountId, folder, uid] as const;
const messageDetailsKey = ({ accountId, folder, uid }: MessageRef) =>
  ["message-details", accountId, folder, uid] as const;

export const useAccounts = () => useQuery({ queryKey: ["accounts"], queryFn: () => client.accounts.list() });

/** Szablony osoby i firmy; pyta o nie tylko ekran, na którym da się pisać. */
export const useTemplates = () =>
  useQuery({
    queryKey: ["templates"],
    queryFn: () => client.templates.list(),
    staleTime: TEMPLATES_STALE_TIME,
    select: sortTemplates,
  });

/** Wzór podpisu całej firmy albo `null`, gdy go nie ma. */
export const companySignatureQuery = queryOptions({
  queryKey: ["company-signature"],
  queryFn: async () => (await client.companySignature.get()).content,
  staleTime: TEMPLATES_STALE_TIME,
});

const ACCOUNT_QUERY_KEYS = [
  "folders",
  "messages",
  "message",
  "thread",
  "contacts",
  "message-details",
  "attachment",
  "thumbnail",
  "contact-search",
  "newsletters",
] as const;

/** Usuwa z pamięci wszystkie dane jednej skrzynki po jej odłączeniu. */
export function removeAccountQueries(queryClient: QueryClient, accountId: string): void {
  for (const key of ACCOUNT_QUERY_KEYS) {
    queryClient.removeQueries({ queryKey: [key, accountId] });
  }
  queryClient.removeQueries({ queryKey: ["messages", ALL_MAILBOXES] });
  queryClient.removeQueries({ queryKey: [FILES] });
}

/** Po odrzuconym haśle nie pytamy dalej sami, żeby dostawca nie zablokował skrzynki. */
function assertNotRefused(queryClient: QueryClient, accountId: string): void {
  const refused = queryClient.getQueryState(foldersKey(accountId))?.error;
  if (refused instanceof ApiError && refused.code === "MAIL_AUTH_FAILED") throw refused;
}

/** Wybrana skrzynka albo pierwsza z listy. */
export function useAccount(): MailAccount | undefined {
  const { accountId } = useAppState();
  const { data } = useAccounts();
  return data?.find((account) => account.id === accountId) ?? data?.[0];
}

/** Co pokazuje lista wiadomości: wspólną listę wszystkich skrzynek albo jedną otwartą skrzynkę i folder. */
export function useOpenMailboxes(): { all: boolean; accounts: readonly MailAccount[]; folder: string } {
  const { accountId, folder: stateFolder, capabilities, preferences } = useAppState();
  const { data: list } = useAccounts();
  const current = list?.find((account) => account.id === accountId) ?? list?.[0];
  const all = preferences.allMailboxes && canReadMail(capabilities) && (list?.length ?? 0) > 1;
  const accounts = useMemo(() => (all && list ? list : current ? [current] : NO_ACCOUNTS), [all, list, current]);
  return { all, accounts, folder: all ? INBOX_PATH : stateFolder };
}

export const inboxUnread = (folders: readonly Folder[] | undefined): number =>
  folders?.find(({ role }) => role === "inbox")?.unread ?? 0;

export function useFolders(accountId: string | undefined) {
  const { capabilities } = useAppState();
  return useQuery({
    queryKey: foldersKey(accountId),
    queryFn: () => client.mail.folders(accountId!),
    enabled: accountId !== undefined && canReadMail(capabilities),
  });
}

/** Foldery kilku skrzynek naraz, np. dla liczników i działań we „Wszystkich skrzynkach”. */
export function useFoldersOf(accountIds: readonly string[]): ReadonlyMap<string, readonly Folder[]> {
  const { capabilities } = useAppState();
  const enabled = canReadMail(capabilities);
  return useQueries({
    queries: accountIds.map((id) => ({
      queryKey: foldersKey(id),
      queryFn: () => client.mail.folders(id),
      enabled,
    })),
    combine: useCallback(
      (results: UseQueryResult<Folder[]>[]) =>
        new Map(results.flatMap(({ data }, index) => (data ? [[accountIds[index]!, data] as const] : []))),
      [accountIds],
    ),
  });
}

export function useFolder(accountId: string | undefined, path: string): Folder | undefined {
  return useFolders(accountId).data?.find((folder) => folder.path === path);
}

const searchQueryOptions = (accountId: string, folder: string, query: string | null) =>
  infiniteQueryOptions({
    queryKey: searchKey(accountId, folder, query ?? ""),
    queryFn: ({ pageParam }) => client.mail.search(accountId, folder, query!, pageParam, PAGE_SIZE),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
  });

const allMessagesQueryOptions = (queryClient: QueryClient, accountIds: readonly string[], search: string | null) =>
  infiniteQueryOptions({
    queryKey: allMessagesKey(accountIds, search),
    queryFn: ({ pageParam }) =>
      loadMailboxesPage(
        pageParam,
        (accountId, page) => {
          assertNotRefused(queryClient, accountId);
          return search !== null
            ? client.mail.search(accountId, INBOX_PATH, search, page, PAGE_SIZE)
            : client.mail.messages(accountId, INBOX_PATH, page, PAGE_SIZE);
        },
        describeError,
      ),
    initialPageParam: { page: 1, accountIds } as MailboxesPageParam,
    getNextPageParam: nextMailboxesPage,
  });

/** Pierwsza strona wiadomości z gwiazdką, z tymi samymi kluczami co filtr „Z gwiazdką”. */
function useStarredThreads(
  accountIds: readonly string[],
  folder: string,
  all: boolean,
  role: FolderRole | null,
  enabled: boolean,
) {
  const queryClient = useQueryClient();
  const { preferences } = useAppState();
  const active = enabled && preferences.starredFirst && canShowStarredFirst(role);
  const singleId = all ? "" : (accountIds[0] ?? "");
  const own = useInfiniteQuery({
    ...searchQueryOptions(singleId, folder, STARRED_SEARCH),
    enabled: active && !all && singleId !== "",
  });
  const shared = useInfiniteQuery({
    ...allMessagesQueryOptions(queryClient, all ? accountIds : NO_IDS, STARRED_SEARCH),
    enabled: active && all && accountIds.length > 0,
  });
  const threads = useMemo((): Thread[] | null => {
    if (!active) return null;
    if (all) {
      return shared.data ? mergeMailboxes(shared.data.pages, accountIds, preferences.groupThreads).threads : null;
    }
    return own.data ? threadsForFolder(uniqueMessages(own.data.pages), preferences.groupThreads, role) : null;
  }, [accountIds, active, all, own.data, preferences.groupThreads, role, shared.data]);
  return {
    threads,
    isPending: active && (all ? shared.isPending : own.isPending),
  };
}

export function useMessages(accountId: string, folder: string) {
  const queryClient = useQueryClient();
  const { preferences } = useAppState();
  const role = useFolder(accountId, folder)?.role ?? null;
  const singleAccountIds = useMemo(() => [accountId], [accountId]);
  const query = useInfiniteQuery({
    queryKey: messagesKey(accountId, folder),
    queryFn: ({ pageParam }) => client.mail.messages(accountId, folder, pageParam, PAGE_SIZE),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
  });
  const starred = useStarredThreads(singleAccountIds, folder, false, role, true);
  const threading = preferences.groupThreads && role !== "drafts";
  const messages = useMemo(() => (query.data ? uniqueMessages(query.data.pages) : null), [query.data]);
  const baseThreads = useMemo(
    () => (messages === null ? null : threadsForFolder(messages, preferences.groupThreads, role)),
    [messages, preferences.groupThreads, role],
  );
  const threads = useMemo(
    () => (baseThreads === null || starred.isPending ? null : withStarred(baseThreads, starred.threads, threading)),
    [baseThreads, starred.isPending, starred.threads, threading],
  );
  /** Pobiera od nowa najnowszą stronę; starsze doczytają się przy przewijaniu. */
  const refresh = useCallback(async () => {
    queryClient.setQueryData<Pages>(messagesKey(accountId, folder), (data) =>
      data ? { pages: data.pages.slice(0, 1), pageParams: data.pageParams.slice(0, 1) } : data,
    );
    queryClient.setQueryData<Pages>(searchKey(accountId, folder, STARRED_SEARCH), (data) =>
      data ? { pages: data.pages.slice(0, 1), pageParams: data.pageParams.slice(0, 1) } : data,
    );
    await refreshLists(queryClient, accountId);
  }, [queryClient, accountId, folder]);
  return { ...query, messages, threads, refresh };
}

export function useSearch(accountId: string, folder: string, query: string | null) {
  const queryClient = useQueryClient();
  const { preferences } = useAppState();
  const role = useFolder(accountId || undefined, folder)?.role ?? null;
  const result = useInfiniteQuery({
    ...searchQueryOptions(accountId, folder, query),
    enabled: query !== null && accountId !== "",
  });
  const messages = useMemo(() => (result.data ? uniqueMessages(result.data.pages) : null), [result.data]);
  const threads = useMemo(
    () => (messages === null ? null : threadsForFolder(messages, preferences.groupThreads, role)),
    [messages, preferences.groupThreads, role],
  );
  const total = result.data?.pages[0]?.total ?? 0;
  const refresh = useCallback(async () => {
    if (query === null || accountId === "") return;
    queryClient.setQueryData<Pages>(searchKey(accountId, folder, query), (data) =>
      data ? { pages: data.pages.slice(0, 1), pageParams: data.pageParams.slice(0, 1) } : data,
    );
    await refreshLists(queryClient, accountId);
  }, [queryClient, accountId, folder, query]);
  return { ...result, messages, threads, total, refresh };
}

/** Odebrane wszystkich skrzynek naraz (także z wyszukiwaniem). Błąd jednej nie zasłania pozostałych. */
export function useAllMessages(accountIds: readonly string[], search: string | null, enabled = true) {
  const queryClient = useQueryClient();
  const { preferences } = useAppState();
  const query = useInfiniteQuery({
    ...allMessagesQueryOptions(queryClient, accountIds, search),
    enabled: enabled && accountIds.length > 0,
  });
  const starred = useStarredThreads(accountIds, INBOX_PATH, true, "inbox", enabled && search === null);
  const merged = useMemo(
    () => (query.data ? mergeMailboxes(query.data.pages, accountIds, preferences.groupThreads) : null),
    [query.data, accountIds, preferences.groupThreads],
  );
  const threads = useMemo(
    () =>
      merged === null || starred.isPending
        ? null
        : withStarred(merged.threads, starred.threads, preferences.groupThreads),
    [merged, preferences.groupThreads, starred.isPending, starred.threads],
  );
  const refresh = useCallback(async () => {
    queryClient.setQueryData<MailboxesPages>(allMessagesKey(accountIds, search), (data) =>
      data ? { pages: data.pages.slice(0, 1), pageParams: data.pageParams.slice(0, 1) } : data,
    );
    if (search === null) {
      queryClient.setQueryData<MailboxesPages>(allMessagesKey(accountIds, STARRED_SEARCH), (data) =>
        data ? { pages: data.pages.slice(0, 1), pageParams: data.pageParams.slice(0, 1) } : data,
      );
    }
    // Najpierw foldery: po nich widać, czy skrzynka z odrzuconym hasłem już działa
    await Promise.all(accountIds.map((id) => queryClient.invalidateQueries({ queryKey: foldersKey(id) })));
    await queryClient.invalidateQueries({ queryKey: ["messages", ALL_MAILBOXES] });
  }, [queryClient, accountIds, search]);
  return {
    ...query,
    threads,
    total: merged?.total ?? 0,
    failed: merged?.failed ?? NO_FAILED,
    refresh,
  };
}

/** Spis plików z wybranych skrzynek. Bez folderu serwer przegląda Odebrane, Wysłane i Archiwum. */
export function useFiles(accountIds: readonly string[], folder: string | null, period: FilePeriod) {
  const queryClient = useQueryClient();
  const query = useInfiniteQuery({
    queryKey: filesKey(accountIds, folder, period),
    queryFn: ({ pageParam }): Promise<MailboxesPage<FilesPage>> => {
      const since = periodStart(period);
      return loadMailboxesPage(
        pageParam,
        (accountId, page) => {
          assertNotRefused(queryClient, accountId);
          return client.mail.files(accountId, { page, ...(folder && { folder }), ...(since && { since }) });
        },
        describeError,
      );
    },
    initialPageParam: { page: 1, accountIds } as MailboxesPageParam,
    getNextPageParam: nextMailboxesPage,
    staleTime: 60_000,
    // Każda strona to przeszukanie całych folderów, więc nie powtarzamy go przy każdym powrocie do aplikacji
    refetchOnWindowFocus: false,
    enabled: accountIds.length > 0,
  });
  const merged = useMemo(
    () => (query.data ? mergeFiles(query.data.pages, accountIds) : null),
    [query.data, accountIds],
  );
  /** Pobiera spis od początku: najpierw foldery, potem skraca zapis do pierwszej strony, żeby nie odpytać wszystkich. */
  const refresh = useCallback(async () => {
    await Promise.all(accountIds.map((id) => queryClient.invalidateQueries({ queryKey: foldersKey(id) })));
    queryClient.setQueriesData<MailboxesFilesPages>(
      { queryKey: [FILES] },
      (data) => data && { pages: data.pages.slice(0, 1), pageParams: data.pageParams.slice(0, 1) },
    );
    await queryClient.invalidateQueries({ queryKey: [FILES] });
  }, [queryClient, accountIds]);
  return {
    ...query,
    files: merged?.files ?? NO_FILES,
    failed: merged?.failed ?? NO_FAILED,
    refresh,
  };
}

/**
 * Nadawcy newsletterów z ostatniego roku ze wskazanych skrzynek. Pod otwartą wiadomością (`visible` fałszywe) spis nie
 * szuka od nowa po każdej zmianie; odświeża się dopiero po powrocie na ekran.
 */
export function useNewsletters(accountIds: readonly string[], folder: string, visible: boolean) {
  const queryClient = useQueryClient();
  const queries = useQueries({
    queries: accountIds.map((id) => ({
      queryKey: newslettersKey(id, folder),
      queryFn: () => {
        assertNotRefused(queryClient, id);
        return client.mail.newsletters(id, { folder, since: periodStart("year") });
      },
      staleTime: MESSAGE_STALE_TIME,
      gcTime: 30 * 60_000,
      // Błąd widać od razu, bo druga próba to znowu przeszukanie całego folderu
      retry: false,
      // Spis to nagłówki tysięcy wiadomości, więc nie pobieramy go przy każdym powrocie do aplikacji
      refetchOnWindowFocus: false,
    })),
    combine: useCallback(
      (results: UseQueryResult<NewsletterList>[]) => ({
        lists:
          accountIds.length === 0
            ? NO_NEWSLETTERS
            : new Map(results.map((result, index) => [accountIds[index]!, result.data])),
        failed: results.flatMap(({ error }, index) =>
          error ? [{ accountId: accountIds[index]!, error: describeError(error) }] : [],
        ),
        isPending: results.some(({ isPending }) => isPending),
        isFetching: results.some(({ isFetching }) => isFetching),
      }),
      [accountIds],
    ),
    subscribed: visible,
  });
  /** Najpierw foldery: po nich widać, czy skrzynka z odrzuconym hasłem już działa. */
  const refresh = useCallback(async () => {
    await Promise.all(accountIds.map((id) => queryClient.invalidateQueries({ queryKey: foldersKey(id) })));
    await Promise.all(accountIds.map((id) => queryClient.invalidateQueries({ queryKey: [NEWSLETTERS, id] })));
  }, [queryClient, accountIds]);
  return { ...queries, refresh };
}

/** Wczytane wiersze listy folderu, wspólnej listy albo wyników wyszukiwania, ułożone tak jak na ekranie. */
export function useLoadedThreads(
  accountIds: readonly string[],
  folder: string,
  query: string | null,
): () => readonly Thread[] {
  const queryClient = useQueryClient();
  const { preferences } = useAppState();
  const role = useFolder(accountIds.length === 1 ? accountIds[0] : undefined, folder)?.role ?? null;
  return () => {
    const effectiveRole = accountIds.length > 1 ? "inbox" : role;
    const starredFirst = query === null && preferences.starredFirst && canShowStarredFirst(effectiveRole);
    if (accountIds.length > 1) {
      const pages = queryClient.getQueryData<MailboxesPages>(allMessagesKey(accountIds, query))?.pages ?? [];
      const base = mergeMailboxes(pages, accountIds, preferences.groupThreads).threads;
      if (!starredFirst) return base;
      const starredPages =
        queryClient.getQueryData<MailboxesPages>(allMessagesKey(accountIds, STARRED_SEARCH))?.pages ?? [];
      const starred = mergeMailboxes(starredPages, accountIds, preferences.groupThreads).threads;
      return withStarred(base, starred, preferences.groupThreads);
    }
    const accountId = accountIds[0];
    if (!accountId) return [];
    const key = query === null ? messagesKey(accountId, folder) : searchKey(accountId, folder, query);
    const pages = queryClient.getQueryData<Pages>(key)?.pages ?? [];
    const base = threadsForFolder(uniqueMessages(pages), preferences.groupThreads, role);
    if (!starredFirst) return base;
    const starredPages = queryClient.getQueryData<Pages>(searchKey(accountId, folder, STARRED_SEARCH))?.pages ?? [];
    const starred = threadsForFolder(uniqueMessages(starredPages), preferences.groupThreads, role);
    return withStarred(base, starred, preferences.groupThreads && role !== "drafts");
  };
}

const messageQuery = (ref: MessageRef) =>
  queryOptions({
    queryKey: messageKey(ref),
    queryFn: () => client.mail.message(ref.accountId, ref.folder, ref.uid),
    staleTime: MESSAGE_STALE_TIME,
  });

export const useMessage = (ref: MessageRef) => useQuery(messageQuery(ref));

/** Grupa rozmowy otwartej wiadomości z pamięci list tego folderu (własnej, wyszukiwania i wspólnej). */
export function useCachedThreadGroup(ref: MessageRef, enabled = true): Thread | null {
  const queryClient = useQueryClient();
  const { preferences } = useAppState();
  const role = useFolder(ref.accountId, ref.folder)?.role ?? null;
  return useMemo(() => {
    if (!enabled || !preferences.groupThreads || role === "drafts") return null;
    const pagesList: (readonly MessagePage[])[] = [];
    const folderData = queryClient.getQueryData<Pages>(messagesKey(ref.accountId, ref.folder));
    if (folderData) pagesList.push(folderData.pages);
    for (const [key, data] of queryClient.getQueriesData<Pages>({ queryKey: messagesKey(ref.accountId, ref.folder) })) {
      if (data && data !== folderData && key.length > 3) pagesList.push(data.pages);
    }
    for (const [, data] of queryClient.getQueriesData<MailboxesPages>({
      queryKey: ["messages", ALL_MAILBOXES, ref.folder],
    })) {
      if (!data) continue;
      const own = data.pages.flatMap(({ parts }) =>
        parts.flatMap((part) => (part.accountId === ref.accountId && part.page ? [part.page] : [])),
      );
      if (own.length > 0) pagesList.push(own);
    }
    return findThreadGroup(pagesList, ref.uid, preferences.groupThreads, role);
  }, [queryClient, ref.accountId, ref.folder, ref.uid, enabled, preferences.groupThreads, role]);
}

/**
 * Rozmowa wiadomości. Po pobraniu zapisuje ten sam wynik pod kluczami pozostałych wiadomości,
 * żeby przejście strzałką (także do najstarszej, bez `In-Reply-To`) nie pytało serwera ponownie.
 */
export function useThread(ref: MessageRef, groupEnabled: boolean, mayHave: boolean) {
  const queryClient = useQueryClient();
  const cached = queryClient.getQueryData<ThreadMessage[]>(threadKey(ref)) !== undefined;
  return useQuery({
    queryKey: threadKey(ref),
    queryFn: async () => {
      const items = await client.mail.thread(ref.accountId, ref.folder, ref.uid);
      for (const item of items) {
        if (item.folder === ref.folder && item.uid === ref.uid) continue;
        queryClient.setQueryData(threadKey({ accountId: ref.accountId, folder: item.folder, uid: item.uid }), items);
      }
      return items;
    },
    staleTime: THREAD_STALE_TIME,
    enabled: groupEnabled && (cached || mayHave),
  });
}

/** Pobiera z wyprzedzeniem sąsiednie wiadomości rozmowy, jedną po drugiej, żeby strzałki działały od razu. */
export function usePreloadNeighbours(accountId: string, position: ThreadPosition | null, ready: boolean) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!ready || !position) return;
    let cancelled = false;
    void (async () => {
      for (const neighbour of [position.newer, position.older]) {
        if (cancelled || !neighbour) continue;
        const { folder, uid } = neighbour;
        await queryClient.prefetchQuery(messageQuery({ accountId, folder, uid }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [queryClient, accountId, position, ready]);
}

export const useMessageDetails = (ref: MessageRef, enabled: boolean) =>
  useQuery({
    queryKey: messageDetailsKey(ref),
    queryFn: () => client.mail.messageDetails(ref.accountId, ref.folder, ref.uid),
    enabled,
    staleTime: MESSAGE_STALE_TIME,
  });

/** Osoby do podpowiedzi w polach „Do”, „DW” i „UDW”; bez nich adresy wpisuje się jak zwykle. */
export const useContacts = (accountId: string) =>
  useQuery({
    queryKey: contactsKey(accountId),
    queryFn: () => client.mail.contacts(accountId),
    staleTime: 10 * 60_000,
    retry: false,
  });

/** Po wysłaniu nowa osoba ma się podpowiadać już w następnej wiadomości. */
export function useRefreshContacts() {
  const queryClient = useQueryClient();
  return (accountId: string) => queryClient.invalidateQueries({ queryKey: contactsKey(accountId) });
}

async function refreshLists(queryClient: QueryClient, accountId: string): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: foldersKey(accountId) }),
    queryClient.invalidateQueries({ queryKey: messagesKey(accountId) }),
    queryClient.invalidateQueries({ queryKey: ["messages", ALL_MAILBOXES] }),
    queryClient.invalidateQueries({ queryKey: threadPrefix(accountId) }),
  ]);
}

export interface MessageChange {
  accountId: string;
  folder: string;
  uids: readonly number[];
  action: BatchAction;
}

export interface MessageChangeResult {
  /** Nowe miejsce wiadomości; bez numerów, gdy serwer poczty ich nie podał. */
  moved: { folder: string | null; uids: number[] };
  permanently: boolean;
}

const CHANGE_MESSAGES = ["change-messages"];

/** Ile zmian w wiadomościach tej skrzynki (bez niej: wszystkich) jeszcze trwa. */
const changesInProgress = (queryClient: QueryClient, accountId?: string): number =>
  queryClient.isMutating({
    mutationKey: CHANGE_MESSAGES,
    predicate: ({ state }) => !accountId || (state.variables as MessageChange | undefined)?.accountId === accountId,
  });

/**
 * Zmiana flag, przeniesienie albo usunięcie wiadomości jednego folderu w partiach po `MAX_BATCH`.
 * Lista i otwarte widoki zmieniają się od razu, a po błędzie wracają do stanu z serwera.
 */
export function useChangeMessages() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: CHANGE_MESSAGES,
    mutationFn: async ({ accountId, folder, uids, action }: MessageChange): Promise<MessageChangeResult> => {
      const result: MessageChangeResult = { moved: { folder: null, uids: [] }, permanently: false };
      for (let start = 0; start < uids.length; start += MAX_BATCH) {
        const part = uids.slice(start, start + MAX_BATCH);
        const { moved, permanently } = await client.mail.change(accountId, { folder, uids: part, action });
        result.permanently = permanently;
        if (!moved) continue;
        result.moved.folder = moved.folder;
        result.moved.uids.push(...moved.uids);
      }
      return result;
    },
    onMutate: async ({ accountId, folder, uids, action }) => {
      const own = { queryKey: messagesKey(accountId, folder) };
      const shared = { queryKey: ["messages", ALL_MAILBOXES, folder] };
      const newsletters = { queryKey: newslettersKey(accountId, folder) };
      await Promise.all([
        queryClient.cancelQueries(own),
        queryClient.cancelQueries(shared),
        ...(action.type === "flags" ? [] : [queryClient.cancelQueries(newsletters)]),
      ]);
      const beforeLists = [
        ...queryClient.getQueriesData(own),
        ...queryClient.getQueriesData(shared),
        ...(action.type === "flags" ? [] : queryClient.getQueriesData(newsletters)),
      ];
      const changed = new Set(uids);
      queryClient.setQueriesData<Pages>(own, (data) =>
        data ? { ...data, pages: changePages(data.pages, changed, action) } : data,
      );
      queryClient.setQueriesData<MailboxesPages>(shared, (data) =>
        data ? { ...data, pages: changeMailboxes(data.pages, accountId, changed, action) } : data,
      );
      if (action.type !== "flags") {
        queryClient.setQueryData<NewsletterList>(newslettersKey(accountId, folder), (list) =>
          list ? withoutMessages(list, uids) : list,
        );
      }
      const beforeMessages: (readonly [readonly unknown[], Message | undefined])[] = [];
      let beforeThreads: (readonly [readonly unknown[], ThreadMessage[] | undefined])[] = [];
      if (action.type === "flags") {
        const { seen, flagged } = action;
        for (const uid of uids) {
          const key = messageKey({ accountId, folder, uid });
          beforeMessages.push([key, queryClient.getQueryData<Message>(key)]);
          queryClient.setQueryData<Message>(key, (message) =>
            message ? { ...message, seen: seen ?? message.seen, flagged: flagged ?? message.flagged } : message,
          );
        }
        beforeThreads = queryClient.getQueriesData<ThreadMessage[]>({ queryKey: threadPrefix(accountId) });
        queryClient.setQueriesData<ThreadMessage[]>({ queryKey: threadPrefix(accountId) }, (items) =>
          items?.map((item) =>
            item.folder === folder && changed.has(item.uid)
              ? { ...item, seen: seen ?? item.seen, flagged: flagged ?? item.flagged }
              : item,
          ),
        );
      }
      return { beforeLists, beforeMessages, beforeThreads };
    },
    onError: (_, { accountId, folder, uids, action }, context) => {
      for (const [key, data] of context?.beforeLists ?? []) queryClient.setQueryData(key, data);
      for (const [key, data] of context?.beforeMessages ?? []) queryClient.setQueryData(key, data);
      for (const [key, data] of context?.beforeThreads ?? []) queryClient.setQueryData(key, data);
      void queryClient.invalidateQueries({ queryKey: messagesKey(accountId, folder) });
      void queryClient.invalidateQueries({ queryKey: ["messages", ALL_MAILBOXES, folder] });
      if (action.type === "flags") {
        for (const uid of uids) {
          void queryClient.invalidateQueries({ queryKey: messageKey({ accountId, folder, uid }) });
        }
      }
    },
    onSettled: (_, error, { accountId, action }) => {
      // Odświeżenie w trakcie następnego działania na chwilę cofnęłoby jego skutek na liście
      if (changesInProgress(queryClient, accountId) > 1) return;
      const flagsOnly = action.type === "flags" && !error;
      // Same znaczniki są już na liście, ale działanie mogło przerwać jej pobieranie (`cancelQueries`)
      const lists = {
        predicate: ({ state }: { state: QueryState }) => !flagsOnly || state.isInvalidated || state.data === undefined,
      };
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: foldersKey(accountId) }),
        queryClient.invalidateQueries({ queryKey: messagesKey(accountId), ...lists }),
        // Wspólną listę odświeża ostatnie z działań we wszystkich skrzynkach
        changesInProgress(queryClient) > 1
          ? null
          : queryClient.invalidateQueries({ queryKey: ["messages", ALL_MAILBOXES], ...lists }),
        flagsOnly ? null : queryClient.invalidateQueries({ queryKey: threadPrefix(accountId) }),
        // Po przeniesieniu albo usunięciu wiadomości jej pliki mają inny adres; spis pobierze się przy otwarciu
        flagsOnly ? null : queryClient.invalidateQueries({ queryKey: [FILES], refetchType: "none" }),
        // Licznik nieprzeczytanych zmienia się także po zmianie flag
        queryClient.invalidateQueries({ queryKey: [NEWSLETTERS, accountId] }),
      ]);
    },
  });
}

export interface UnsubscribeRequest {
  ref: MessageRef;
  step: AutomaticStep;
}

/** Wysyła prośbę albo wiadomość na adres listy; do nadawcy nie trafia nic poza tym, co opisuje pytanie kroku. */
export async function performUnsubscribe(ref: MessageRef, step: AutomaticStep): Promise<void> {
  if (step.type === "request") await client.mail.unsubscribe(ref.accountId, ref.folder, ref.uid);
  else await client.mail.send(ref.accountId, step.input);
}

/** Prośba o wypisanie albo wiadomość na adres listy; po udanej przycisk znika z tej wiadomości. */
export function useUnsubscribe() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ ref, step }: UnsubscribeRequest) => performUnsubscribe(ref, step),
    onSuccess: (_, { ref, step }) => {
      queryClient.setQueryData<Message>(
        messageKey(ref),
        (message) => message && { ...message, unsubscribe: undefined },
      );
      if (step.type === "mail") void refreshLists(queryClient, ref.accountId);
    },
  });
}

/** Odpowiedź na zaproszenie na spotkanie; kartę rysuje ta sama wiadomość z pamięci, więc widać ją od razu. */
export function useAnswerInvitation(ref: MessageRef) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (answer: InvitationAnswer) => client.mail.answerInvitation(ref.accountId, ref.folder, ref.uid, answer),
    onSuccess: ({ answer }) => {
      queryClient.setQueryData<Message>(messageKey(ref), (message) => message && withInvitationAnswer(message, answer));
      // Kopia odpowiedzi trafia do folderu Wysłane
      void refreshLists(queryClient, ref.accountId);
    },
  });
}

/** Zmiana folderu na serwerze poczty; potem foldery i listy pobierają się od nowa. */
export function useChangeFolder(accountId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (change: FolderChange) => changeFolder(client.mail, accountId, change),
    onSettled: () => refreshLists(queryClient, accountId),
  });
}

export const useRefreshLists = () => {
  const queryClient = useQueryClient();
  return useCallback((accountId: string) => refreshLists(queryClient, accountId), [queryClient]);
};

/** Każde pobranie to osobne połączenie z serwerem poczty, a serwery wpuszczają ich najwyżej kilka naraz. */
const inTurn = limitConcurrency(2);

/** Zawartość pliku, pobierana raz na miniaturę i podgląd. Nowy plik z telefonu jest już w pamięci. */
export const fileQuery = (accountId: string, file: MailFile) =>
  queryOptions({
    queryKey: ["attachment", accountId, file.key],
    queryFn: async (): Promise<ArrayBuffer> => {
      const { source } = file;
      if (isStored(source)) {
        return inTurn(() => client.mail.attachment(accountId, source.folder, source.uid, source.id));
      }
      return (await source.bytes()).buffer as ArrayBuffer;
    },
    staleTime: Infinity,
    gcTime: isStored(file.source) ? 2 * 60_000 : 0,
    retry: false,
  });

/** Osobna kolejka, żeby miniatury w „Załącznikach” nie zatrzymywały pliku, który ktoś właśnie otwiera. */
const thumbnailsInTurn = limitConcurrency(2);
/** Większych zdjęć nie pobieramy tylko po to, żeby pokazać miniaturę (telefon często ma limit danych). */
export const THUMBNAIL_LIMIT = 4 * 1024 * 1024;

export const canThumbnail = (file: MailFile): boolean => isPicture(file) && file.size <= THUMBNAIL_LIMIT;

/** Miniatura zdjęcia do widoku „Załączniki”; w pamięci zostaje tylko zmniejszony obraz. */
export const thumbnailQuery = (accountId: string, file: MailFile) =>
  queryOptions({
    queryKey: ["thumbnail", accountId, file.key] as const,
    queryFn: ({ signal }): Promise<string> =>
      thumbnailsInTurn(async () => {
        // Plik mógł zniknąć z ekranu, zanim przyszła jego kolej
        if (signal.aborted) throw new Error("Cancelled");
        const { source } = file;
        const content = isStored(source)
          ? await client.mail.attachment(accountId, source.folder, source.uid, source.id)
          : ((await source.bytes()).buffer as ArrayBuffer);
        if (signal.aborted) throw new Error("Cancelled");
        return thumbnailUri(file, content);
      }),
    staleTime: Infinity,
    gcTime: 30 * 60_000,
    retry: false,
  });
