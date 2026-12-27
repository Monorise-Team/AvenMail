import type { SearchObject } from "imapflow";

/** Najwyżej tyle zwykłych słów albo fraz przekazujemy do IMAP SEARCH w jednym zapytaniu. */
const MAX_SEARCH_WORDS = 8;

/** IMAP nie ma osobnego kryterium załączników; wiadomość z plikami ma prawie zawsze ten typ. */
export const HAS_FILES: SearchObject = { header: { "Content-Type": "multipart/mixed" } };

/** Dłuższej listy numerów w jednym poleceniu część serwerów nie przyjmuje. */
const UIDS_PER_COMMAND = 1_000;

/** Najwyżej `limit` ostatnio dodanych wiadomości, w częściach na jedno polecenie. */
export function newestInParts(uids: readonly number[], limit: number): number[][] {
  const newest = [...uids].sort((a, b) => b - a).slice(0, limit);
  return Array.from({ length: Math.ceil(newest.length / UIDS_PER_COMMAND) }, (_, part) =>
    newest.slice(part * UIDS_PER_COMMAND, (part + 1) * UIDS_PER_COMMAND),
  );
}

type HeaderMap = Record<string, boolean | string>;

interface SearchToken {
  prefix: string | null;
  value: string;
}

/** Normalizuje nazwy warunków i stałe wartości: bez wielkości liter i polskich znaków (ł nie rozkłada się w NFD). */
const normalizeKey = (text: string): string =>
  text
    .toLowerCase()
    .replaceAll("ł", "l")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");

/** Dzieli zapytanie na warunki `klucz:wartość` i zwykłe słowa lub frazy, obsługując cudzysłowy. */
function tokenize(input: string): SearchToken[] {
  const tokens: SearchToken[] = [];
  let i = 0;

  const readQuoted = (): string => {
    // Pomija otwierający cudzysłów; niedomknięty czyta do końca tekstu bez błędu.
    i += 1;
    let text = "";
    while (i < input.length) {
      const char = input[i]!;
      if (char === "\\" && i + 1 < input.length && (input[i + 1] === '"' || input[i + 1] === "\\")) {
        text += input[i + 1]!;
        i += 2;
        continue;
      }
      if (char === '"') {
        i += 1;
        break;
      }
      text += char;
      i += 1;
    }
    return text;
  };

  while (i < input.length) {
    while (i < input.length && /\s/.test(input[i]!)) i += 1;
    if (i >= input.length) break;

    if (input[i] === '"') {
      const phrase = readQuoted().trim();
      if (phrase) tokens.push({ prefix: null, value: phrase });
      continue;
    }

    let head = "";
    while (i < input.length && !/[\s":]/.test(input[i]!)) {
      head += input[i]!;
      i += 1;
    }

    if (i < input.length && input[i] === ":") {
      i += 1;
      if (i >= input.length || /\s/.test(input[i]!)) {
        if (head) tokens.push({ prefix: null, value: `${head}:` });
        continue;
      }
      const value =
        input[i] === '"'
          ? readQuoted().trim()
          : (() => {
              let raw = "";
              while (i < input.length && !/\s/.test(input[i]!)) {
                raw += input[i]!;
                i += 1;
              }
              return raw;
            })();
      if (head && value) tokens.push({ prefix: head, value });
      continue;
    }

    let tail = "";
    while (i < input.length && !/\s/.test(input[i]!)) {
      if (input[i] === '"') {
        tail += readQuoted();
      } else {
        tail += input[i]!;
        i += 1;
      }
    }
    const word = `${head}${tail}`.trim();
    if (word) tokens.push({ prefix: null, value: word });
  }

  return tokens;
}

/** Parsuje `YYYY-MM-DD` lub `D.M.YYYY` na północ UTC, żeby IMAP nie przesunął dnia przez strefę czasową. */
function parseSearchDate(value: string): Date | null {
  let year: number;
  let month: number;
  let day: number;

  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const pl = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(value);
  if (iso) {
    year = Number(iso[1]);
    month = Number(iso[2]);
    day = Number(iso[3]);
  } else if (pl) {
    day = Number(pl[1]);
    month = Number(pl[2]);
    year = Number(pl[3]);
  } else {
    return null;
  }

  if (year < 1900 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date;
}

function parseCondition(prefix: string, value: string): SearchObject | null {
  const key = normalizeKey(prefix);
  const val = normalizeKey(value);

  switch (key) {
    case "od":
    case "from":
      return { from: value };
    case "do":
    case "to":
      return { or: [{ to: value }, { cc: value }] };
    case "temat":
    case "subject":
      return { subject: value };
    case "ma":
    case "has":
      if (val === "zalacznik" || val === "attachment") {
        return HAS_FILES;
      }
      return null;
    case "jest":
    case "is":
      if (val === "nieprzeczytane" || val === "unread") return { seen: false };
      if (val === "przeczytane" || val === "read") return { seen: true };
      if (val === "gwiazdka" || val === "starred") return { flagged: true };
      return null;
    case "po":
    case "after": {
      const date = parseSearchDate(value);
      return date ? { since: date } : null;
    }
    case "przed":
    case "before": {
      const date = parseSearchDate(value);
      return date ? { before: date } : null;
    }
    default:
      return null;
  }
}

function mergeHeaders(left: HeaderMap, right: HeaderMap): HeaderMap | null {
  const merged: HeaderMap = { ...left };
  const existing = new Set(Object.keys(left).map((key) => key.toLowerCase()));
  for (const [key, value] of Object.entries(right)) {
    if (existing.has(key.toLowerCase())) return null;
    merged[key] = value;
  }
  return merged;
}

/** Łączy dwa warunki logicznym AND bez nadpisywania tych samych kluczy obiektu `SearchObject`. */
function mergeAnd(left: SearchObject, right: SearchObject): SearchObject {
  const leftKeys = Object.keys(left) as (keyof SearchObject)[];
  const rightKeys = Object.keys(right) as (keyof SearchObject)[];
  const collisions = rightKeys.filter((key) => key in left);

  if (collisions.length === 0) {
    return { ...left, ...right };
  }
  if (collisions.length === 1 && collisions[0] === "header" && left.header && right.header) {
    const header = mergeHeaders(left.header, right.header);
    if (header) return { ...left, ...right, header };
  }

  // Jednoelementowe `or` w imapflow działa jak zwykły warunek AND i nie koliduje z innymi kluczami.
  if (!leftKeys.includes("or")) {
    return { ...left, or: [right] };
  }
  if (!rightKeys.includes("or")) {
    return { ...right, or: [left] };
  }
  // Dwa warunki z `or` (np. powtórzone `do:`) łączymy przez podwójną negację, którą RFC 3501 dopuszcza.
  if (!leftKeys.includes("not")) {
    return { ...left, not: { not: right } };
  }
  return { not: { not: left }, or: [right] };
}

function andSearch(criteria: readonly SearchObject[]): SearchObject | null {
  if (criteria.length === 0) return null;
  let query = criteria[criteria.length - 1]!;
  for (let i = criteria.length - 2; i >= 0; i--) {
    query = mergeAnd(criteria[i]!, query);
  }
  return query;
}

/**
 * Buduje kryterium IMAP SEARCH dla warunków (np. `od:`, `temat:`, `ma:załącznik`, `po:`) i zwykłych słów.
 * Wszystkie elementy muszą wystąpić (AND). Zwykłe słowa i frazy są deduplikowane i ograniczone do 8.
 */
export function searchQuery(text: string): SearchObject | null {
  const conditions: SearchObject[] = [];
  const plainWords: string[] = [];
  const seenWords = new Set<string>();

  for (const token of tokenize(text)) {
    const condition = token.prefix ? parseCondition(token.prefix, token.value) : null;
    if (condition) {
      conditions.push(condition);
      continue;
    }
    const word = token.prefix ? `${token.prefix}:${token.value}` : token.value;
    const key = word.toLowerCase();
    if (!word || seenWords.has(key) || plainWords.length >= MAX_SEARCH_WORDS) continue;
    seenWords.add(key);
    plainWords.push(word);
  }

  const wordCriteria: SearchObject[] = plainWords.map((word) => ({ text: word }));
  return andSearch([...conditions, ...wordCriteria]);
}
