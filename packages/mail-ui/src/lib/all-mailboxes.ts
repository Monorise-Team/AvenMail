import { ApiError, type AvenClient } from "@aven/client";
import {
  loadMailboxesPage,
  nextMailboxesPage,
  type MailboxesPage,
  type MailboxesPageParam,
} from "@aven/client/display";
import { infiniteQueryOptions, type QueryClient } from "@tanstack/react-query";

const PAGE_SIZE = 50;
/** W kluczu zapytania stoi tam, gdzie zwykle identyfikator skrzynki. */
export const ALL_MAILBOXES = "all";
/** Każda skrzynka ma folder o tej nazwie (RFC 9051). */
export const INBOX_PATH = "INBOX";

export const allMailboxesKey = (accountIds: readonly string[], search: string | null) =>
  ["messages", ALL_MAILBOXES, INBOX_PATH, accountIds, ...(search ? ["search", search] : [])] as const;

/** Po odrzuconym haśle nie pytamy dalej sami, jak przy folderach (`foldersQuery`). */
export function assertNotRefused(queryClient: QueryClient, accountId: string): void {
  const refused = queryClient.getQueryState(["folders", accountId])?.error;
  if (refused instanceof ApiError && refused.code === "MAIL_AUTH_FAILED") throw refused;
}

/** Odebrane wszystkich skrzynek naraz. Skrzynka, która nie odpowiada, nie zabiera z ekranu pozostałych. */
export const allMailboxesQuery = (
  client: AvenClient,
  queryClient: QueryClient,
  accountIds: readonly string[],
  search: string | null,
) =>
  infiniteQueryOptions({
    queryKey: allMailboxesKey(accountIds, search),
    queryFn: ({ pageParam }): Promise<MailboxesPage> =>
      loadMailboxesPage(pageParam, (accountId, page) => {
        assertNotRefused(queryClient, accountId);
        return search
          ? client.mail.search(accountId, INBOX_PATH, search, page, PAGE_SIZE)
          : client.mail.messages(accountId, INBOX_PATH, page, PAGE_SIZE);
      }),
    initialPageParam: { page: 1, accountIds } as MailboxesPageParam,
    getNextPageParam: nextMailboxesPage,
  });
