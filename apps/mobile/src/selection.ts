import type { Thread } from "@aven/client/display";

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
