/** „Załączniki”: pliki ze skrzynki albo ze wszystkich skrzynek w jednym miejscu, od najnowszych. */
import type { FilesPage, MessageFiles } from "@aven/contracts";
import { hasMorePages, type MailboxesPage } from "./all-mailboxes.js";
import { foldText } from "./contacts.js";
import { fileKind, fileLabel, storedFile, type FileKind, type MailFile } from "./files.js";
import { listPerson } from "./format.js";

export const FILES_LABEL = "Załączniki";
export const MAIN_FOLDERS_LABEL = "Odebrane, Wysłane i Archiwum";
/** Tyle stron doczytuje się samo przy przewijaniu; o kolejne trzeba poprosić, bo każda przeszukuje skrzynkę. */
export const AUTO_PAGES = 5;

/** Układ widoku „Załączniki”: kafelki z miniaturami albo zwarta lista. */
export const FILES_LAYOUTS = ["grid", "list"] as const;
export type FilesLayout = (typeof FILES_LAYOUTS)[number];
export const DEFAULT_FILES_LAYOUT: FilesLayout = "grid";

export const FILE_FILTERS = ["all", "image", "pdf", "document", "sheet", "other"] as const;
export type FileFilter = (typeof FILE_FILTERS)[number];

export const FILE_FILTER_LABELS: Readonly<Record<FileFilter, string>> = {
  all: "Wszystkie",
  image: "Zdjęcia",
  pdf: "PDF",
  document: "Dokumenty",
  sheet: "Arkusze",
  other: "Inne",
};

const FILTER_OF_KIND: Readonly<Partial<Record<FileKind, FileFilter>>> = {
  image: "image",
  pdf: "pdf",
  document: "document",
  text: "document",
  slides: "document",
  sheet: "sheet",
};

function fileFilter(file: MailFile): FileFilter {
  // Podgląd CSV to zwykły tekst, ale osoba szuka go wśród arkuszy
  if (["CSV", "TSV"].includes(fileLabel(file))) return "sheet";
  return FILTER_OF_KIND[fileKind(file)] ?? "other";
}

export const FILE_PERIODS = ["week", "month", "year", "all"] as const;
export type FilePeriod = (typeof FILE_PERIODS)[number];

/** Wybór osoby w widoku „Załączniki”. */
export interface FilesChoice {
  folder: string | null;
  period: FilePeriod;
  filter: FileFilter;
  text: string;
}

export const DEFAULT_FILES_CHOICE: FilesChoice = { folder: null, period: "year", filter: "all", text: "" };

export const FILE_PERIOD_LABELS: Readonly<Record<FilePeriod, string>> = {
  week: "Ostatnie 7 dni",
  month: "Ostatnie 30 dni",
  year: "Ostatni rok",
  all: "Cały czas",
};

const PERIOD_DAYS: Readonly<Record<Exclude<FilePeriod, "all">, number>> = { week: 7, month: 30, year: 365 };

/** Pierwszy dzień okresu jako `RRRR-MM-DD` w strefie osoby; bez niego spis sięga początku skrzynki. */
export function periodStart(period: FilePeriod, now = new Date()): string | undefined {
  if (period === "all") return undefined;
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - PERIOD_DAYS[period]);
  const two = (value: number): string => String(value).padStart(2, "0");
  return `${start.getFullYear()}-${two(start.getMonth() + 1)}-${two(start.getDate())}`;
}

/** Plik w spisie razem ze skrzynką i wiadomością, w której przyszedł. `file.key` jest jedyny we wszystkich skrzynkach. */
export interface LibraryFile {
  accountId: string;
  message: MessageFiles;
  file: MailFile;
}

export interface FilesLibrary {
  files: LibraryFile[];
  /** Skrzynki, których plików nie udało się spisać. */
  failed: { accountId: string; error: string }[];
}

const timeOf = ({ message }: LibraryFile): number => Date.parse(message.date) || 0;

/**
 * Łączy pobrane strony w jeden spis. Pliki starsze od granicy, do której sięga każda skrzynka z dalszym ciągiem,
 * czekają na następną stronę, żeby nie wskakiwały w środek obejrzanej już listy (jak w `mergeMailboxes`).
 */
export function mergeFiles(pages: readonly MailboxesPage<FilesPage>[], accountIds: readonly string[]): FilesLibrary {
  const files = new Map<string, LibraryFile>();
  const failed: FilesLibrary["failed"] = [];
  let horizon = -Infinity;
  for (const accountId of accountIds) {
    const parts = pages.flatMap((page) => page.parts.filter((part) => part.accountId === accountId));
    let oldest = Infinity;
    for (const message of parts.flatMap(({ page }) => page?.messages ?? [])) {
      for (const attachment of message.files) {
        const own = storedFile(message, attachment);
        const item = { accountId, message, file: { ...own, key: `${accountId}/${own.key}` } };
        // Nowa poczta przesuwa strony, więc ta sama wiadomość może przyjść dwa razy
        files.set(item.file.key, item);
        oldest = Math.min(oldest, timeOf(item));
      }
    }
    const last = parts.at(-1);
    if (last?.error) failed.push({ accountId, error: last.error });
    if (hasMorePages(last?.page) && oldest < Infinity) horizon = Math.max(horizon, oldest);
  }
  return {
    files: [...files.values()].filter((item) => timeOf(item) >= horizon).sort((a, b) => timeOf(b) - timeOf(a)),
    failed,
  };
}

/** Od kogo przyszedł plik, a przy wysłanych „Do: …”. */
export const filePerson = ({ message }: LibraryFile, ownAddress: string | undefined): string =>
  listPerson(message, message.from?.address.toLowerCase() === ownAddress?.toLowerCase() ? "sent" : null).title;

/** Pliki wybranego rodzaju, w których nazwie, temacie albo osobach są wszystkie wpisane słowa. */
export function filterFiles(files: readonly LibraryFile[], filter: FileFilter, text: string): LibraryFile[] {
  const words = foldText(text).split(/\s+/).filter(Boolean);
  return files.filter(({ file, message }) => {
    if (filter !== "all" && fileFilter(file) !== filter) return false;
    if (!words.length) return true;
    const people = [message.from, ...message.to].flatMap((person) => [person?.name, person?.address]);
    const content = foldText([file.name, message.subject, ...people].filter(Boolean).join(" "));
    return words.every((word) => content.includes(word));
  });
}
