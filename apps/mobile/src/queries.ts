import type { Folder, MailAccount, Message, MessagePage, MessageSummary } from "@aven/client";
import { canReadMail, isStored, limitConcurrency, type MailFile, type UnsubscribeStep } from "@aven/client/display";
import {
  queryOptions,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { client } from "./api";
import { useAppState } from "./app-state";
import type { MessageRef } from "./navigation";

/*
 * Poczta w pamięci aplikacji (ADR-0124): nic z tych danych nie trafia do pamięci telefonu, a wylogowanie je usuwa.
 * Klucze i czasy są takie jak w przeglądarce.
 */
const PAGE_SIZE = 50;
const MESSAGE_STALE_TIME = 5 * 60_000;

type Pages = InfiniteData<MessagePage, number>;

const foldersKey = (accountId: string | undefined) => ["folders", accountId] as const;
const messagesKey = (accountId: string | undefined, folder?: string) =>
  folder === undefined ? (["messages", accountId] as const) : (["messages", accountId, folder] as const);
const searchKey = (accountId: string, folder: string, query: string) =>
  ["messages", accountId, folder, "search", query] as const;
const contactsKey = (accountId: string) => ["contacts", accountId] as const;
const messageKey = ({ accountId, folder, uid }: MessageRef) => ["message", accountId, folder, uid] as const;

export const useAccounts = () => useQuery({ queryKey: ["accounts"], queryFn: () => client.accounts.list() });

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

/** Nowa poczta przesuwa strony, więc ta sama wiadomość może przyjść na dwóch; lista pokazuje ją raz. */
function uniqueMessages(pages: readonly MessagePage[]): MessageSummary[] {
  const messages = new Map<number, MessageSummary>();
  for (const page of pages) for (const message of page.messages) messages.set(message.uid, message);
  return [...messages.values()];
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
  const result = useInfiniteQuery({
    queryKey: searchKey(accountId, folder, query ?? ""),
    queryFn: ({ pageParam }) => client.mail.search(accountId, folder, query!, pageParam, PAGE_SIZE),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
    enabled: query !== null,
  });
  const messages = useMemo(() => (result.data ? uniqueMessages(result.data.pages) : null), [result.data]);
  const total = result.data?.pages[0]?.total ?? 0;
  return { ...result, messages, total };
}

export const useMessage = (ref: MessageRef) =>
  useQuery({
    queryKey: messageKey(ref),
    queryFn: () => client.mail.message(ref.accountId, ref.folder, ref.uid),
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
  ]);
}

/** Zmienia wiadomości we wczytanych listach folderu i wynikach wyszukiwania, zanim odpowie serwer poczty. */
function changeList(
  queryClient: QueryClient,
  { accountId, folder }: MessageRef,
  change: (messages: MessageSummary[]) => MessageSummary[],
): void {
  queryClient.setQueriesData<Pages>({ queryKey: messagesKey(accountId, folder) }, (data) =>
    data ? { ...data, pages: data.pages.map((page) => ({ ...page, messages: change(page.messages) })) } : data,
  );
}

export interface MessageFlags {
  seen?: boolean;
  flagged?: boolean;
}

/** Przeczytana albo nie, z gwiazdką albo bez; na ekranie zmienia się od razu, a po błędzie wraca stan z serwera. */
export function useSetFlags(ref: MessageRef) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (flags: MessageFlags) => client.mail.setFlags(ref.accountId, ref.folder, ref.uid, flags),
    onMutate: (flags) => {
      queryClient.setQueryData<Message>(messageKey(ref), (message) => (message ? { ...message, ...flags } : message));
      changeList(queryClient, ref, (messages) =>
        messages.map((message) => (message.uid === ref.uid ? { ...message, ...flags } : message)),
      );
    },
    onError: () => queryClient.invalidateQueries({ queryKey: messageKey(ref) }),
    onSettled: () => refreshLists(queryClient, ref.accountId),
  });
}

/** Zabiera wiadomość z folderu: przeniesienie do `to` albo usunięcie (`to` puste). */
export function useTakeAway(ref: MessageRef) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (to: string | null): Promise<void> => {
      if (to === null) await client.mail.remove(ref.accountId, ref.folder, ref.uid);
      else await client.mail.move(ref.accountId, ref.folder, ref.uid, to);
    },
    onSuccess: () => {
      changeList(queryClient, ref, (messages) => messages.filter((message) => message.uid !== ref.uid));
      // Listy odświeżają się w tle, a osoba od razu wraca do folderu
      void refreshLists(queryClient, ref.accountId);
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
