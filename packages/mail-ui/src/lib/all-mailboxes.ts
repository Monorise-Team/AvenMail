import { ApiError, type AvenClient } from "@aven/client";
import {
  errorMessage,
  nextMailboxesPage,
  type MailboxesPage,
  type MailboxesPageParam,
  type MailboxPart,
} from "@aven/client/display";
import { infiniteQueryOptions, type QueryClient } from "@tanstack/react-query";

const PAGE_SIZE = 50;
/** W kluczu zapytania stoi tam, gdzie zwykle identyfikator skrzynki. */
export const ALL_MAILBOXES = "all";
/** Każda skrzynka ma folder o tej nazwie (RFC 9051). */
export const INBOX_PATH = "INBOX";

export const allMailboxesKey = (accountIds: readonly string[], search: string | null) =>
  ["messages", ALL_MAILBOXES, INBOX_PATH, accountIds, ...(search ? ["search", search] : [])] as const;

/** Odebrane wszystkich skrzynek naraz. Skrzynka, która nie odpowiada, nie zabiera z ekranu pozostałych. */
export const allMailboxesQuery = (
  client: AvenClient,
  queryClient: QueryClient,
  accountIds: readonly string[],
  search: string | null,
) =>
  infiniteQueryOptions({
    queryKey: allMailboxesKey(accountIds, search),
    queryFn: async ({ pageParam }): Promise<MailboxesPage> => {
      const errors: unknown[] = [];
      const parts = await Promise.all(
        pageParam.accountIds.map(async (accountId): Promise<MailboxPart> => {
          try {
            // Po odrzuconym haśle nie pytamy dalej sami, jak przy folderach (`foldersQuery`)
            const refused = queryClient.getQueryState(["folders", accountId])?.error;
            if (refused instanceof ApiError && refused.code === "MAIL_AUTH_FAILED") throw refused;
            const page = search
              ? await client.mail.search(accountId, INBOX_PATH, search, pageParam.page, PAGE_SIZE)
              : await client.mail.messages(accountId, INBOX_PATH, pageParam.page, PAGE_SIZE);
            return { accountId, page, error: null };
          } catch (error) {
            errors.push(error);
            return { accountId, page: null, error: errorMessage(error) };
          }
        }),
      );
      if (errors.length === parts.length) throw errors[0];
      return { parts };
    },
    initialPageParam: { page: 1, accountIds } as MailboxesPageParam,
    getNextPageParam: nextMailboxesPage,
  });
