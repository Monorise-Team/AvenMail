import type { AttachmentRef, Message, MessageRef, StoredFile } from "@aven/contracts";
import { attachmentName, listedAttachments, type DraftAttachment } from "./drafts.js";
import { formatSize } from "./format.js";

/** Rodzaj pliku: od niego zależą ikona, kolor i to, czy pokażemy podgląd. */
export type FileKind =
  "image" | "pdf" | "text" | "document" | "sheet" | "slides" | "archive" | "audio" | "video" | "message" | "other";

/** Kolor rodzaju pliku: nazwa tokenu z `@monorise-team/tokens`, wspólna dla przeglądarki i telefonu. */
export const FILE_COLORS: Readonly<Record<FileKind, string>> = {
  image: "chart-3",
  pdf: "chart-8",
  text: "chart-muted",
  document: "chart-1",
  sheet: "chart-6",
  slides: "chart-2",
  archive: "chart-4",
  audio: "chart-7",
  video: "chart-5",
  message: "chart-1",
  other: "chart-muted",
};

/** Plik na liście: z wiadomości w skrzynce (`AttachmentRef`) albo z urządzenia (`Blob`). */
export interface MailFile {
  /** Stały klucz pliku; zapis wersji roboczej zmienia `source`, ale nie treść, więc klucz zostaje. */
  key: string;
  name: string;
  size: number;
  contentType: string;
  source: Blob | AttachmentRef;
}

/** Rozszerzenia każdego rodzaju. Nazwa jest pewniejsza niż typ od nadawcy, bo wiele programów wysyła `octet-stream`. */
const EXTENSIONS: Record<Exclude<FileKind, "other">, string> = {
  image: "jpg jpeg jfif png gif webp avif bmp heic heif svg tif tiff ico psd",
  pdf: "pdf",
  text: "txt log md csv tsv json xml yaml yml ini ics vcf",
  document: "doc docx odt rtf pages epub",
  sheet: "xls xlsx xlsm ods numbers",
  slides: "ppt pptx odp key",
  archive: "zip rar 7z tar gz tgz bz2 xz",
  audio: "mp3 m4a wav ogg oga opus flac aac amr",
  video: "mp4 mov m4v avi mkv webm wmv 3gp",
  message: "eml msg",
};
const KINDS = new Map(
  Object.entries(EXTENSIONS).flatMap(([kind, list]) => list.split(" ").map((item) => [item, kind as FileKind])),
);

/** Typy MIME plików bez rozszerzenia; pierwszy pasujący wygrywa. */
const TYPES: [RegExp, FileKind][] = [
  [/^image\//, "image"],
  [/^application\/pdf$/, "pdf"],
  [/^message\//, "message"],
  [/^audio\//, "audio"],
  [/^video\//, "video"],
  [/^text\/(?!html)/, "text"],
  [/spreadsheet|ms-excel/, "sheet"],
  [/presentation|powerpoint/, "slides"],
  [/wordprocessing|msword|opendocument\.text|rtf/, "document"],
  [/zip|compressed|x-tar/, "archive"],
];

type NamedFile = Pick<MailFile, "name" | "contentType">;

/** Czy plik jest w skrzynce i trzeba go pobrać. Na telefonie nowy plik to obiekt z bajtami, a nie prawdziwy `Blob`. */
export const isStored = (source: Blob | AttachmentRef): source is AttachmentRef => "uid" in source;

const extension = (name: string): string => /\.([a-z0-9]{1,8})$/i.exec(name.trim())?.[1]?.toLowerCase() ?? "";

export function fileKind({ name, contentType }: NamedFile): FileKind {
  const type = contentType.toLowerCase();
  return KINDS.get(extension(name)) ?? TYPES.find(([pattern]) => pattern.test(type))?.[1] ?? "other";
}

/** Opis pod nazwą, np. „PDF · 114 KB”. */
export const fileDetails = (file: NamedFile & Pick<MailFile, "size">): string =>
  `${fileLabel(file)} · ${formatSize(file.size)}`;

/** Krótki opis rodzaju, np. „PDF” albo „XLSX”. */
export function fileLabel({ name, contentType }: NamedFile): string {
  const known = extension(name);
  if (known) return known.toUpperCase();
  const subtype = contentType.toLowerCase().split("/")[1] ?? "";
  return /^[a-z0-9]{2,5}$/.test(subtype) ? subtype.toUpperCase() : "Plik";
}

/** Zdjęcia, które przeglądarka i telefon rysują jako obraz. Bez SVG, bo to dokument, który może mieć skrypty. */
const PICTURES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  jfif: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
  heic: "image/heic",
  heif: "image/heif",
};

/**
 * Typ, z którym wolno pokazać plik w aplikacji, albo `null`, gdy zostaje samo pobranie. Lista jest zamknięta: plik od
 * obcej osoby (HTML, SVG) nigdy nie otwiera się jako strona pod adresem AvenMail.
 */
export function previewType(file: NamedFile): string | null {
  const kind = fileKind(file);
  if (kind === "pdf") return "application/pdf";
  if (kind === "text") return "text/plain";
  if (kind !== "image") return null;
  const type = file.contentType.toLowerCase();
  return PICTURES[extension(file.name)] ?? (Object.values(PICTURES).includes(type) ? type : null);
}

export const isPicture = (file: NamedFile): boolean => previewType(file)?.startsWith("image/") ?? false;

/** Zdjęcia, których miniatury pobieramy bez pytania: kolejno od początku listy, dopóki razem mieszczą się w limicie. */
export function pictureThumbnails(files: readonly MailFile[], limit: number): ReadonlySet<string> {
  const chosen = new Set<string>();
  let left = limit;
  for (const file of files) {
    if (!isPicture(file)) continue;
    // Plik z urządzenia już tu jest, więc niczego nie pobieramy
    const cost = isStored(file.source) ? file.size : 0;
    if (cost > left) continue;
    left -= cost;
    chosen.add(file.key);
  }
  return chosen;
}

const newKeys = new WeakMap<Blob, string>();
let newFiles = 0;

/** Klucz pliku z urządzenia. Nie może być numerem na liście, bo po usunięciu pliku miniatury zamieniłyby się miejscami. */
function newKey(file: Blob): string {
  const known = newKeys.get(file);
  if (known) return known;
  const key = `new/${(newFiles += 1)}`;
  newKeys.set(file, key);
  return key;
}

const refKey = ({ folder, uid, id }: AttachmentRef): string => `${uid}/${id}/${folder}`;

/** Plik z wiadomości w skrzynce. */
export function storedFile({ folder, uid }: MessageRef, attachment: StoredFile): MailFile {
  const source = { folder, uid, id: attachment.id };
  const { size, contentType } = attachment;
  return { key: refKey(source), name: attachmentName(attachment), size, contentType, source };
}

/** Pliki pod czytaną wiadomością. */
export const messageFiles = (message: Message, folder: string): MailFile[] =>
  listedAttachments(message).map((attachment) => storedFile({ folder, uid: message.uid }, attachment));

/** Pliki przy pisanej wiadomości, w tej samej kolejności co `attachments`. */
export const draftFiles = (attachments: readonly DraftAttachment[]): MailFile[] =>
  attachments.map((attachment) => {
    const { name, size, origin } = attachment;
    const first = origin ?? ("file" in attachment ? attachment.file : attachment.ref);
    if (!isStored(first)) return { key: newKey(first), name, size, contentType: first.type, source: first };
    const source = "ref" in attachment ? attachment.ref : first;
    return { key: refKey(first), name, size, contentType: "", source };
  });

/** Najwyżej tyle zadań naraz; kolejne czekają. Serwery poczty odrzucają wiele połączeń z jednej skrzynki. */
export function limitConcurrency(limit: number): <T>(task: () => Promise<T>) => Promise<T> {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async (task) => {
    if (running >= limit) await new Promise<void>((resolve) => waiting.push(resolve));
    else running += 1;
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      // Miejsce przechodzi wprost do następnego zadania, więc licznik się nie zmienia
      if (next) next();
      else running -= 1;
    }
  };
}

const occurrences = (bytes: Uint8Array, codes: readonly number[]): number =>
  bytes.reduce((sum, byte) => (codes.includes(byte) ? sum + 1 : sum), 0);

/**
 * Tekst z pliku albo z jego początku. Starsze polskie programy zapisują go w windows-1250 albo ISO-8859-2, bez żadnego
 * oznaczenia.
 */
export function decodeText(content: ArrayBuffer): string {
  const bytes = new Uint8Array(content);
  const [first, second] = bytes;
  if (first === 0xff && second === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (first === 0xfe && second === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    // `stream`, bo początek długiego pliku może się urwać w środku znaku
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: true });
  } catch {
    // Te litery mają w obu kodowaniach inne numery: ą, ś, ź, Ą, Ś, Ź
    const windows = occurrences(bytes, [0xb9, 0x9c, 0x9f, 0xa5, 0x8c, 0x8f]);
    const iso = occurrences(bytes, [0xb1, 0xb6, 0xbc, 0xa1, 0xa6, 0xac]);
    return new TextDecoder(iso > windows ? "iso-8859-2" : "windows-1250").decode(bytes);
  }
}

/** Liczba załączników słownie, np. „3 załączniki”. Bez `Intl.PluralRules`, bo nie ma go w aplikacji na telefon. */
export function attachmentsLabel(count: number): string {
  if (count === 1) return "1 załącznik";
  const few = count % 10 >= 2 && count % 10 <= 4 && !(count % 100 >= 12 && count % 100 <= 14);
  return `${count} ${few ? "załączniki" : "załączników"}`;
}
