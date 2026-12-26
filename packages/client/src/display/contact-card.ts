import { PROVIDER_PRESETS, type Contact, type Folder, type FolderRole, type MessageSummary } from "@aven/contracts";
import { SEARCH_MAX_LENGTH } from "./search.js";

/** Teksty karty kontaktu wspólne dla przeglądarki, komputera i telefonu. */
export const CONTACT_CARD_TITLE = "Karta kontaktu";
export const contactCardLabel = (name: string): string => `Karta kontaktu: ${name}`;
export const CONTACT_WRITE_LABEL = "Napisz";
export const CONTACT_COPY_ADDRESS_LABEL = "Kopiuj adres";
export const CONTACT_COPIED_LABEL = "Skopiowano adres";
export const CONTACT_ALL_MESSAGES_LABEL = "Wszystkie wiadomości";
export const CONTACT_RECENT_TITLE = "Ostatnie wiadomości";
export const CONTACT_ATTACHMENTS_TITLE = "Z załącznikami";
export const CONTACT_SAME_COMPANY_TITLE = "Z tej samej firmy";
export const CONTACT_EMPTY_MESSAGE = "Brak innych wiadomości od tej osoby w skrzynce.";
export const CONTACT_LOAD_ERROR = "Nie udało się wczytać wszystkich wiadomości.";
export const CONTACT_RETRY_LABEL = "Spróbuj ponownie";
export const CONTACT_LOADING_LABEL = "Wczytywanie karty kontaktu";
export const CONTACT_EMPTY_SUBJECT = "(bez tematu)";

export interface ContactSearch {
  kind: "messages" | "files";
  folder: string;
  query: string;
}

export interface ContactMessage extends MessageSummary {
  folder: string;
}

const NON_RECEIVED_ROLES = new Set<FolderRole>(["sent", "drafts", "trash", "junk", "flagged", "all"]);

const PUBLIC_MAIL_DOMAINS = new Set<string>([
  ...PROVIDER_PRESETS.flatMap((preset) => preset.domains.map((domain) => domain.toLowerCase())),
  "proton.me",
  "protonmail.com",
  "pm.me",
  "tuta.com",
  "tutanota.com",
  "gmx.com",
  "gmx.de",
  "web.de",
  "gazeta.pl",
  "int.pl",
  "aol.com",
  "yandex.com",
  "mail.com",
]);

/** Foldery do przeszukania w karcie kontaktu: Odebrane, otwarty folder odebranej poczty i Wysłane. */
export function contactFolders(
  folders: readonly Folder[],
  openedFolder: string,
): { received: string[]; sent: string | null } {
  const inbox = folders.find((folder) => folder.role === "inbox")?.path ?? null;
  const sent = folders.find((folder) => folder.role === "sent")?.path ?? null;
  const opened = folders.find((folder) => folder.path === openedFolder);
  const received: string[] = [];
  if (inbox) received.push(inbox);
  if (opened && opened.path !== inbox && (opened.role === null || !NON_RECEIVED_ROLES.has(opened.role))) {
    received.push(opened.path);
  }
  return { received, sent };
}

/** Folder dla akcji „Wszystkie wiadomości”: zostaje w otwartym folderze odebranej poczty albo wraca do Odebranych. */
export function contactSearchFolder(folders: readonly Folder[], openedFolder: string): string {
  if (contactFolders(folders, openedFolder).received.includes(openedFolder)) return openedFolder;
  return folders.find((folder) => folder.role === "inbox")?.path ?? openedFolder;
}

/** Cudzysłów potrzebny tylko przy odstępach, cudzysłowie albo ukośniku, jak w `readQuoted` silnika wyszukiwania. */
function formatSearchAddress(address: string): string | null {
  if (/\p{Cc}/u.test(address)) return null;
  const trimmed = address.trim();
  if (!trimmed) return null;
  if (/[\s"\\]/.test(trimmed)) {
    return `"${trimmed.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
  }
  return trimmed;
}

/** Zapytanie `od:<adres>` zgodne z limitem długości wyszukiwarki. */
export function contactFromQuery(address: string): string | null {
  const formatted = formatSearchAddress(address);
  if (!formatted) return null;
  const query = `od:${formatted}`;
  return query.length <= SEARCH_MAX_LENGTH ? query : null;
}

/** Lista wyszukiwań dla karty kontaktu: wiadomości odebrane, wysłane do osoby i odebrane z załącznikami. */
export function contactSearches(address: string, folders: readonly Folder[], openedFolder: string): ContactSearch[] {
  const formatted = formatSearchAddress(address);
  if (!formatted) return [];
  const { received, sent } = contactFolders(folders, openedFolder);
  const searches: ContactSearch[] = [];
  for (const folder of received) {
    searches.push({ kind: "messages", folder, query: `od:${formatted}` });
  }
  if (sent) {
    searches.push({ kind: "messages", folder: sent, query: `do:${formatted}` });
  }
  for (const folder of received) {
    searches.push({ kind: "files", folder, query: `od:${formatted} ma:załącznik` });
  }
  return searches.some((item) => item.query.length > SEARCH_MAX_LENGTH) ? [] : searches;
}

function parsedTime(iso: string): number {
  const value = Date.parse(iso);
  return Number.isNaN(value) ? 0 : value;
}

function normalizeMessageId(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let value = raw.trim();
  if (value.startsWith("<") && value.endsWith(">")) value = value.slice(1, -1).trim();
  return value ? value.toLowerCase() : null;
}

/** Łączy wyniki wyszukiwania od najnowszych, usuwa duplikaty po `messageId` i zachowuje folder każdej wiadomości. */
export function mergeContactMessages(
  results: readonly { folder: string; messages: readonly MessageSummary[] }[],
  limit = 5,
): ContactMessage[] {
  if (limit <= 0) return [];
  const combined: ContactMessage[] = [];
  for (const result of results) {
    for (const message of result.messages) {
      combined.push({ ...message, folder: result.folder });
    }
  }
  combined.sort((a, b) => parsedTime(b.date) - parsedTime(a.date));

  const seen = new Set<string>();
  const unique: ContactMessage[] = [];
  for (const item of combined) {
    const id = normalizeMessageId(item.messageId);
    const key = id ? `id:${id}` : `ref:${item.folder}\0${item.uid}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(item);
    if (unique.length >= limit) break;
  }
  return unique;
}

function emailDomain(address: string): string | null {
  const trimmed = address.trim().toLowerCase();
  const at = trimmed.lastIndexOf("@");
  if (at < 0) return null;
  const domain = trimmed.slice(at + 1);
  return domain || null;
}

/** Inne osoby z tej samej firmowej domeny, bez samej osoby i właściciela skrzynki, w kolejności listy kontaktów. */
export function sameCompany(contacts: readonly Contact[], address: string, own: string, limit = 5): Contact[] {
  if (limit <= 0) return [];
  const domain = emailDomain(address);
  if (!domain || PUBLIC_MAIL_DOMAINS.has(domain)) return [];

  const excluded = new Set<string>([address.trim().toLowerCase(), own.trim().toLowerCase()]);
  const result: Contact[] = [];
  for (const contact of contacts) {
    const key = contact.address.trim().toLowerCase();
    if (!key || excluded.has(key)) continue;
    if (emailDomain(key) !== domain) continue;
    excluded.add(key);
    result.push(contact);
    if (result.length >= limit) break;
  }
  return result;
}
