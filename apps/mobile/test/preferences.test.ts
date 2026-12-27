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
  it("zwraca domyślne ustawienia przy braku wpisu albo uszkodzonej wartości", () => {
    expect(parsePreferences(null)).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences("")).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences("{nie-json")).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences("[]")).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences('"true"')).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences('{"groupThreads":"yes"}')).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences('{"undoSeconds":7}')).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences('{"listGrouping":"subject"}')).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences('{"starredFirst":"yes"}')).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences('{"allMailboxes":"yes"}')).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences('{"filesLayout":"cards"}')).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences("{}")).toEqual(DEFAULT_PREFERENCES);
  });

  it("odczytuje każde ustawienie osobno, więc wpis ze starszej wersji nadal działa", () => {
    expect(parsePreferences('{"groupThreads":false}')).toEqual({ ...DEFAULT_PREFERENCES, groupThreads: false });
    expect(parsePreferences('{"undoSeconds":0}')).toEqual({ ...DEFAULT_PREFERENCES, undoSeconds: 0 });
    expect(parsePreferences('{"listGrouping":"sender"}')).toEqual({ ...DEFAULT_PREFERENCES, listGrouping: "sender" });
    expect(parsePreferences('{"listGrouping":"none"}')).toEqual({ ...DEFAULT_PREFERENCES, listGrouping: "none" });
    expect(parsePreferences('{"starredFirst":true}')).toEqual({ ...DEFAULT_PREFERENCES, starredFirst: true });
    expect(parsePreferences('{"allMailboxes":true}')).toEqual({ ...DEFAULT_PREFERENCES, allMailboxes: true });
    expect(parsePreferences('{"filesLayout":"list"}')).toEqual({ ...DEFAULT_PREFERENCES, filesLayout: "list" });
    expect(parsePreferences('{"filesLayout":"grid"}')).toEqual({ ...DEFAULT_PREFERENCES, filesLayout: "grid" });
    expect(parsePreferences('{"groupThreads":false,"undoSeconds":10,"listGrouping":"date"}')).toEqual({
      groupThreads: false,
      undoSeconds: 10,
      listGrouping: "date",
      starredFirst: false,
      allMailboxes: false,
      filesLayout: "grid",
    });
  });

  it("zapisuje wyłącznie ustawienia i toleruje błędy pamięci urządzenia", () => {
    const storage = memoryStorage();
    const store = createPreferencesStore("test.prefs", storage);
    expect(store.read()).toEqual(DEFAULT_PREFERENCES);

    store.write({
      groupThreads: false,
      undoSeconds: 30,
      listGrouping: "sender",
      starredFirst: true,
      allMailboxes: true,
      filesLayout: "list",
    });
    expect(storage.data.get("test.prefs")).toBe(
      '{"groupThreads":false,"undoSeconds":30,"listGrouping":"sender","starredFirst":true,"allMailboxes":true,"filesLayout":"list"}',
    );
    expect(store.read()).toEqual({
      groupThreads: false,
      undoSeconds: 30,
      listGrouping: "sender",
      starredFirst: true,
      allMailboxes: true,
      filesLayout: "list",
    });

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
    expect(() => brokenStore.write(DEFAULT_PREFERENCES)).not.toThrow();
  });
});
