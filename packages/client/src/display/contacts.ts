import type { Address, Contact } from "@aven/contracts";
import { formatAddresses, parseAddresses } from "./format.js";

/** Element pola adresowego: poprawny adres albo błędny tekst do poprawienia. */
export type AddressChip = { kind: "valid"; address: Address } | { kind: "invalid"; raw: string };

const WORD_BOUNDARY = /[\s,.;:()\-_/"]/;

/**
 * Normalizuje tekst do wyszukiwania bez rozróżniania wielkości liter i znaków diakrytycznych.
 * Litery takie jak `ł`, `ø`, `đ` i `ß` nie rozkładają się przez NFD, więc zamieniamy je ręcznie.
 */
export function foldText(text: string): string {
  return text
    .toLowerCase()
    .replaceAll("ł", "l")
    .replaceAll("ø", "o")
    .replaceAll("đ", "d")
    .replaceAll("ß", "ss")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function matchesWordPrefix(foldedName: string, needle: string): boolean {
  for (let i = 0; i <= foldedName.length - needle.length; i++) {
    if (i > 0 && !WORD_BOUNDARY.test(foldedName[i - 1]!)) continue;
    if (foldedName.startsWith(needle, i)) return true;
  }
  return false;
}

/**
 * Dopasowuje kontakty do wpisywanego fragmentu (początek dowolnego słowa nazwy, adresu albo domeny),
 * z zachowaniem kolejności rankingu serwera i pominięciem już wybranych adresów.
 */
export function matchContacts(
  contacts: readonly Contact[],
  query: string,
  excluded: Iterable<string> = [],
  limit = 6,
): Contact[] {
  const needle = foldText(query.trim());
  if (!needle || limit <= 0) return [];

  const skip = new Set<string>();
  for (const address of excluded) {
    const normalized = address.trim().toLowerCase();
    if (normalized) skip.add(normalized);
  }

  const matches: Contact[] = [];
  for (const contact of contacts) {
    if (skip.has(contact.address.trim().toLowerCase())) continue;
    const foldedAddress = foldText(contact.address);
    const at = foldedAddress.indexOf("@");
    const domain = at >= 0 ? foldedAddress.slice(at + 1) : "";
    const nameMatch = contact.name ? matchesWordPrefix(foldText(contact.name), needle) : false;
    if (nameMatch || foldedAddress.startsWith(needle) || domain.startsWith(needle)) {
      matches.push(contact);
      if (matches.length >= limit) break;
    }
  }
  return matches;
}

/** Dzieli tekst na fragmenty zakończone przecinkiem, średnikiem albo końcem wiersza i wpisywany koniec. */
function splitText(text: string): { parts: string[]; rest: string } {
  const parts: string[] = [];
  let quoted = false;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') quoted = !quoted;
    // Przecinek w cudzysłowie należy do nazwy, np. „"Nowak, Anna" <anna@acme.com>”
    else if (!quoted && /[,;\r\n]/.test(text[i]!)) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  return { parts, rest: text.slice(start) };
}

function toChips(parts: readonly string[]): AddressChip[] {
  return parts.flatMap((part): AddressChip[] => {
    const raw = part.trim();
    if (!raw) return [];
    const { addresses, invalid } = parseAddresses(raw);
    return addresses.length === 1 && !invalid.length
      ? [{ kind: "valid", address: addresses[0]! }]
      : [{ kind: "invalid", raw }];
  });
}

/** Pole adresowe w trakcie pisania: gotowe adresy i wpisywany fragment. */
export interface AddressEntry {
  chips: readonly AddressChip[];
  typing: string;
}

const chipKey = (chip: AddressChip): string => (chip.kind === "valid" ? chip.address.address.toLowerCase() : chip.raw);

/** Dokłada adresy; ta sama osoba nie trafia do pola drugi raz. */
function withChips(chips: readonly AddressChip[], added: readonly AddressChip[]): AddressChip[] {
  const byKey = new Map(chips.map((chip) => [chipKey(chip), chip]));
  for (const chip of added) if (!byKey.has(chipKey(chip))) byKey.set(chipKey(chip), chip);
  return [...byKey.values()];
}

const chipText = (chip: AddressChip): string => (chip.kind === "valid" ? formatAddresses([chip.address]) : chip.raw);

/** Pole z gotowego tekstu, np. z odpowiedzi albo wersji roboczej. */
export function addressEntry(text: string): AddressEntry {
  const { parts, rest } = splitText(text);
  return { chips: withChips([], toChips([...parts, rest])), typing: "" };
}

/** Tekst pola dla wersji roboczej i wysyłki, razem z niedokończonym adresem. */
export const addressText = ({ chips, typing }: AddressEntry): string =>
  [...chips.map(chipText), typing.trim()].filter(Boolean).join(", ");

/** Nowy tekst w polu; przecinek i średnik kończą adres. */
export function typeAddress(entry: AddressEntry, text: string): AddressEntry {
  const { parts, rest } = splitText(text);
  return { chips: withChips(entry.chips, toChips(parts)), typing: rest.trimStart() };
}

/** Kończy wpisywany adres, np. po wyjściu z pola; `pasted` to dopisany za nim tekst ze schowka. */
export function finishAddress(entry: AddressEntry, pasted = ""): AddressEntry {
  const { parts, rest } = splitText(entry.typing + pasted);
  return { chips: withChips(entry.chips, toChips([...parts, rest])), typing: "" };
}

/** Czy wklejany tekst to kilka adresów, które trzeba rozdzielić. */
export const isAddressList = (text: string): boolean => splitText(text.trim()).parts.length > 0;

/** Wstawia podpowiedź na miejsce wpisywanego fragmentu. */
export const pickContact = (entry: AddressEntry, address: Contact): AddressEntry => ({
  chips: withChips(entry.chips, [{ kind: "valid", address }]),
  typing: "",
});

export const removeAddress = (entry: AddressEntry, index: number): AddressEntry => ({
  ...entry,
  chips: entry.chips.filter((_, position) => position !== index),
});

/** Zwraca adres do pola jako tekst do poprawienia. */
export function editAddress(entry: AddressEntry, index: number): AddressEntry {
  const chip = entry.chips[index];
  if (!chip) return entry;
  return { chips: finishAddress(removeAddress(entry, index)).chips, typing: chipText(chip) };
}

/** Podpowiedzi do wpisywanego fragmentu, bez osób, które już są w polu. */
export const addressSuggestions = (entry: AddressEntry, contacts: readonly Contact[]): Contact[] =>
  matchContacts(contacts, entry.typing, entry.chips.map(chipKey));

/**
 * Numer podpowiedzi, którą wybierze Enter. Cały poprawny adres zostaje taki, jak wpisany („jan@acme.co” to nie
 * „jan@acme.com”), chyba że podpowiedź jest tym samym adresem.
 */
export function defaultSuggestion(entry: AddressEntry, suggestions: readonly Contact[]): number {
  const [typed] = toChips([entry.typing]);
  if (typed?.kind !== "valid") return suggestions.length ? 0 : -1;
  return suggestions.findIndex((contact) => contact.address.toLowerCase() === chipKey(typed));
}

/** Nazwa na elemencie pola: osoba, a gdy jej nie znamy, adres. */
export const chipLabel = (chip: AddressChip): string =>
  chip.kind === "valid" ? (chip.address.name ?? chip.address.address) : chip.raw;
