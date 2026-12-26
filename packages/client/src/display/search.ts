/** Teksty i pomocniki wyszukiwania w folderze wspólne dla przeglądarki, komputera i telefonu. */
export const SEARCH_MAX_LENGTH = 200;
export const SEARCH_EMPTY_TITLE = "Nic nie znaleziono";
export const SEARCH_EMPTY_DESCRIPTION = "Sprawdź pisownię, zmień warunki albo poszukaj w innym folderze.";

export interface SearchConditionHint {
  /** Tekst wstawiany do pola po wyborze podpowiedzi. */
  insert: string;
  /** Etykieta widoczna na liście podpowiedzi. */
  label: string;
  /** Krótki opis po polsku. */
  description: string;
  /** Przykład użycia warunku. */
  example: string;
  /** Dopasowywane prefiksy (polskie i angielskie). */
  aliases: readonly string[];
}

export const SEARCH_CONDITIONS: readonly SearchConditionHint[] = [
  {
    insert: "od:",
    label: "od:",
    description: "Nadawca wiadomości",
    example: "od:biuro@bilans.pl",
    aliases: ["od:", "from:"],
  },
  {
    insert: "do:",
    label: "do:",
    description: "Odbiorca (Do albo DW)",
    example: "do:anna@acme.test",
    aliases: ["do:", "to:"],
  },
  {
    insert: "temat:",
    label: "temat:",
    description: "Słowa w temacie",
    example: 'temat:"faktura korygująca"',
    aliases: ["temat:", "subject:"],
  },
  {
    insert: "ma:załącznik",
    label: "ma:załącznik",
    description: "Wiadomości z załącznikiem",
    example: "ma:załącznik",
    aliases: ["ma:załącznik", "ma:zalacznik", "has:attachment"],
  },
  {
    insert: "jest:nieprzeczytane",
    label: "jest:nieprzeczytane",
    description: "Tylko nieprzeczytane",
    example: "jest:nieprzeczytane",
    aliases: ["jest:nieprzeczytane", "is:unread"],
  },
  {
    insert: "jest:przeczytane",
    label: "jest:przeczytane",
    description: "Tylko przeczytane",
    example: "jest:przeczytane",
    aliases: ["jest:przeczytane", "is:read"],
  },
  {
    insert: "jest:gwiazdka",
    label: "jest:gwiazdka",
    description: "Oznaczone gwiazdką",
    example: "jest:gwiazdka",
    aliases: ["jest:gwiazdka", "is:starred"],
  },
  {
    insert: "po:",
    label: "po:",
    description: "Od wybranego dnia (np. 2026-12-01)",
    example: "po:2026-12-01",
    aliases: ["po:", "after:"],
  },
  {
    insert: "przed:",
    label: "przed:",
    description: "Przed wybranym dniem (np. 1.12.2026)",
    example: "przed:1.12.2026",
    aliases: ["przed:", "before:"],
  },
];

const normalizeToken = (value: string): string =>
  value
    .toLowerCase()
    .replaceAll("ł", "l")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");

/** Zwraca podpowiedzi warunków pasujące do pustego pola albo początku ostatniego słowa. */
export function matchingSearchConditions(input: string): readonly SearchConditionHint[] {
  if (input.trim() === "") return SEARCH_CONDITIONS;
  if (/\s$/.test(input)) return [];
  const last = normalizeToken(input.slice(input.search(/\S+$/)));
  if (!last) return [];
  return SEARCH_CONDITIONS.filter((condition) =>
    condition.aliases.some((alias) => {
      const normalized = normalizeToken(alias);
      return normalized.startsWith(last) && normalized.length > last.length;
    }),
  );
}

/** Wstawia warunek w miejsce niedokończonego prefiksu albo dopisuje go na końcu pola. */
export function insertSearchCondition(
  input: string,
  condition: Pick<SearchConditionHint, "insert" | "aliases">,
): string {
  if (input.trim() === "") return condition.insert;
  if (/\s$/.test(input)) return `${input}${condition.insert}`;
  const start = input.search(/\S+$/);
  const last = normalizeToken(input.slice(start));
  const replacesLast = condition.aliases.some((alias) => normalizeToken(alias).startsWith(last));
  return replacesLast ? `${input.slice(0, start)}${condition.insert}` : `${input} ${condition.insert}`;
}

export function normalizeSearch(text: string): string | null {
  const trimmed = text.replace(/\p{Cc}+/gu, " ").trim();
  return trimmed.length >= 2 ? trimmed : null;
}

export const searchPlaceholder = (folderName: string): string => `Szukaj w folderze ${folderName}`;

export const searchCountLabel = (total: number): string => (total === 1 ? "1 wiadomość" : `${total} wiadomości`);
