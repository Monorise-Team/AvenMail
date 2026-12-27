"use client";

import { ApiError, type AvenClient } from "@aven/client";
import { displayName } from "@aven/client/display";
import type { MailboxesPage } from "@aven/client/display";
import type { Folder, MailAccount, MessageSummary } from "@aven/contracts";
import {
  queryOptions,
  useQueries,
  useQueryClient,
  type InfiniteData,
  type UseQueryResult,
} from "@tanstack/react-query";
import { useCallback, useEffect, useEffectEvent, useRef } from "react";
import { allMailboxesKey } from "./all-mailboxes.js";
import { useMailClient, type Platform } from "./context.js";
import { changesInProgress } from "./message-actions.js";
import { readPreferences, usePreferences } from "./preferences.js";

const CHECK_MS = 60_000;
/** Niewidoczna karta bez powiadomień i serwer poczty, który nie odpowiada, wystarczy pytać rzadziej. */
const RARE_CHECK_MS = 5 * 60_000;
/** Lista pobrana przed chwilą zna już zmiany, które właśnie widać w liczbach przy folderach. */
const FRESH_LIST_MS = 10_000;
/** Przy większej liczbie nowych wiadomości wystarczy jedno powiadomienie z liczbą. */
const MOST_NOTIFICATIONS = 3;
const TITLE = "AvenMail";

const inboxOf = (folders: readonly Folder[] | undefined): Folder | undefined =>
  folders?.find(({ role }) => role === "inbox");

/**
 * Foldery skrzynki, sprawdzane co minutę. Po odrzuconym haśle nie pytamy dalej sami, bo dostawca mógłby
 * zablokować skrzynkę.
 */
export const foldersQuery = (client: AvenClient, accountId: string | null) =>
  queryOptions({
    queryKey: ["folders", accountId],
    queryFn: () => client.mail.folders(accountId!),
    refetchInterval: ({ state }) => {
      if (state.error) {
        const { code } = state.error instanceof ApiError ? state.error : { code: null };
        return code === "MAIL_AUTH_FAILED" ? false : RARE_CHECK_MS;
      }
      return document.hidden && !readPreferences().notifications ? RARE_CHECK_MS : CHECK_MS;
    },
    refetchIntervalInBackground: true,
  });

/** Foldery kilku skrzynek naraz, dla listy „Wszystkie skrzynki”. */
export function useFoldersOf(accountIds: readonly string[]): ReadonlyMap<string, readonly Folder[]> {
  const { client } = useMailClient();
  return useQueries({
    queries: accountIds.map((id) => foldersQuery(client, id)),
    combine: useCallback(
      (results: UseQueryResult<Folder[]>[]) =>
        new Map(results.flatMap(({ data }, index) => (data ? [[accountIds[index]!, data] as const] : []))),
      [accountIds],
    ),
  });
}

/**
 * Powiadomienia przeglądarki: `null`, gdy ich tu nie ma. Chrome na Androidzie ma sam konstruktor, który nie działa,
 * a okno aplikacji na komputer nie pokazuje powiadomień stron.
 */
export function notificationPermission(platform: Platform): NotificationPermission | null {
  if (platform !== "web" || !("Notification" in window) || /Android/i.test(navigator.userAgent)) return null;
  return Notification.permission;
}

function show(title: string, options: NotificationOptions, onOpen: () => void): void {
  try {
    const notification = new Notification(title, options);
    notification.onclick = () => {
      window.focus();
      onOpen();
      notification.close();
    };
  } catch {
    // Przeglądarka bez zwykłych powiadomień; nowe wiadomości i tak widać na liście i w tytule karty
  }
}

export interface NewMailTarget {
  accountId: string;
  folder: string;
  uid: number | null;
}

/**
 * Nowa poczta bez klikania „Odśwież”: lista otwartego folderu nadąża za serwerem poczty, tytuł karty ma liczbę
 * nieprzeczytanych, a z włączonymi powiadomieniami przychodzą też wieści z pozostałych skrzynek.
 */
export function useNewMail({
  accounts,
  activeId,
  allIds,
  folder,
  enabled,
  onOpen,
}: {
  accounts: readonly MailAccount[];
  activeId: string | null;
  /** Skrzynki ze wspólnej listy, gdy to ona jest otwarta. */
  allIds: readonly string[] | null;
  folder: string;
  enabled: boolean;
  onOpen: (target: NewMailTarget) => void;
}): void {
  const { client, platform } = useMailClient();
  const queryClient = useQueryClient();
  const { notifications } = usePreferences();
  const known = useRef(new Map<string, readonly Folder[]>());

  // Otwartą skrzynkę sprawdza jej własne zapytanie o foldery
  useQueries({
    queries: accounts
      .filter(({ id }) => enabled && notifications && id !== activeId)
      .map(({ id }) => foldersQuery(client, id)),
  });

  const listKey = allIds ? allMailboxesKey(allIds, null) : ["messages", activeId, folder];
  /** Pobiera listę od nowa; w trakcie działania na wiadomościach robi to samo działanie, gdy się skończy. */
  const reloadList = () => {
    const busy = changesInProgress(queryClient, allIds ? undefined : (activeId ?? undefined)) > 0;
    void queryClient.invalidateQueries({ queryKey: listKey, exact: true, refetchType: busy ? "none" : "active" });
  };
  const refreshList = (before: readonly Folder[], after: readonly Folder[]) => {
    const [was, is] = [before, after].map((folders) => folders.find(({ path }) => path === folder));
    if (!was || !is) return;
    const arrived = (is.uidNext ?? 0) > (was.uidNext ?? 0);
    if (!arrived) {
      if (was.total === is.total && was.unread === is.unread) return;
      // To skutek działania osoby, po którym lista i tak odświeża się sama
      const updatedAt = queryClient.getQueryState(listKey)?.dataUpdatedAt ?? 0;
      if (queryClient.isFetching({ queryKey: listKey }) || Date.now() - updatedAt < FRESH_LIST_MS) return;
    }
    reloadList();
  };
  /** Skrzynka, której brakowało na wspólnej liście, znowu odpowiada. */
  const isBack = (accountId: string): boolean =>
    allIds !== null &&
    Boolean(
      queryClient
        .getQueryData<InfiniteData<MailboxesPage>>(listKey)
        ?.pages.some(({ parts }) => parts.some((part) => part.accountId === accountId && part.error)),
    );

  const notify = async (account: MailAccount, inbox: Folder, since: number) => {
    const page = await client.mail.messages(account.id, inbox.path, 1, 50);
    const arrived = page.messages.filter(({ uid, seen }: MessageSummary) => uid >= since && !seen);
    const target = { accountId: account.id, folder: inbox.path };
    if (arrived.length > MOST_NOTIFICATIONS) {
      show(`Nowe wiadomości: ${arrived.length}`, { body: account.email, tag: account.id }, () =>
        onOpen({ ...target, uid: null }),
      );
      return;
    }
    for (const { uid, from, subject } of arrived) {
      // Ten sam znacznik w dwóch kartach daje jedno powiadomienie
      show(displayName(from), { body: subject || "(bez tematu)", tag: `${account.id}:${uid}` }, () =>
        onOpen({ ...target, uid }),
      );
    }
  };

  const onFolders = useEffectEvent((accountId: string, after: readonly Folder[]) => {
    const before = known.current.get(accountId);
    known.current.set(accountId, after);
    if (isBack(accountId)) reloadList();
    else if (before && (allIds ? allIds.includes(accountId) : accountId === activeId)) refreshList(before, after);
    if (!before) return;
    const [was, is] = [inboxOf(before), inboxOf(after)];
    const account = accounts.find(({ id }) => id === accountId);
    if (!account || !was?.uidNext || !is?.uidNext || is.uidNext <= was.uidNext) return;
    if (!notifications || document.hasFocus() || notificationPermission(platform) !== "granted") return;
    void notify(account, is, was.uidNext).catch(() => undefined);
  });
  useEffect(
    () =>
      queryClient.getQueryCache().subscribe((event) => {
        if (event.type !== "updated" || event.action.type !== "success") return;
        const [kind, accountId] = event.query.queryKey;
        const folders = event.query.state.data as readonly Folder[] | undefined;
        if (kind === "folders" && typeof accountId === "string" && folders) onFolders(accountId, folders);
      }),
    [queryClient],
  );
}

export const unreadInInbox = (folders: readonly Folder[] | undefined): number => inboxOf(folders)?.unread ?? 0;

/** Liczba nieprzeczytanych w tytule karty przeglądarki, np. „(3) AvenMail”. */
export const unreadTitle = (unread: number): string => (unread ? `(${unread}) ${TITLE}` : TITLE);

export function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = title;
    return () => {
      document.title = TITLE;
    };
  }, [title]);
}
