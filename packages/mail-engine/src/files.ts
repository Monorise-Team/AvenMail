import type { FilesPage, FilesQuery, MessageFiles } from "@aven/contracts";
import type { ImapFlow, ListResponse, MessageStructureObject } from "imapflow";
import { MailError } from "./errors.js";
import type { HostPolicy } from "./hosts.js";
import { addresses, firstDate, withImap } from "./imap.js";
import { folderRoles } from "./roles.js";
import { HAS_FILES } from "./search.js";
import type { MailboxConfig } from "./types.js";

/** Najwyżej tyle ostatnio dodanych wiadomości z plikami bierzemy z jednego folderu. */
const MAX_FOUND = 5_000;
/** Dłuższej listy numerów w jednym poleceniu część serwerów nie przyjmuje. */
const UIDS_PER_COMMAND = 1_000;

const RFC822 = "message/rfc822";

/**
 * Części wiadomości, które są plikami, z numerami jak w IMAP. Obraz wstawiony w treść (część `multipart/related`
 * z Content-ID) nim nie jest, a dołączona wiadomość to jeden plik, bez plików, które ma w środku.
 */
export function fileParts(node: MessageStructureObject | undefined, parent = ""): MessageStructureObject[] {
  if (!node) return [];
  const type = node.type?.toLowerCase() ?? "";
  if (type === RFC822) return [node];
  if (node.childNodes?.length) return node.childNodes.flatMap((child) => fileParts(child, type));
  if (node.disposition === "attachment") return [node];
  if (parent === "multipart/related" && node.id && type.startsWith("image/")) return [];
  return filenameOf(node) && !type.startsWith("text/") ? [node] : [];
}

const filenameOf = ({ dispositionParameters, parameters }: MessageStructureObject): string | undefined =>
  dispositionParameters?.filename || parameters?.name;

/** Wiadomość dołączona do wiadomości zwykle nie ma nazwy pliku, a bez końcówki `.eml` trudno ją otworzyć. */
export const attachmentFilename = ({
  filename,
  contentType,
}: {
  filename?: string | undefined;
  contentType: string;
}): string | null => filename || (contentType === RFC822 ? "wiadomość.eml" : null);

/** Serwer podaje rozmiar zapisany w poczcie, a base64 z podziałem na wiersze zajmuje 78 znaków na 57 bajtów. */
const decodedSize = ({ encoding, size = 0 }: MessageStructureObject): number =>
  encoding === "base64" ? Math.floor((size * 57) / 78) : size;

const toFile = (node: MessageStructureObject): MessageFiles["files"][number] => ({
  id: node.part ?? "1",
  filename: attachmentFilename({ filename: filenameOf(node), contentType: node.type }),
  contentType: node.type,
  size: decodedSize(node),
});

/** Odebrane, Wysłane i Archiwum; „Cała poczta” (Gmail) ma je wszystkie w jednym folderze. */
function mainFolders(list: readonly ListResponse[]): string[] {
  const byRole = new Map([...folderRoles(list)].map(([path, role]) => [role, path]));
  const all = byRole.get("all");
  const paths = all ? [all] : [byRole.get("inbox"), byRole.get("sent"), byRole.get("archive")];
  return paths.filter((path): path is string => path !== undefined);
}

interface FoundMessage {
  folder: string;
  uid: number;
  receivedAt: number;
}

/** Numery i daty przyjęcia wiadomości z plikami; bez samych plików i bez treści. */
async function findInFolder(client: ImapFlow, folder: string, since: Date | undefined): Promise<FoundMessage[]> {
  const lock = await client.getMailboxLock(folder, { readOnly: true });
  try {
    const uids = await client.search({ ...HAS_FILES, ...(since ? { since } : {}) }, { uid: true });
    if (!uids) throw new MailError("MAIL_REJECTED", "IMAP: serwer odrzucił wyszukiwanie");
    const newest = [...uids].sort((a, b) => b - a).slice(0, MAX_FOUND);
    const found: FoundMessage[] = [];
    for (let start = 0; start < newest.length; start += UIDS_PER_COMMAND) {
      const range = newest.slice(start, start + UIDS_PER_COMMAND);
      for await (const { uid, internalDate } of client.fetch(range, { uid: true, internalDate: true }, { uid: true })) {
        found.push({ folder, uid, receivedAt: firstDate(internalDate).getTime() });
      }
    }
    return found;
  } finally {
    lock.release();
  }
}

/** Opisy plików (nazwa, typ, rozmiar) ze struktury wiadomości, bez pobierania ich zawartości. */
async function describeFiles(client: ImapFlow, folder: string, uids: number[]): Promise<MessageFiles[]> {
  const lock = await client.getMailboxLock(folder, { readOnly: true });
  try {
    const messages: MessageFiles[] = [];
    for await (const { uid, envelope, internalDate, bodyStructure } of client.fetch(
      uids,
      { uid: true, envelope: true, internalDate: true, bodyStructure: true },
      { uid: true },
    )) {
      messages.push({
        folder,
        uid,
        subject: envelope?.subject ?? "",
        from: addresses(envelope?.from)[0] ?? null,
        to: addresses(envelope?.to),
        date: firstDate(envelope?.date, internalDate).toISOString(),
        files: fileParts(bodyStructure).map(toFile),
      });
    }
    return messages;
  } finally {
    lock.release();
  }
}

/** Strona spisu plików z jednego folderu albo z Odebranych, Wysłanych i Archiwum razem, w jednym połączeniu. */
export async function listFiles(
  config: MailboxConfig,
  policy: HostPolicy,
  { folder, since, page, pageSize }: FilesQuery,
): Promise<FilesPage> {
  return withImap(config, policy, async (client) => {
    const folders = folder ? [folder] : mainFolders(await client.list());
    const found: FoundMessage[] = [];
    const errors: unknown[] = [];
    for (const path of folders) {
      // Jeden uszkodzony folder nie zabiera plików z pozostałych
      try {
        found.push(...(await findInFolder(client, path, since ? new Date(since) : undefined)));
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length > 0 && errors.length === folders.length) throw errors[0];

    found.sort((a, b) => b.receivedAt - a.receivedAt || b.uid - a.uid);
    const shown = found.slice((page - 1) * pageSize, page * pageSize);
    const described = new Map<string, MessageFiles>();
    for (const path of new Set(shown.map((message) => message.folder))) {
      const uids = shown.flatMap((message) => (message.folder === path ? [message.uid] : []));
      for (const message of await describeFiles(client, path, uids)) described.set(`${path}\0${message.uid}`, message);
    }
    const messages = shown.flatMap(({ folder: path, uid }) => described.get(`${path}\0${uid}`) ?? []);
    return { messages: messages.filter(({ files }) => files.length > 0), total: found.length, page, pageSize };
  });
}
