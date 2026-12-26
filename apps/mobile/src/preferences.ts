/** Ustawienia aplikacji na urządzeniu; nie trafiają tu wiadomości, foldery ani adresy (ADR-0124). */
export interface MailPreferences {
  readonly groupThreads: boolean;
}

export const DEFAULT_PREFERENCES: MailPreferences = {
  groupThreads: true,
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
    write(preferences) {
      try {
        storage.setItem(key, JSON.stringify({ groupThreads: preferences.groupThreads }));
      } catch {
        // Zmiana działa do zamknięcia aplikacji, tylko się nie zapamięta
      }
    },
  };
}
