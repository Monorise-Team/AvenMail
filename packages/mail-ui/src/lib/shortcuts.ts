import { FILES_LABEL, FOLDER_NAMES, NEWSLETTERS_LABEL } from "@aven/client/display";
import {
  formatShortcut,
  isValidShortcut,
  normalizeShortcut,
  validateShortcut,
  type ExistingShortcutEntry,
  type ShortcutHelpCategory,
} from "@monorise-team/ui";
import type { Platform } from "./context.js";
import { createDeviceStorage } from "./device-storage.js";
import { APPEARANCE_SECTION } from "./views.js";

export const SHORTCUT_CATEGORIES = ["Poczta", "Przechodzenie", "Zaznaczone albo otwarta wiadomość"] as const;
export type ShortcutCategory = (typeof SHORTCUT_CATEGORIES)[number];

export interface ShortcutAction<Id extends string = string> {
  readonly id: Id;
  readonly label: string;
  readonly category: ShortcutCategory;
  readonly defaultShortcut: string;
}

/** Jeden katalog działań, których klawisze można zmieniać, wyłączać albo przywracać. */
export const SHORTCUT_ACTIONS = [
  { id: "compose", label: "Nowa wiadomość", category: "Poczta", defaultShortcut: "c" },
  { id: "search", label: "Szukaj w folderze", category: "Poczta", defaultShortcut: "/" },
  { id: "next", label: "Następna wiadomość", category: "Poczta", defaultShortcut: "j" },
  { id: "previous", label: "Poprzednia wiadomość", category: "Poczta", defaultShortcut: "k" },
  { id: "goInbox", label: FOLDER_NAMES.inbox, category: "Przechodzenie", defaultShortcut: "g i" },
  { id: "goSent", label: FOLDER_NAMES.sent, category: "Przechodzenie", defaultShortcut: "g t" },
  { id: "goDrafts", label: FOLDER_NAMES.drafts, category: "Przechodzenie", defaultShortcut: "g d" },
  { id: "goArchive", label: FOLDER_NAMES.archive, category: "Przechodzenie", defaultShortcut: "g e" },
  { id: "goFiles", label: FILES_LABEL, category: "Przechodzenie", defaultShortcut: "g a" },
  { id: "goNewsletters", label: NEWSLETTERS_LABEL, category: "Przechodzenie", defaultShortcut: "g n" },
  { id: "archive", label: "Archiwizuj", category: "Zaznaczone albo otwarta wiadomość", defaultShortcut: "e" },
  { id: "move", label: "Przenieś do folderu", category: "Zaznaczone albo otwarta wiadomość", defaultShortcut: "v" },
  { id: "remove", label: "Usuń", category: "Zaznaczone albo otwarta wiadomość", defaultShortcut: "#" },
  { id: "junk", label: "Oznacz jako spam", category: "Zaznaczone albo otwarta wiadomość", defaultShortcut: "!" },
  { id: "star", label: "Gwiazdka", category: "Zaznaczone albo otwarta wiadomość", defaultShortcut: "s" },
  {
    id: "seen",
    label: "Przeczytana albo nieprzeczytana",
    category: "Zaznaczone albo otwarta wiadomość",
    defaultShortcut: "u",
  },
  { id: "reply", label: "Odpowiedz", category: "Zaznaczone albo otwarta wiadomość", defaultShortcut: "r" },
  {
    id: "replyAll",
    label: "Odpowiedz wszystkim",
    category: "Zaznaczone albo otwarta wiadomość",
    defaultShortcut: "a",
  },
  { id: "forward", label: "Przekaż dalej", category: "Zaznaczone albo otwarta wiadomość", defaultShortcut: "f" },
  { id: "select", label: "Zaznacz wiadomość", category: "Zaznaczone albo otwarta wiadomość", defaultShortcut: "x" },
] as const satisfies readonly ShortcutAction[];

export type ShortcutActionId = (typeof SHORTCUT_ACTIONS)[number]["id"];
export type ShortcutKeys = Readonly<Record<ShortcutActionId, string>>;

/** Stałe skróty „Ustawień”, wspólne dla wszystkich aplikacji Monorise. */
export const FIXED_SHORTCUTS = {
  settings: "g o",
  appearance: "g w",
} as const;

const FIXED_CONFLICTS: readonly ExistingShortcutEntry[] = [
  { id: "fixed:settings", shortcut: FIXED_SHORTCUTS.settings, label: "Ustawienia" },
  { id: "fixed:appearance", shortcut: FIXED_SHORTCUTS.appearance, label: APPEARANCE_SECTION.label },
];

const RESERVED_SHORTCUTS: readonly string[] = [
  "?",
  "mod+k",
  "mod+p",
  "mod+enter",
  "mod+shift+enter",
  "enter",
  "shift+enter",
  "space",
  "shift+space",
  "arrowup",
  "arrowdown",
  "arrowleft",
  "arrowright",
  "home",
  "end",
  "pageup",
  "pagedown",
  "backspace",
  "delete",
  "f1",
  "f5",
  "f11",
  "f12",
  "mod+t",
  "mod+n",
  "mod+r",
  "mod+l",
  "mod+f",
  "mod+s",
  "mod+o",
  "mod+d",
  "mod+j",
  "mod+u",
  "mod+shift+t",
  "mod+shift+n",
  "mod+shift+r",
  "mod+shift+w",
];

export const DEFAULT_SHORTCUT_KEYS: ShortcutKeys = Object.fromEntries(
  SHORTCUT_ACTIONS.map((action) => [action.id, action.defaultShortcut]),
) as ShortcutKeys;

export const EMPTY_SHORTCUT_KEYS: ShortcutKeys = Object.fromEntries(
  SHORTCUT_ACTIONS.map((action) => [action.id, ""]),
) as ShortcutKeys;

const STORAGE_KEY = "avenmail.shortcuts";
const RESERVED_MESSAGE = "Ten klawisz ma stałe działanie i nie można go zmienić.";

/** Sformatowany skrót do dymków i menu; wyłączony skrót nie pokazuje niczego zamiast `-`. */
export const shortcutHint = (shortcut: string): string | undefined => (shortcut ? formatShortcut(shortcut) : undefined);

function existingEntries(keys: ShortcutKeys): ExistingShortcutEntry[] {
  return [
    ...SHORTCUT_ACTIONS.map((action) => ({ id: action.id, shortcut: keys[action.id], label: action.label })),
    ...FIXED_CONFLICTS,
  ];
}

/** Wylicza skuteczny zestaw klawiszy: własne wybory wygrywają, a kolidujące domyślne się wyłączają. */
export function resolveShortcuts(own: Readonly<Record<string, unknown>> = {}): ShortcutKeys {
  const acceptedOwn = new Map<ShortcutActionId, string>();
  const taken: ExistingShortcutEntry[] = [...FIXED_CONFLICTS];

  for (const action of SHORTCUT_ACTIONS) {
    if (!Object.hasOwn(own, action.id)) continue;
    const raw = own[action.id];
    if (typeof raw !== "string") continue;
    if (raw === "") {
      acceptedOwn.set(action.id, "");
      continue;
    }
    if (!isValidShortcut(raw)) continue;
    if (validateShortcut(raw, taken, { reserved: RESERVED_SHORTCUTS }) !== null) continue;
    const normalized = normalizeShortcut(raw);
    acceptedOwn.set(action.id, normalized);
    taken.push({ id: action.id, shortcut: normalized, label: action.label });
  }

  const resolved: Record<string, string> = {};
  for (const action of SHORTCUT_ACTIONS) {
    if (acceptedOwn.has(action.id)) {
      resolved[action.id] = acceptedOwn.get(action.id)!;
      continue;
    }
    if (validateShortcut(action.defaultShortcut, taken, { reserved: RESERVED_SHORTCUTS }) === null) {
      const normalized = normalizeShortcut(action.defaultShortcut);
      resolved[action.id] = normalized;
      taken.push({ id: action.id, shortcut: normalized, label: action.label });
    } else {
      resolved[action.id] = "";
    }
  }
  return resolved as ShortcutKeys;
}

/** Powód, dla którego skrótu nie można przypisać do działania, albo `null`, gdy jest poprawny. */
export function shortcutProblem(id: ShortcutActionId, shortcut: string, keys: ShortcutKeys): string | null {
  if (shortcut === "") return null;
  if (!isValidShortcut(shortcut)) return "Nieprawidłowy skrót.";
  const issue = validateShortcut(shortcut, existingEntries(keys), {
    currentId: id,
    reserved: RESERVED_SHORTCUTS,
  });
  if (!issue) return null;
  if (issue.type === "conflict") return `Ten klawisz ma już „${issue.conflictLabel}”.`;
  if (issue.type === "reserved") return RESERVED_MESSAGE;
  return "Nieprawidłowy skrót.";
}

/** Ściąga pod klawiszem `?`, składana z katalogu i stałych skrótów; wyłączone działania nie są pokazane. */
export function shortcutsFor(
  platform: Platform,
  keys: ShortcutKeys = DEFAULT_SHORTCUT_KEYS,
): readonly ShortcutHelpCategory[] {
  const catalogItems = (category: ShortcutCategory) =>
    SHORTCUT_ACTIONS.filter((action) => action.category === category && keys[action.id] !== "").map((action) => ({
      id: action.id,
      label: action.label,
      shortcut: keys[action.id],
    }));

  const categories: ShortcutHelpCategory[] = [
    {
      category: "Poczta",
      items: [
        { label: "Paleta poleceń", shortcut: "mod+k" },
        ...catalogItems("Poczta"),
        { label: "Odznacz albo zamknij wiadomość", shortcut: "escape" },
      ],
    },
    {
      category: "Przechodzenie",
      items: catalogItems("Przechodzenie"),
    },
    {
      category: "Zaznaczone albo otwarta wiadomość",
      items: [
        ...catalogItems("Zaznaczone albo otwarta wiadomość"),
        { label: "Zaznacz całą listę", shortcut: "mod+a" },
        ...(platform === "web" ? [{ label: "Drukuj wiadomość", shortcut: "mod+p" }] : []),
      ],
    },
    {
      category: "Pisanie",
      items: [
        { label: "Wyślij", shortcut: "mod+enter" },
        { label: "Wyślij i archiwizuj", shortcut: "mod+shift+enter" },
      ],
    },
    {
      category: "Aplikacja",
      items: [
        { label: "Ustawienia", shortcut: FIXED_SHORTCUTS.settings },
        { label: APPEARANCE_SECTION.label, shortcut: FIXED_SHORTCUTS.appearance },
        { label: "Skróty klawiszowe", shortcut: "?" },
      ],
    },
  ];
  return categories.filter((section) => section.items.length > 0);
}

export interface ShortcutsState {
  enabled: boolean;
  /** Tylko klawisze różniące się od domyślnych (`""` = wyłączone). */
  own: Readonly<Partial<Record<ShortcutActionId, string>>>;
  /** Rozwiązane klawisze wybrane przez osobę (także gdy skróty są wyłączone). */
  configured: ShortcutKeys;
  /** Aktywne klawisze; wszystkie puste, gdy `enabled` jest `false`. */
  keys: ShortcutKeys;
}

function diffFromDefaults(configured: ShortcutKeys): Partial<Record<ShortcutActionId, string>> {
  const own: Partial<Record<ShortcutActionId, string>> = {};
  for (const action of SHORTCUT_ACTIONS) {
    if (configured[action.id] !== action.defaultShortcut) own[action.id] = configured[action.id];
  }
  return own;
}

function buildState(enabled: boolean, configured: ShortcutKeys): ShortcutsState {
  return {
    enabled,
    own: diffFromDefaults(configured),
    configured,
    keys: enabled ? configured : EMPTY_SHORTCUT_KEYS,
  };
}

const DEFAULT_STATE = buildState(true, DEFAULT_SHORTCUT_KEYS);

function parseState(raw: string | null): ShortcutsState {
  if (!raw) return DEFAULT_STATE;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return DEFAULT_STATE;
    const stored = parsed as { enabled?: unknown; keys?: unknown };
    const enabled = typeof stored.enabled === "boolean" ? stored.enabled : true;
    const rawKeys =
      stored.keys && typeof stored.keys === "object" && !Array.isArray(stored.keys)
        ? (stored.keys as Readonly<Record<string, unknown>>)
        : {};
    return buildState(enabled, resolveShortcuts(rawKeys));
  } catch {
    return DEFAULT_STATE;
  }
}

const storage = createDeviceStorage<ShortcutsState>({
  key: STORAGE_KEY,
  fallback: DEFAULT_STATE,
  parse: parseState,
  serialize: ({ enabled, own }) => JSON.stringify({ enabled, keys: own }),
});

export const readShortcuts = storage.read;
export const useShortcuts = storage.use;

export function setShortcutsEnabled(enabled: boolean): void {
  const current = storage.read();
  storage.write(buildState(enabled, current.configured));
}

export function changeShortcut(id: ShortcutActionId, shortcut: string): string | null {
  const current = storage.read();
  const problem = shortcutProblem(id, shortcut, current.configured);
  if (problem) return problem;
  const next = shortcut === "" ? "" : normalizeShortcut(shortcut);
  storage.write(buildState(current.enabled, { ...current.configured, [id]: next }));
  return null;
}

export function restoreShortcut(id: ShortcutActionId): string | null {
  const action = SHORTCUT_ACTIONS.find((item) => item.id === id);
  if (!action) return null;
  const current = storage.read();
  const issue = validateShortcut(action.defaultShortcut, existingEntries(current.configured), {
    currentId: id,
    reserved: RESERVED_SHORTCUTS,
  });
  if (issue?.type === "conflict") {
    return `Klawisz ${formatShortcut(action.defaultShortcut)} ma teraz „${issue.conflictLabel}”. Zmień go najpierw tam.`;
  }
  if (issue) return RESERVED_MESSAGE;
  storage.write(buildState(current.enabled, { ...current.configured, [id]: action.defaultShortcut }));
  return null;
}

/** Przywraca domyślne klawisze i zwraca poprzednie różnice do „Cofnij”. */
export function restoreAllShortcuts(): Readonly<Partial<Record<ShortcutActionId, string>>> {
  const current = storage.read();
  const previous = current.own;
  storage.write(buildState(current.enabled, DEFAULT_SHORTCUT_KEYS));
  return previous;
}

export function replaceShortcuts(own: Readonly<Record<string, unknown>>): void {
  const current = storage.read();
  storage.write(buildState(current.enabled, resolveShortcuts(own)));
}
