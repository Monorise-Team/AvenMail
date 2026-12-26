/** Teksty i pomocniki wyszukiwania w folderze wspólne dla przeglądarki, komputera i telefonu. */
export const SEARCH_MAX_LENGTH = 200;
export const SEARCH_EMPTY_TITLE = "Nic nie znaleziono";
export const SEARCH_EMPTY_DESCRIPTION = "Sprawdź pisownię albo poszukaj w innym folderze.";

export function normalizeSearch(text: string): string | null {
  const trimmed = text.replace(/\p{Cc}+/gu, " ").trim();
  return trimmed.length >= 2 ? trimmed : null;
}

export const searchPlaceholder = (folderName: string): string => `Szukaj w folderze ${folderName}`;

export const searchCountLabel = (total: number): string => (total === 1 ? "1 wiadomość" : `${total} wiadomości`);
