/** „Wszystkie skrzynki”: Odebrane kilku skrzynek na jednej liście, od najnowszej wiadomości. */
import type { BatchAction, MailAccount, MessagePage } from "@aven/contracts";
import { changePages } from "./actions.js";
import { errorMessage } from "./errors.js";
import { groupThreads, type Thread } from "./threads.js";

export const ALL_MAILBOXES_LABEL = "Wszystkie skrzynki";
export const ALL_MAILBOXES_SEARCH = "Szukaj we wszystkich skrzynkach";

/** Numer wiadomości (UID) ma 32 bity i jest jedyny tylko w swojej skrzynce. */
const UID_RANGE = 2 ** 32;

/** Numer wiersza listy: miejsce skrzynki i UID w jednej liczbie. Przy jednej skrzynce to po prostu UID. */
export const rowNumber = (mailbox: number, uid: number): number => mailbox * UID_RANGE + uid;

export const rowSource = (row: number): { mailbox: number; uid: number } => ({
  mailbox: Math.floor(row / UID_RANGE),
  uid: row % UID_RANGE,
});

/** Wiersze podzielone na skrzynki, z numerami wiadomości, które zna serwer poczty. */
export function rowsByMailbox(
  rows: readonly number[],
  accountIds: readonly string[],
): { accountId: string; uids: number[] }[] {
  const uids = new Map<string, number[]>();
  for (const row of rows) {
    const source = rowSource(row);
    const accountId = accountIds[source.mailbox];
    if (!accountId) continue;
    const own = uids.get(accountId);
    if (own) own.push(source.uid);
    else uids.set(accountId, [source.uid]);
  }
  return [...uids].map(([accountId, own]) => ({ accountId, uids: own }));
}

const renumber = (thread: Thread, number: (uid: number) => number): Thread => {
  const messages = thread.messages.map((item) => ({ ...item, uid: number(item.uid) }));
  return { latest: messages[thread.messages.indexOf(thread.latest)] ?? thread.latest, messages };
};

/** Rozmowa z listy z numerami wiadomości z jej skrzynki. */
export const threadInMailbox = (thread: Thread): Thread =>
  thread.latest.uid < UID_RANGE ? thread : renumber(thread, (row) => rowSource(row).uid);

/** To, co ze strony wiadomości albo spisu plików potrzebne jest do pobierania kolejnych. */
type AnyPage = Pick<MessagePage, "page" | "pageSize" | "total">;

/** Strona jednej skrzynki albo powód, dla którego jej nie ma. */
export interface MailboxPart<P extends AnyPage = MessagePage> {
  accountId: string;
  page: P | null;
  error: string | null;
}

/** Jedna strona wspólnej listy: po stronie z każdej skrzynki, która ma jeszcze wiadomości. */
export interface MailboxesPage<P extends AnyPage = MessagePage> {
  parts: readonly MailboxPart<P>[];
}

export interface MailboxesPageParam {
  page: number;
  accountIds: readonly string[];
}

export const hasMorePages = <P extends AnyPage>(page: P | null | undefined): page is P =>
  Boolean(page && page.page * page.pageSize < page.total);

/** Następna strona obejmuje już tylko skrzynki, w których zostały starsze wiadomości. */
export function nextMailboxesPage<P extends AnyPage>({ parts }: MailboxesPage<P>): MailboxesPageParam | undefined {
  const left = parts.filter(({ page }) => hasMorePages(page));
  return left.length
    ? { page: left[0]!.page!.page + 1, accountIds: left.map(({ accountId }) => accountId) }
    : undefined;
}

/**
 * Pobiera jedną stronę ze wszystkich skrzynek naraz. Błąd pojedynczej skrzynki trafia do jej części,
 * a wyjątek leci dopiero wtedy, gdy nie odpowiedziała żadna.
 */
export async function loadMailboxesPage<P extends AnyPage>(
  param: MailboxesPageParam,
  load: (accountId: string, page: number) => Promise<P>,
  describe: (error: unknown) => string = errorMessage,
): Promise<MailboxesPage<P>> {
  const errors: unknown[] = [];
  const parts = await Promise.all(
    param.accountIds.map(async (accountId): Promise<MailboxPart<P>> => {
      try {
        return { accountId, page: await load(accountId, param.page), error: null };
      } catch (error) {
        errors.push(error);
        return { accountId, page: null, error: describe(error) };
      }
    }),
  );
  if (errors.length > 0 && errors.length === parts.length) throw errors[0];
  return { parts };
}

const timeOf = (date: string): number => Date.parse(date) || 0;

export interface MergedMailboxes {
  threads: Thread[];
  total: number;
  /** Skrzynki, których wiadomości nie udało się pobrać. */
  failed: { accountId: string; error: string }[];
}

/**
 * Łączy pobrane strony w jedną listę. Rozmowy powstają w obrębie skrzynki, bo ta sama wiadomość w dwóch skrzynkach to
 * dwie różne wiadomości. Starsze od granicy, do której sięga każda skrzynka z dalszym ciągiem, czekają na „Pokaż
 * starsze”: inaczej nowe wiersze wskakiwałyby w środek przeczytanej już listy.
 */
export function mergeMailboxes(
  pages: readonly MailboxesPage[],
  accountIds: readonly string[],
  threading: boolean,
): MergedMailboxes {
  const threads: Thread[] = [];
  const failed: MergedMailboxes["failed"] = [];
  let total = 0;
  let horizon = -Infinity;
  accountIds.forEach((accountId, mailbox) => {
    const parts = pages.flatMap((page) => page.parts.filter((part) => part.accountId === accountId));
    const messages = parts
      .flatMap(({ page }) => page?.messages ?? [])
      .map((item) => ({ ...item, uid: rowNumber(mailbox, item.uid) }));
    threads.push(
      ...(threading ? groupThreads(messages) : messages.map((item) => ({ latest: item, messages: [item] }))),
    );
    total += parts[0]?.page?.total ?? 0;
    const last = parts.at(-1);
    if (last?.error) failed.push({ accountId, error: last.error });
    if (hasMorePages(last?.page) && messages.length) {
      horizon = Math.max(
        horizon,
        messages.reduce((oldest, { date }) => Math.min(oldest, timeOf(date)), Infinity),
      );
    }
  });
  return {
    threads: threads
      .filter(({ latest }) => timeOf(latest.date) >= horizon)
      .sort((a, b) => timeOf(b.latest.date) - timeOf(a.latest.date)),
    total,
    failed,
  };
}

/** Wspólna lista po działaniu na wiadomościach jednej skrzynki, zanim odpowie serwer poczty (jak `changePages`). */
export function changeMailboxes(
  pages: readonly MailboxesPage[],
  accountId: string,
  uids: ReadonlySet<number>,
  action: BatchAction,
): MailboxesPage[] {
  const own = pages.flatMap(({ parts }) =>
    parts.flatMap((part) => (part.accountId === accountId && part.page ? [part.page] : [])),
  );
  const changed = new Map(changePages(own, uids, action).map((page, index) => [own[index], page]));
  return pages.map(({ parts }) => ({
    parts: parts.map((part) => {
      const page = part.page && changed.get(part.page);
      return page ? { ...part, page } : part;
    }),
  }));
}

/** Krótkie nazwy skrzynek przy wiadomościach: „biuro”, a gdy takich jest więcej, cały adres. */
export function mailboxNames(accounts: readonly Pick<MailAccount, "id" | "email">[]): ReadonlyMap<string, string> {
  const local = ({ email }: Pick<MailAccount, "email">) => email.split("@")[0]!.toLowerCase();
  return new Map(
    accounts.map((account) => [
      account.id,
      accounts.some((other) => other.id !== account.id && local(other) === local(account))
        ? account.email
        : account.email.split("@")[0]!,
    ]),
  );
}
