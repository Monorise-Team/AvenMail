import { describe, expect, it } from "vitest";
import {
  createPreferencesStore,
  DEFAULT_PREFERENCES,
  parsePreferences,
  type PreferencesStorage,
} from "../src/preferences";

function memoryStorage(initial?: Record<string, string>): PreferencesStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial ?? {}));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

describe("ustawienia poczty na telefonie", () => {
  it("zwraca domyślne grupowanie przy braku wpisu albo uszkodzonej wartości", () => {
    expect(parsePreferences(null)).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences("")).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences("{nie-json")).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences("[]")).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences('"true"')).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences('{"groupThreads":"yes"}')).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences("{}")).toEqual(DEFAULT_PREFERENCES);
  });

  it("odczytuje poprawne wartości boolean", () => {
    expect(parsePreferences('{"groupThreads":false}')).toEqual({ groupThreads: false });
    expect(parsePreferences('{"groupThreads":true}')).toEqual({ groupThreads: true });
  });

  it("zapisuje wyłącznie flagę groupThreads i toleruje błędy pamięci urządzenia", () => {
    const storage = memoryStorage();
    const store = createPreferencesStore("test.prefs", storage);
    expect(store.read()).toEqual({ groupThreads: true });

    store.write({ groupThreads: false });
    expect(storage.data.get("test.prefs")).toBe('{"groupThreads":false}');
    expect(store.read()).toEqual({ groupThreads: false });

    const broken: PreferencesStorage = {
      getItem: () => {
        throw new Error("boom");
      },
      setItem: () => {
        throw new Error("boom");
      },
    };
    const brokenStore = createPreferencesStore("test.prefs", broken);
    expect(brokenStore.read()).toEqual(DEFAULT_PREFERENCES);
    expect(() => brokenStore.write({ groupThreads: false })).not.toThrow();
  });
});
