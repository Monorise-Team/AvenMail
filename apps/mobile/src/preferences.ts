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

/** Ustawienia aplikacji na urządzeniu; nie trafiają tu wiadomości, foldery ani adresy (ADR-0124). */
export interface MailPreferences {
  readonly groupThreads: boolean;
  /** Ile sekund wiadomość czeka po „Wyślij” na „Cofnij”; 0 wysyła od razu. */
  readonly undoSeconds: UndoSeconds;
  readonly listGrouping: ListGrouping;
  /** Wyświetla rozmowy z gwiazdką w pierwszej grupie listy wiadomości. */
  readonly starredFirst: boolean;
  /** Ostatnio wybrana lista to „Wszystkie skrzynki”, więc od niej zaczyna się następnym razem. */
  readonly allMailboxes: boolean;
  /** Układ widoku „Załączniki”: kafelki z miniaturami albo lista. */
  readonly filesLayout: FilesLayout;
}

export const DEFAULT_PREFERENCES: MailPreferences = {
  groupThreads: true,
  undoSeconds: DEFAULT_UNDO_SECONDS,
  listGrouping: DEFAULT_LIST_GROUPING,
  starredFirst: false,
  allMailboxes: false,
  filesLayout: DEFAULT_FILES_LAYOUT,
};

export interface PreferencesStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export interface PreferencesStore {
  read: () => MailPreferences;
  write: (preferences: MailPreferences) => void;
}

/** Zwraca domyślne ustawienia, gdy zapisany wpis jest pusty albo uszkodzony. */
export function parsePreferences(raw: string | null | undefined): MailPreferences {
  if (!raw) return DEFAULT_PREFERENCES;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return DEFAULT_PREFERENCES;
    const stored = parsed as Partial<Record<keyof MailPreferences, unknown>>;
    return {
      groupThreads: typeof stored.groupThreads === "boolean" ? stored.groupThreads : DEFAULT_PREFERENCES.groupThreads,
      undoSeconds: UNDO_SECONDS.find((value) => value === stored.undoSeconds) ?? DEFAULT_PREFERENCES.undoSeconds,
      listGrouping: LIST_GROUPINGS.find((value) => value === stored.listGrouping) ?? DEFAULT_PREFERENCES.listGrouping,
      starredFirst: stored.starredFirst === true,
      allMailboxes: stored.allMailboxes === true,
      filesLayout: FILES_LAYOUTS.find((value) => value === stored.filesLayout) ?? DEFAULT_PREFERENCES.filesLayout,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function createPreferencesStore(key: string, storage: PreferencesStorage): PreferencesStore {
  return {
    read() {
      try {
        return parsePreferences(storage.getItem(key));
      } catch {
        // Nieczytelny wpis, np. po odtworzeniu telefonu z kopii: zostają ustawienia domyślne
        return DEFAULT_PREFERENCES;
      }
    },
    write({ groupThreads, undoSeconds, listGrouping, starredFirst, allMailboxes, filesLayout }) {
      try {
        storage.setItem(
          key,
          JSON.stringify({ groupThreads, undoSeconds, listGrouping, starredFirst, allMailboxes, filesLayout }),
        );
      } catch {
        // Zmiana działa do zamknięcia aplikacji, tylko się nie zapamięta
      }
    },
  };
}
