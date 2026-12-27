import type { FolderRole, MessageSummary } from "@aven/contracts";
import { rowSource } from "./all-mailboxes.js";
import { listPerson } from "./format.js";
import { SEARCH_MAX_LENGTH } from "./search.js";
import { groupThreads, type Thread } from "./threads.js";

/** Filtry listy wiadomości i grupowanie wspólne dla przeglądarki, komputera i telefonu. */
export const LIST_FILTERS = ["all", "unread", "starred", "attachments", "read"] as const;
export type ListFilter = (typeof LIST_FILTERS)[number];

export const LIST_FILTER_LABELS: Readonly<Record<ListFilter, string>> = {
  all: "Wszystkie",
  unread: "Nieprzeczytane",
  starred: "Z gwiazdką",
  attachments: "Z załącznikiem",
  read: "Przeczytane",
};

const FILTER_CONDITIONS: Readonly<Record<Exclude<ListFilter, "all">, string>> = {
  unread: "jest:nieprzeczytane",
  starred: "jest:gwiazdka",
  attachments: "ma:załącznik",
  read: "jest:przeczytane",
};

const FILTER_EMPTY_STATES: Readonly<Record<Exclude<ListFilter, "all">, { title: string; description: string }>> = {
  unread: {
    title: "Wszystko przeczytane",
    description: "W tym folderze nie ma nieprzeczytanych wiadomości.",
  },
  starred: {
    title: "Nic nie pasuje",
    description: "W tym folderze nie ma wiadomości z gwiazdką.",
  },
  attachments: {
    title: "Nic nie pasuje",
    description: "W tym folderze nie ma wiadomości z załącznikiem.",
  },
  read: {
    title: "Nic nie pasuje",
    description: "W tym folderze nie ma przeczytanych wiadomości.",
  },
};

export const filterEmptyState = (filter: Exclude<ListFilter, "all">): { title: string; description: string } =>
  FILTER_EMPTY_STATES[filter];

/** Łączy wybrany filtr z wpisanym wyszukiwaniem; warunek idzie pierwszy, żeby nie zgubił się przy przycinaniu. */
export function filteredSearch(filter: ListFilter, search: string | null): string | null {
  const text = search?.trim() || null;
  if (filter === "all") return text ? text.slice(0, SEARCH_MAX_LENGTH).trimEnd() : null;
  const condition = FILTER_CONDITIONS[filter];
  return text ? `${condition} ${text}`.slice(0, SEARCH_MAX_LENGTH).trimEnd() : condition;
}

export const STARRED_FIRST_LABEL = "Z gwiazdką na górze";
/** Zapytanie filtra „Z gwiazdką”, żeby współdzielić pamięć podręczną z tym filtrem. */
export const STARRED_SEARCH: string = filteredSearch("starred", null)!;

export function canShowStarredFirst(
  role: FolderRole | null | undefined,
  filter: ListFilter = "all",
  search?: string | null,
): boolean {
  return role !== "drafts" && role !== "junk" && role !== "trash" && filter === "all" && !search?.trim();
}

/**
 * Dopisuje do listy wiadomości z gwiazdką, których jeszcze na niej nie ma. Odpowiedź z listy i dopisana wiadomość
 * z tej samej rozmowy zostają jednym wierszem na dotychczasowym miejscu, a pozostałe idą na koniec. Rozmowy łączymy
 * tylko w obrębie skrzynki, bo ta sama wiadomość w dwóch skrzynkach ma ten sam `Message-ID`.
 */
export function withStarred(
  rows: readonly Thread[],
  starred: readonly Thread[] | null | undefined,
  threading: boolean,
): readonly Thread[] {
  const listed = new Set(rows.flatMap(({ messages }) => messages.map(({ uid }) => uid)));
  // Zdjęta gwiazdka zostaje w wynikach wyszukiwania do ich odświeżenia, a wiadomość może być na dwóch stronach wyników
  const fromSearch = (starred ?? [])
    .flatMap(({ messages }) => messages)
    .filter(({ flagged, uid }) => flagged && !listed.has(uid));
  const added = [...new Map(fromSearch.map((message) => [message.uid, message])).values()];
  if (added.length === 0) return rows;
  if (!threading) return [...rows, ...added.map((message) => ({ latest: message, messages: [message] }))];

  const byMailbox = new Map<number, MessageSummary[]>();
  for (const message of added) {
    const { mailbox } = rowSource(message.uid);
    byMailbox.set(mailbox, [...(byMailbox.get(mailbox) ?? []), message]);
  }
  /** Rozmowy z dopisaną wiadomością; pozostałe wiersze zostają bez zmian. */
  const extended = new Map<number, Thread>();
  for (const [mailbox, messages] of byMailbox) {
    const own = rows.filter(({ latest }) => rowSource(latest.uid).mailbox === mailbox);
    const fresh = new Set(messages);
    for (const thread of groupThreads([...own.flatMap((row) => row.messages), ...messages])) {
      if (thread.messages.some((message) => fresh.has(message))) {
        for (const { uid } of thread.messages) extended.set(uid, thread);
      }
    }
  }
  return [
    ...new Set([
      ...rows.map((row) => extended.get(row.latest.uid) ?? row),
      ...added.map((message) => extended.get(message.uid)!),
    ]),
  ];
}

export const LIST_GROUPINGS = ["date", "sender", "none"] as const;
export type ListGrouping = (typeof LIST_GROUPINGS)[number];

export const DEFAULT_LIST_GROUPING: ListGrouping = "date";

export function groupingLabel(grouping: ListGrouping, role?: FolderRole | null): string {
  switch (grouping) {
    case "date":
      return "Według daty";
    case "sender":
      return role === "sent" || role === "drafts" ? "Według odbiorcy" : "Według nadawcy";
    case "none":
      return "Bez grup";
  }
}

export interface ThreadGroup {
  readonly id: string;
  readonly title: string;
  readonly threads: readonly Thread[];
  readonly unread: number;
}

const DAY_MS = 86_400_000;
// Sam miesiąc daje mianownik (np. „listopad”), a dzień obok zmieniłby go na dopełniacz.
const monthName = new Intl.DateTimeFormat("pl-PL", { month: "long" });

/** Numer dnia kalendarzowego w strefie lokalnej, odporny na zmianę czasu letniego i zimowego. */
const localDay = (date: Date): number =>
  Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS);

const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

const isThreadUnread = (thread: Thread): boolean => thread.messages.some((item) => !item.seen);
const isThreadStarred = (thread: Thread): boolean => thread.messages.some((item) => item.flagged);

function compareNewestFirst(a: Thread, b: Thread): number {
  const left = Date.parse(a.latest.date);
  const right = Date.parse(b.latest.date);
  const leftInvalid = Number.isNaN(left);
  const rightInvalid = Number.isNaN(right);
  if (leftInvalid && rightInvalid) return 0;
  if (leftInvalid) return 1;
  if (rightInvalid) return -1;
  return right - left;
}

interface DateBucket {
  readonly id: string;
  readonly title: string;
  readonly rank: number;
  readonly monthOrder: number;
}

function dateBucket(
  iso: string,
  today: number,
  thisWeekStart: number,
  lastWeekStart: number,
  nowYear: number,
  nowMonth: number,
): DateBucket {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { id: "no-date", title: "Bez daty", rank: 6, monthOrder: 0 };

  const day = localDay(date);
  if (day >= today) return { id: "today", title: "Dzisiaj", rank: 0, monthOrder: 0 };
  if (day === today - 1) return { id: "yesterday", title: "Wczoraj", rank: 1, monthOrder: 0 };
  if (day >= thisWeekStart) return { id: "this-week", title: "W tym tygodniu", rank: 2, monthOrder: 0 };
  if (day >= lastWeekStart) return { id: "last-week", title: "W zeszłym tygodniu", rank: 3, monthOrder: 0 };

  const year = date.getFullYear();
  const month = date.getMonth();
  if (year === nowYear && month === nowMonth)
    return { id: "this-month", title: "W tym miesiącu", rank: 4, monthOrder: 0 };

  const label = capitalize(monthName.format(new Date(year, month, 15)));
  return {
    id: `month-${year}-${String(month + 1).padStart(2, "0")}`,
    title: year === nowYear ? label : `${label} ${year}`,
    rank: 5,
    monthOrder: -(year * 12 + month),
  };
}

export interface DateGroup<T> {
  readonly id: string;
  readonly title: string;
  readonly items: readonly T[];
}

/** Układa elementy w grupy „Dzisiaj”, „Wczoraj” i dalej aż do miesięcy, od najnowszej. */
export function groupByDate<T>(items: readonly T[], dateOf: (item: T) => string, now = new Date()): DateGroup<T>[] {
  const today = localDay(now);
  const thisWeekStart = today - ((now.getDay() + 6) % 7);
  const lastWeekStart = thisWeekStart - 7;
  const buckets = new Map<string, { meta: DateBucket; items: T[] }>();
  for (const item of items) {
    const meta = dateBucket(dateOf(item), today, thisWeekStart, lastWeekStart, now.getFullYear(), now.getMonth());
    const bucket = buckets.get(meta.id);
    if (bucket) bucket.items.push(item);
    else buckets.set(meta.id, { meta, items: [item] });
  }
  return [...buckets.values()]
    .sort((a, b) => a.meta.rank - b.meta.rank || a.meta.monthOrder - b.meta.monthOrder)
    .map(({ meta, items: own }) => ({ id: meta.id, title: meta.title, items: own }));
}

export interface GroupListOptions {
  readonly starredFirst?: boolean;
  readonly now?: Date;
}

/** Układa wiersze listy w grupy według daty, osoby albo zostawia jedną listę bez nagłówka. */
export function groupList(
  threads: readonly Thread[],
  grouping: ListGrouping,
  role: FolderRole | null | undefined,
  options: GroupListOptions = {},
): ThreadGroup[] {
  if (threads.length === 0) return [];

  let starredGroup: ThreadGroup | null = null;
  let rest: readonly Thread[] = threads;
  if (options.starredFirst) {
    const starred: Thread[] = [];
    const others: Thread[] = [];
    for (const thread of threads) {
      if (isThreadStarred(thread)) starred.push(thread);
      else others.push(thread);
    }
    if (starred.length > 0) {
      starred.sort(compareNewestFirst);
      starredGroup = {
        id: "starred",
        title: "Z gwiazdką",
        threads: starred,
        unread: starred.filter(isThreadUnread).length,
      };
      if (others.length === 0) return [starredGroup];
      rest = others;
    }
  }

  let groups: ThreadGroup[];
  if (grouping === "none") {
    groups = [
      {
        id: "all",
        title: starredGroup ? "Pozostałe" : "",
        threads: [...rest],
        unread: rest.filter(isThreadUnread).length,
      },
    ];
  } else if (grouping === "sender") {
    const byPerson = new Map<string, { id: string; title: string; threads: Thread[]; unread: number }>();
    for (const thread of rest) {
      const person = listPerson(thread.latest, role);
      const key = person.address.trim().toLowerCase();
      let group = byPerson.get(key);
      if (!group) {
        group = { id: `sender:${key}`, title: person.name, threads: [], unread: 0 };
        byPerson.set(key, group);
      }
      group.threads.push(thread);
      if (isThreadUnread(thread)) group.unread += 1;
    }
    groups = [...byPerson.values()];
  } else {
    groups = groupByDate(rest, ({ latest }) => latest.date, options.now ?? new Date()).map(({ id, title, items }) => ({
      id,
      title,
      threads: items,
      unread: items.filter(isThreadUnread).length,
    }));
  }

  return starredGroup ? [starredGroup, ...groups] : groups;
}

/** Wiersze w kolejności na ekranie, z pominięciem zwiniętych grup. */
export function visibleThreads(groups: readonly ThreadGroup[], isCollapsed: (group: ThreadGroup) => boolean): Thread[] {
  return groups.flatMap((group) => (isCollapsed(group) ? [] : group.threads));
}
