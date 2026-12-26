import type { Folder, MailAccount, Message, MessagePage, ThreadMessage } from "@aven/client";
import {
  canReadMail,
  changeFolder,
  changePages,
  isStored,
  limitConcurrency,
  type FolderChange,
  type MailFile,
  type Thread,
  type UnsubscribeStep,
} from "@aven/client/display";
import { MAX_BATCH, type BatchAction } from "@aven/contracts";
import {
  queryOptions,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from "@tanstack/react-query";
import { useCallback, useEffect, useMemo } from "react";
import { client } from "./api";
import { useAppState } from "./app-state";
import type { MessageRef } from "./navigation";
import { findThreadGroup, threadsForFolder, uniqueMessages, type ThreadPosition } from "./threads";

/*
 * Poczta w pamięci aplikacji (ADR-0124): nic z tych danych nie trafia do pamięci telefonu, a wylogowanie je usuwa.
 * Klucze i czasy są takie jak w przeglądarce.
 */
const PAGE_SIZE = 50;
const MESSAGE_STALE_TIME = 5 * 60_000;
const THREAD_STALE_TIME = 60_000;

type Pages = InfiniteData<MessagePage, number>;

const foldersKey = (accountId: string | undefined) => ["folders", accountId] as const;
const messagesKey = (accountId: string | undefined, folder?: string) =>
  folder === undefined ? (["messages", accountId] as const) : (["messages", accountId, folder] as const);
const searchKey = (accountId: string, folder: string, query: string) =>
  ["messages", accountId, folder, "search", query] as const;
const contactsKey = (accountId: string) => ["contacts", accountId] as const;
const messageKey = ({ accountId, folder, uid }: MessageRef) => ["message", accountId, folder, uid] as const;
const threadPrefix = (accountId: string) => ["thread", accountId] as const;
const threadKey = ({ accountId, folder, uid }: MessageRef) => ["thread", accountId, folder, uid] as const;
const messageDetailsKey = ({ accountId, folder, uid }: MessageRef) =>
  ["message-details", accountId, folder, uid] as const;

export const useAccounts = () => useQuery({ queryKey: ["accounts"], queryFn: () => client.accounts.list() });

const ACCOUNT_QUERY_KEYS = [
  "folders",
  "messages",
  "message",
  "thread",
  "contacts",
  "message-details",
  "attachment",
  "contact-search",
] as const;

/** Usuwa z pamięci wszystkie dane jednej skrzynki po jej odłączeniu. */
export function removeAccountQueries(queryClient: QueryClient, accountId: string): void {
  for (const key of ACCOUNT_QUERY_KEYS) {
    queryClient.removeQueries({ queryKey: [key, accountId] });
  }
}

/** Wybrana skrzynka albo pierwsza z listy. */
export function useAccount(): MailAccount | undefined {
  const { accountId } = useAppState();
  const { data } = useAccounts();
  return data?.find((account) => account.id === accountId) ?? data?.[0];
}

export function useFolders(accountId: string | undefined) {
  const { capabilities } = useAppState();
  return useQuery({
    queryKey: foldersKey(accountId),
    queryFn: () => client.mail.folders(accountId!),
    enabled: accountId !== undefined && canReadMail(capabilities),
  });
}

export function useFolder(accountId: string | undefined, path: string): Folder | undefined {
  return useFolders(accountId).data?.find((folder) => folder.path === path);
}

export function useMessages(accountId: string, folder: string) {
  const queryClient = useQueryClient();
  const query = useInfiniteQuery({
    queryKey: messagesKey(accountId, folder),
    queryFn: ({ pageParam }) => client.mail.messages(accountId, folder, pageParam, PAGE_SIZE),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
  });
  const messages = useMemo(() => (query.data ? uniqueMessages(query.data.pages) : null), [query.data]);
  /** Pobiera od nowa najnowszą stronę; starsze doczytają się przy przewijaniu. */
  const refresh = useCallback(async () => {
    queryClient.setQueryData<Pages>(messagesKey(accountId, folder), (data) =>
      data ? { pages: data.pages.slice(0, 1), pageParams: data.pageParams.slice(0, 1) } : data,
    );
    await refreshLists(queryClient, accountId);
  }, [queryClient, accountId, folder]);
  return { ...query, messages, refresh };
}

export function useSearch(accountId: string, folder: string, query: string | null) {
  const queryClient = useQueryClient();
  const result = useInfiniteQuery({
    queryKey: searchKey(accountId, folder, query ?? ""),
    queryFn: ({ pageParam }) => client.mail.search(accountId, folder, query!, pageParam, PAGE_SIZE),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
    enabled: query !== null,
  });
  const messages = useMemo(() => (result.data ? uniqueMessages(result.data.pages) : null), [result.data]);
  const total = result.data?.pages[0]?.total ?? 0;
  const refresh = useCallback(async () => {
    if (query === null) return;
    queryClient.setQueryData<Pages>(searchKey(accountId, folder, query), (data) =>
      data ? { pages: data.pages.slice(0, 1), pageParams: data.pageParams.slice(0, 1) } : data,
    );
    await refreshLists(queryClient, accountId);
  }, [queryClient, accountId, folder, query]);
  return { ...result, messages, total, refresh };
}

/** Wczytane wiersze listy folderu albo wyników wyszukiwania, ułożone tak jak na ekranie. */
export function useLoadedThreads(accountId: string, folder: string, query: string | null): () => Thread[] {
  const queryClient = useQueryClient();
  const { preferences } = useAppState();
  const role = useFolder(accountId, folder)?.role ?? null;
  return () => {
    const key = query === null ? messagesKey(accountId, folder) : searchKey(accountId, folder, query);
    const pages = queryClient.getQueryData<Pages>(key)?.pages ?? [];
    return threadsForFolder(uniqueMessages(pages), preferences.groupThreads, role);
  };
}

const messageQuery = (ref: MessageRef) =>
  queryOptions({
    queryKey: messageKey(ref),
    queryFn: () => client.mail.message(ref.accountId, ref.folder, ref.uid),
    staleTime: MESSAGE_STALE_TIME,
  });

export const useMessage = (ref: MessageRef) => useQuery(messageQuery(ref));

/** Grupa rozmowy otwartej wiadomości z pamięci list tego folderu (najpierw lista folderu, potem wyszukiwanie). */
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

/** Ile zmian w wiadomościach tej skrzynki jeszcze trwa. */
const changesInProgress = (queryClient: QueryClient, accountId: string): number =>
  queryClient.isMutating({
    mutationKey: CHANGE_MESSAGES,
    predicate: ({ state }) => (state.variables as MessageChange | undefined)?.accountId === accountId,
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
      const listKey = messagesKey(accountId, folder);
      await queryClient.cancelQueries({ queryKey: listKey });
      const beforeLists = queryClient.getQueriesData<Pages>({ queryKey: listKey });
      const changed = new Set(uids);
      queryClient.setQueriesData<Pages>({ queryKey: listKey }, (data) =>
        data ? { ...data, pages: changePages(data.pages, changed, action) } : data,
      );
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
      if (action.type === "flags") {
        for (const uid of uids) {
          void queryClient.invalidateQueries({ queryKey: messageKey({ accountId, folder, uid }) });
        }
      }
    },
    onSettled: (_, error, { accountId, action }) => {
      // Odświeżenie w trakcie następnego działania na chwilę cofnęłoby jego skutek na liście
      if (changesInProgress(queryClient, accountId) > 1) return;
      // Po udanej zmianie flag pamięć list i rozmowy jest już aktualna; odświeżamy tylko liczniki folderów
      if (action.type === "flags" && !error) {
        void queryClient.invalidateQueries({ queryKey: foldersKey(accountId) });
        return;
      }
      void refreshLists(queryClient, accountId);
    },
  });
}

/** Prośba o wypisanie albo wiadomość na adres listy; po udanej przycisk znika z tej wiadomości. */
export function useUnsubscribe(ref: MessageRef) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (step: Exclude<UnsubscribeStep, { type: "page" }>) => {
      if (step.type === "request") await client.mail.unsubscribe(ref.accountId, ref.folder, ref.uid);
      else await client.mail.send(ref.accountId, step.input);
    },
    onSuccess: (_, step) => {
      queryClient.setQueryData<Message>(
        messageKey(ref),
        (message) => message && { ...message, unsubscribe: undefined },
      );
      if (step.type === "mail") void refreshLists(queryClient, ref.accountId);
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
