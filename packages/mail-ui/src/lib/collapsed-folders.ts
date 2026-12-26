import { useSyncExternalStore } from "react";

const STORAGE_KEY = "avenmail.folders.collapsed";
/** Usunięte foldery zostają na liście, więc najstarsze wpisy z czasem odpadają. */
const MOST_REMEMBERED = 500;

/** Skrót zamiast nazwy, bo nazwa folderu, np. nazwisko klienta, nie powinna zostać na wspólnym komputerze. */
function keyOf(accountId: string, path: string): string {
  let hash = 0x811c9dc5;
  for (const char of `${accountId}\0${path}`) hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193);
  return (hash >>> 0).toString(36);
}

const NOTHING: ReadonlySet<string> = new Set();
let cached: { raw: string | null; value: ReadonlySet<string> } = { raw: null, value: NOTHING };
const listeners = new Set<() => void>();

function parse(raw: string | null): ReadonlySet<string> {
  try {
    const stored: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(stored) ? new Set(stored.filter((key) => typeof key === "string")) : NOTHING;
  } catch {
    return NOTHING;
  }
}

function read(): ReadonlySet<string> {
  let raw = cached.raw;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    // Zablokowana pamięć strony: zwinięte foldery pamięta tylko ta karta
  }
  if (raw !== cached.raw) cached = { raw, value: parse(raw) };
  return cached.value;
}

function toggle(key: string): void {
  const next = new Set(read());
  if (!next.delete(key)) next.add(key);
  const value = [...next].slice(-MOST_REMEMBERED);
  const raw = JSON.stringify(value);
  cached = { raw, value: new Set(value) };
  try {
    window.localStorage.setItem(STORAGE_KEY, raw);
  } catch {
    // Zostaje w pamięci tej karty
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** Foldery skrzynki zwinięte przez osobę w tej przeglądarce. */
export function useCollapsedFolders(accountId: string): {
  isCollapsed: (path: string) => boolean;
  toggle: (path: string) => void;
} {
  const collapsed = useSyncExternalStore(subscribe, read, () => NOTHING);
  return {
    isCollapsed: (path) => collapsed.has(keyOf(accountId, path)),
    toggle: (path) => toggle(keyOf(accountId, path)),
  };
}
