import { useSyncExternalStore } from "react";

export interface DeviceStorage<T> {
  read: () => T;
  write: (value: T) => void;
  use: () => T;
}

export interface DeviceStorageOptions<T> {
  key: string;
  fallback: T;
  parse: (raw: string | null) => T;
  serialize?: (value: T) => string;
}

/** Pamięć w `localStorage` z pamięcią podręczną, reakcją na inne karty i bezpiecznym działaniem bez storage. */
export function createDeviceStorage<T>({
  key,
  fallback,
  parse,
  serialize = JSON.stringify,
}: DeviceStorageOptions<T>): DeviceStorage<T> {
  let cached: { raw: string | null; value: T } = { raw: null, value: fallback };
  const listeners = new Set<() => void>();

  // Przeglądarka może blokować pamięć strony; wtedy ustawienia działają do zamknięcia karty.
  function readStorage(): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return cached.raw;
    }
  }

  function read(): T {
    const raw = readStorage();
    if (raw !== cached.raw) cached = { raw, value: parse(raw) };
    return cached.value;
  }

  function write(value: T): void {
    const raw = serialize(value);
    cached = { raw, value };
    try {
      window.localStorage.setItem(key, raw);
    } catch {
      // Zostają w pamięci tej karty
    }
    for (const listener of listeners) listener();
  }

  function subscribe(listener: () => void): () => void {
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === key) listener();
    };
    listeners.add(listener);
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  }

  return {
    read,
    write,
    use: () => useSyncExternalStore(subscribe, read, () => fallback),
  };
}
