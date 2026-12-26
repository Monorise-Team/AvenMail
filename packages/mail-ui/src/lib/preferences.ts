import { useSyncExternalStore } from "react";

/** Ile sekund wiadomość czeka na „Cofnij”; 0 wysyła od razu. */
export const UNDO_SECONDS = [0, 5, 10, 20, 30] as const;
export type UndoSeconds = (typeof UNDO_SECONDS)[number];

/** Ustawienia poczty tej osoby na tym urządzeniu. Nie ma w nich nic ze skrzynki, więc serwer ich nie zna. */
export interface Preferences {
  undoSeconds: UndoSeconds;
  notifications: boolean;
}

const STORAGE_KEY = "avenmail.preferences";
const DEFAULTS: Preferences = { undoSeconds: 5, notifications: false };

function parse(raw: string | null): Preferences {
  if (!raw) return DEFAULTS;
  try {
    const stored = JSON.parse(raw) as Partial<Record<keyof Preferences, unknown>> | null;
    return {
      undoSeconds: UNDO_SECONDS.find((seconds) => seconds === stored?.undoSeconds) ?? DEFAULTS.undoSeconds,
      notifications: stored?.notifications === true,
    };
  } catch {
    return DEFAULTS;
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

let cached: { raw: string | null; value: Preferences } = { raw: null, value: DEFAULTS };
const listeners = new Set<() => void>();

export function readPreferences(): Preferences {
  const raw = readStorage();
  if (raw !== cached.raw) cached = { raw, value: parse(raw) };
  return cached.value;
}

export function changePreferences(change: Partial<Preferences>): void {
  const value = { ...readPreferences(), ...change };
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

export const usePreferences = (): Preferences => useSyncExternalStore(subscribe, readPreferences, () => DEFAULTS);
