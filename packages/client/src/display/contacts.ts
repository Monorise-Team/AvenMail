import type { Address, Contact } from "@aven/contracts";
import { formatAddresses, parseAddresses } from "./format.js";

/** Gotowy element pola adresowego: poprawny adres albo błędny tekst do poprawienia. */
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

/** Czy tekst kończy się wewnątrz niedomkniętego cudzysłowu (np. `"Nowak, `). */
export function hasOpenQuote(text: string): boolean {
  let open = false;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') open = !open;
  }
  return open;
}

/** Dzieli tekst pola na zakończone separatorami fragmenty i aktywnie wpisywany koniec. */
export function splitRawAddressTokens(text: string): { parts: string[]; trailing: string } {
  const parts: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
      continue;
    }
    if (!inQuotes && (ch === "," || ch === ";" || ch === "\n" || ch === "\r")) {
      const trimmed = current.trim();
      if (trimmed) parts.push(trimmed);
      current = "";
      continue;
    }
    current += ch;
  }

  return { parts, trailing: current };
}

export function classifyAddressToken(raw: string): AddressChip | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = parseAddresses(trimmed);
  if (parsed.addresses.length === 1 && parsed.invalid.length === 0) {
    return { kind: "valid", address: parsed.addresses[0]! };
  }
  return { kind: "invalid", raw: trimmed };
}

/** Zamienia cały tekst pola (np. z wersji roboczej albo ze schowka) na listę gotowych elementów. */
export function parseAddressTokens(text: string): AddressChip[] {
  const { parts, trailing } = splitRawAddressTokens(text);
  const chips: AddressChip[] = [];
  for (const part of [...parts, trailing]) {
    const chip = classifyAddressToken(part);
    if (chip) chips.push(chip);
  }
  return chips;
}

/** Dzieli tekst pola na gotowe elementy (po separatorach) i aktualnie wpisywany fragment. */
export function splitAddressInput(text: string): { finished: AddressChip[]; typing: string } {
  const { parts, trailing } = splitRawAddressTokens(text);
  const finished: AddressChip[] = [];
  for (const part of parts) {
    const chip = classifyAddressToken(part);
    if (chip) finished.push(chip);
  }
  return { finished, typing: trailing.trimStart() };
}

export function formatAddressChip(chip: AddressChip): string {
  return chip.kind === "valid" ? formatAddresses([chip.address]) : chip.raw;
}

export function joinAddressField(chips: readonly AddressChip[], typing = ""): string {
  const items = chips.map(formatAddressChip);
  const trimmedTyping = typing.trim();
  if (trimmedTyping) items.push(trimmedTyping);
  return items.join(", ");
}

export function chipAddresses(chips: readonly AddressChip[]): string[] {
  const result: string[] = [];
  for (const chip of chips) {
    if (chip.kind === "valid") result.push(chip.address.address.toLowerCase());
  }
  return result;
}

/** Wstawia wybrany kontakt na miejsce wpisywanego fragmentu i zostawia separator dla kolejnego adresu. */
export function applyContactToText(value: string, contact: Contact): string {
  const { parts } = splitRawAddressTokens(value);
  return `${[...parts, formatAddresses([contact])].join(", ")}, `;
}
