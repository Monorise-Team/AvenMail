import { rowSource, type Thread } from "@aven/client/display";

/** Zaznaczone wiersze listy: rozmowy albo pojedyncze wiadomości, tak jak je widać. */
export type SelectedThreads = readonly Thread[];

/** Numery wszystkich wiadomości z zaznaczonych wierszy; na nich działają przyciski. */
export const selectedUids = (threads: SelectedThreads): ReadonlySet<number> =>
  new Set(threads.flatMap((thread) => thread.messages.map((message) => message.uid)));

/** Rozmowa jest zaznaczona także wtedy, gdy w trakcie zaznaczania przyszła do niej nowa wiadomość. */
export const isSelected = (uids: ReadonlySet<number>, thread: Thread): boolean =>
  thread.messages.some((message) => uids.has(message.uid));

/** Zaznacza wiersz albo zdejmuje zaznaczenie. */
export function toggleThread(threads: SelectedThreads, thread: Thread): SelectedThreads {
  const uids = selectedUids([thread]);
  const rest = threads.filter((item) => !isSelected(uids, item));
  return rest.length < threads.length ? rest : [...threads, thread];
}

export interface FlagChoice {
  key: "read" | "unread" | "starred" | "plain";
  label: string;
  flags: { seen?: boolean; flagged?: boolean };
}

/** Oznaczenia, które coś zmienią w zaznaczonych wiadomościach. */
export function flagChoices(threads: SelectedThreads): FlagChoice[] {
  const messages = threads.flatMap((thread) => thread.messages);
  const choices: (FlagChoice & { useful: boolean })[] = [
    { key: "read", label: "Przeczytane", flags: { seen: true }, useful: messages.some(({ seen }) => !seen) },
    { key: "unread", label: "Nieprzeczytane", flags: { seen: false }, useful: messages.some(({ seen }) => seen) },
    {
      key: "starred",
      label: "Z gwiazdką",
      flags: { flagged: true },
      useful: messages.some(({ flagged }) => !flagged),
    },
    { key: "plain", label: "Bez gwiazdki", flags: { flagged: false }, useful: messages.some(({ flagged }) => flagged) },
  ];
  return choices.filter(({ useful }) => useful).map(({ key, label, flags }) => ({ key, label, flags }));
}

/** Identyfikator skrzynki, gdy wszystkie zaznaczone wiersze pochodzą z jednej; w przeciwnym razie `null`. */
export function selectionMailbox(threads: SelectedThreads, accountIds: readonly string[]): string | null {
  let found: string | null = null;
  for (const thread of threads) {
    const id = accountIds[rowSource(thread.latest.uid).mailbox];
    if (!id) return null;
    if (found === null) found = id;
    else if (found !== id) return null;
  }
  return found;
}

/** Dzieli zaznaczone wiersze na te usuwane na stałe i te przenoszone do Kosza. */
export function splitRemoval(
  rows: readonly number[],
  accountIds: readonly string[],
  isPermanent: (accountId: string) => boolean,
): { permanent: number[]; movable: number[] } {
  const permanent: number[] = [];
  const movable: number[] = [];
  for (const row of rows) {
    const accountId = accountIds[rowSource(row).mailbox];
    if (accountId !== undefined && isPermanent(accountId)) permanent.push(row);
    else movable.push(row);
  }
  return { permanent, movable };
}
