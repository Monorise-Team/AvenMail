import {
  DEFAULT_LIST_GROUPING,
  DEFAULT_UNDO_SECONDS,
  LIST_GROUPINGS,
  UNDO_SECONDS,
  type ListGrouping,
  type UndoSeconds,
} from "@aven/client/display";
import { useSyncExternalStore } from "react";

/** Położenie okienka czytania względem listy wiadomości. */
export const READING_PANES = ["right", "bottom", "hidden"] as const;
export type ReadingPane = (typeof READING_PANES)[number];

/** Kiedy otwarta wiadomość zmienia stan na przeczytaną. */
export const MARK_READ_MODES = ["instant", "delayed", "manual"] as const;
export type MarkReadMode = (typeof MARK_READ_MODES)[number];

/** Kogo obejmuje pierwszy przycisk odpowiedzi i klawisz R. */
export const DEFAULT_REPLIES = ["sender", "all"] as const;
export type DefaultReply = (typeof DEFAULT_REPLIES)[number];

/** Układ widoku „Załączniki”: kafelki z miniaturami albo zwarta lista. */
export const FILES_LAYOUTS = ["grid", "list"] as const;
export type FilesLayout = (typeof FILES_LAYOUTS)[number];

/** Ustawienia poczty tej osoby na tym urządzeniu. Nie ma w nich nic ze skrzynki, więc serwer ich nie zna. */
export interface Preferences {
  undoSeconds: UndoSeconds;
  notifications: boolean;
  readingPane: ReadingPane;
  markRead: MarkReadMode;
  defaultReply: DefaultReply;
  groupThreads: boolean;
  listGrouping: ListGrouping;
  /** Ostatnio wybrana lista to „Wszystkie skrzynki”, więc od niej zaczyna się następnym razem. */
  allMailboxes: boolean;
  filesLayout: FilesLayout;
}

const STORAGE_KEY = "avenmail.preferences";
export const DEFAULT_PREFERENCES: Preferences = {
  undoSeconds: DEFAULT_UNDO_SECONDS,
  notifications: false,
  readingPane: "right",
  markRead: "instant",
  defaultReply: "sender",
  groupThreads: true,
  listGrouping: DEFAULT_LIST_GROUPING,
  allMailboxes: false,
  filesLayout: "grid",
};

function oneOf<T>(values: readonly T[], candidate: unknown, fallback: T): T {
  return values.find((value) => value === candidate) ?? fallback;
}

function parse(raw: string | null): Preferences {
  if (!raw) return DEFAULT_PREFERENCES;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return DEFAULT_PREFERENCES;
    const stored = parsed as Partial<Record<keyof Preferences, unknown>>;
    return {
      undoSeconds: oneOf(UNDO_SECONDS, stored.undoSeconds, DEFAULT_PREFERENCES.undoSeconds),
      notifications: stored.notifications === true,
      readingPane: oneOf(READING_PANES, stored.readingPane, DEFAULT_PREFERENCES.readingPane),
      markRead: oneOf(MARK_READ_MODES, stored.markRead, DEFAULT_PREFERENCES.markRead),
      defaultReply: oneOf(DEFAULT_REPLIES, stored.defaultReply, DEFAULT_PREFERENCES.defaultReply),
      groupThreads: typeof stored.groupThreads === "boolean" ? stored.groupThreads : DEFAULT_PREFERENCES.groupThreads,
      listGrouping: oneOf(LIST_GROUPINGS, stored.listGrouping, DEFAULT_PREFERENCES.listGrouping),
      allMailboxes: stored.allMailboxes === true,
      filesLayout: oneOf(FILES_LAYOUTS, stored.filesLayout, DEFAULT_PREFERENCES.filesLayout),
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

/** Przeglądarka może blokować pamięć strony; wtedy ustawienia działają do zamknięcia karty. */
function readStorage(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return cached.raw;
  }
}

let cached: { raw: string | null; value: Preferences } = { raw: null, value: DEFAULT_PREFERENCES };
const listeners = new Set<() => void>();

export function readPreferences(): Preferences {
  const raw = readStorage();
  if (raw !== cached.raw) cached = { raw, value: parse(raw) };
  return cached.value;
}

export function changePreferences(change: Partial<Preferences>): void {
  const next: Partial<Preferences> = {};
  for (const [key, value] of Object.entries(change) as [keyof Preferences, unknown][]) {
    if (value !== undefined) Object.assign(next, { [key]: value });
  }
  const value = { ...readPreferences(), ...next };
  const raw = JSON.stringify(value);
  cached = { raw, value };
  try {
    window.localStorage.setItem(STORAGE_KEY, raw);
  } catch {
    // Zostają w pamięci tej karty
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Zmiana w innej karcie
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export const usePreferences = (): Preferences =>
  useSyncExternalStore(subscribe, readPreferences, () => DEFAULT_PREFERENCES);
