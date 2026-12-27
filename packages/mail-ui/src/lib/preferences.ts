import {
  DEFAULT_FILES_LAYOUT,
  DEFAULT_LIST_GROUPING,
  DEFAULT_UNDO_SECONDS,
  FILES_LAYOUTS,
  LIST_GROUPINGS,
  UNDO_SECONDS,
  type FilesLayout,
  type ListGrouping,
  type UndoSeconds,
} from "@aven/client/display";
import { createDeviceStorage } from "./device-storage.js";

/** Położenie okienka czytania względem listy wiadomości. */
export const READING_PANES = ["right", "bottom", "hidden"] as const;
export type ReadingPane = (typeof READING_PANES)[number];

/** Kiedy otwarta wiadomość zmienia stan na przeczytaną. */
export const MARK_READ_MODES = ["instant", "delayed", "manual"] as const;
export type MarkReadMode = (typeof MARK_READ_MODES)[number];

/** Kogo obejmuje pierwszy przycisk odpowiedzi i klawisz R. */
export const DEFAULT_REPLIES = ["sender", "all"] as const;
export type DefaultReply = (typeof DEFAULT_REPLIES)[number];

export { FILES_LAYOUTS, type FilesLayout };

/** Ustawienia poczty tej osoby na tym urządzeniu. Nie ma w nich nic ze skrzynki, więc serwer ich nie zna. */
export interface Preferences {
  undoSeconds: UndoSeconds;
  notifications: boolean;
  readingPane: ReadingPane;
  markRead: MarkReadMode;
  defaultReply: DefaultReply;
  groupThreads: boolean;
  listGrouping: ListGrouping;
  /** Wyświetla rozmowy z gwiazdką w pierwszej grupie listy wiadomości. */
  starredFirst: boolean;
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
  starredFirst: false,
  allMailboxes: false,
  filesLayout: DEFAULT_FILES_LAYOUT,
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
      starredFirst: stored.starredFirst === true,
      allMailboxes: stored.allMailboxes === true,
      filesLayout: oneOf(FILES_LAYOUTS, stored.filesLayout, DEFAULT_PREFERENCES.filesLayout),
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

const store = createDeviceStorage<Preferences>({
  key: STORAGE_KEY,
  fallback: DEFAULT_PREFERENCES,
  parse,
});

export const readPreferences: () => Preferences = store.read;

export function changePreferences(change: Partial<Preferences>): void {
  const next: Partial<Preferences> = {};
  for (const [key, value] of Object.entries(change) as [keyof Preferences, unknown][]) {
    if (value !== undefined) Object.assign(next, { [key]: value });
  }
  store.write({ ...readPreferences(), ...next });
}

export const usePreferences: () => Preferences = store.use;
