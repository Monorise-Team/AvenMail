import {
  MAX_SUMMARY_REFERENCES,
  type Address,
  type Attachment,
  type BatchRequest,
  type BatchResult,
  type DraftResult,
  type Folder,
  type FolderRole,
  type Message,
  type MessagePage,
  type MessageRef,
  type MessageSummary,
} from "@aven/contracts";
import {
  ImapFlow,
  type FetchMessageObject,
  type FetchQueryObject,
  type ListResponse,
  type MessageStructureObject,
} from "imapflow";
import { simpleParser, type AddressObject, type Attachment as ParsedAttachment, type ParsedMail } from "mailparser";
import { composeMessage, type ComposableMessage } from "./compose.js";
import { MailError, toMailError } from "./errors.js";
import { resolveMailHost, type HostPolicy } from "./hosts.js";
import { searchQuery } from "./search.js";
import { parseMessage, previewText } from "./text.js";
import { parseMessageIds, parseThreadHeaders, trimReferences } from "./threads.js";
import type { AttachmentContent, MailboxConfig } from "./types.js";
import { isJunk, unsubscribeOptions } from "./unsubscribe.js";

const TIMEOUT_MS = 20_000;
/** Ile bajtów źródła pobrać na podgląd wiadomości w liście. */
const PREVIEW_BYTES = 6_144;
/** Obrazy z załączników wstawiamy w HTML tylko do tej łącznej wielkości. */
const INLINE_IMAGES_LIMIT = 4 * 1024 * 1024;

const SUMMARY_FIELDS: FetchQueryObject = {
  uid: true,
  flags: true,
  envelope: true,
  bodyStructure: true,
  internalDate: true,
  size: true,
  // Osobno od początku źródła, bo długie nagłówki potrafią wypchnąć References poza pierwsze 6 KB
  headers: ["references", "in-reply-to"],
  source: { start: 0, maxLength: PREVIEW_BYTES },
};

/**
 * Jedno połączenie IMAP na jedno zadanie: łączy się, wykonuje `task` i zawsze się wylogowuje. Hasło
 * trafia tylko do biblioteki IMAP, nigdy do logów (logger wyłączony).
 */
export async function withImap<T>(
  config: MailboxConfig,
  policy: HostPolicy,
  task: (client: ImapFlow) => Promise<T>,
): Promise<T> {
  const { host, port, security } = config.imap;
  if (security === "none" && !policy.allowInsecure) {
    throw new MailError("VALIDATION_FAILED", "Połączenie IMAP bez szyfrowania jest wyłączone");
  }
  const address = await resolveMailHost(host, port, "imap", policy);
  const client = new ImapFlow({
    host: address,
    port,
    secure: security === "ssl",
    doSTARTTLS: security === "starttls" ? true : security === "none" ? false : undefined,
    servername: host,
    auth: { user: config.username || config.email, pass: config.password },
    logger: false,
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: 60_000,
    tls: { servername: host, rejectUnauthorized: true, minVersion: "TLSv1.2" },
  });
  // Błąd po zalogowaniu (np. zerwane połączenie) nie może zatrzymać procesu serwera
  client.on("error", () => {});
  try {
    await client.connect();
  } catch (error) {
    throw toMailError(error, "IMAP");
  }
  try {
    return await task(client);
  } catch (error) {
    throw toMailError(error, "IMAP");
  } finally {
    await client.logout().catch(() => client.close());
  }
}

// ── Foldery ─────────────────────────────────────────────────────────────────

const SPECIAL_USE: Record<string, FolderRole> = {
  "\\Inbox": "inbox",
  "\\Sent": "sent",
  "\\Drafts": "drafts",
  "\\Trash": "trash",
  "\\Junk": "junk",
  "\\Archive": "archive",
  "\\Flagged": "flagged",
  "\\All": "all",
};

const NAME_ROLES: [RegExp, FolderRole][] = [
  [/^(sent|sent items|sent mail|sent messages|wys[lł]ane|elementy wys[lł]ane)$/i, "sent"],
  [/^(drafts?|szkice|kopie robocze|wersje robocze)$/i, "drafts"],
  [/^(trash|deleted|deleted items|deleted messages|bin|kosz|elementy usuni[eę]te)$/i, "trash"],
  [/^(junk|junk e-?mail|spam|wiadomo[sś]ci-?[sś]mieci)$/i, "junk"],
  [/^(archive|archives|archiwum)$/i, "archive"],
];

/** Rola folderu: ze znacznika serwera (SPECIAL-USE), a gdy go nie ma, z typowej nazwy. */
export function folderRole(folder: Pick<ListResponse, "path" | "name" | "specialUse">): FolderRole | null {
  if (folder.path.toUpperCase() === "INBOX") return "inbox";
  if (folder.specialUse && SPECIAL_USE[folder.specialUse]) return SPECIAL_USE[folder.specialUse]!;
  return NAME_ROLES.find(([pattern]) => pattern.test(folder.name))?.[1] ?? null;
}

const ROLE_ORDER: FolderRole[] = ["inbox", "flagged", "drafts", "sent", "archive", "junk", "trash", "all"];

export async function listFolders(config: MailboxConfig, policy: HostPolicy): Promise<Folder[]> {
  return withImap(config, policy, async (client) => {
    const list = await client.list({ statusQuery: { messages: true, unseen: true, uidNext: true } });
    const folders = list
      .filter((folder) => !folder.flags.has("\\Noselect") && !folder.flags.has("\\NonExistent"))
      .map((folder): Folder => ({
        path: folder.path,
        name: folder.name,
        role: folderRole(folder),
        delimiter: folder.delimiter ?? null,
        total: folder.status?.messages ?? 0,
        unread: folder.status?.unseen ?? 0,
        uidNext: folder.status?.uidNext,
      }));
    const rank = (folder: Folder) => (folder.role ? ROLE_ORDER.indexOf(folder.role) : ROLE_ORDER.length);
    return folders.sort((a, b) => rank(a) - rank(b) || a.path.localeCompare(b.path, "pl"));
  });
}

export async function findFolder(client: ImapFlow, role: FolderRole): Promise<string | null> {
  const list = await client.list();
  return list.find((folder) => folderRole(folder) === role)?.path ?? null;
}

// ── Wiadomości ──────────────────────────────────────────────────────────────

function addresses(list: { name?: string; address?: string }[] | undefined): Address[] {
  return (list ?? [])
    .filter((entry) => entry.address)
    .map((entry) => ({ name: entry.name?.trim() || null, address: entry.address! }));
}

/** Czy wiadomość ma pliki; obraz wstawiony w treść (część `multipart/related` z Content-ID) nim nie jest. */
function hasAttachments(node: MessageStructureObject | undefined, parent = ""): boolean {
  if (!node) return false;
  if (node.disposition === "attachment") return true;
  const type = node.type?.toLowerCase() ?? "";
  if (node.childNodes?.length) return node.childNodes.some((child) => hasAttachments(child, type));
  if (parent === "multipart/related" && node.id && type.startsWith("image/")) return false;
  return Boolean(node.dispositionParameters?.filename || node.parameters?.name) && !type.startsWith("text/");
}

/** Wiadomość z początku źródła, które mogło się uciąć w dowolnym miejscu; błąd parsowania daje `null`. */
async function parseStart(source: Buffer | undefined): Promise<ParsedMail | null> {
  if (!source?.length) return null;
  try {
    return await parseMessage(source, { skipHtmlToText: false, skipImageLinks: true, skipTextLinks: true });
  } catch {
    return null;
  }
}

function preview(parsed: ParsedMail | null): string | null {
  if (!parsed) return null;
  const text = parsed.text || (parsed.html ? parsed.html.replace(/<[^>]+>/g, " ") : "");
  // Ostatni znak uciętego źródła mógł się nie zmieścić w całości
  return previewText(text.replace(/\ufffd+\s*$/, ""));
}

/** Nagłówek z polskimi literami bez kodowania psuje serwer albo biblioteka IMAP; w źródle jest cały. */
const isDamaged = (value: string | null | undefined): boolean => /[?\ufffd]/.test(value ?? "");

function repairedAddresses(list: Address[], source: AddressObject | AddressObject[] | undefined): Address[] {
  if (!list.some(({ name }) => isDamaged(name))) return list;
  const repaired = parsedAddresses(source);
  return repaired.length === list.length ? repaired : list;
}

/** Data od nadawcy, a gdy jest uszkodzona, data przyjęcia przez serwer. Jedna zła data nie może zepsuć całej listy. */
function firstDate(...values: (Date | string | undefined)[]): Date {
  const dates = values.map((value) => new Date(value ?? NaN));
  return dates.find((date) => !Number.isNaN(date.getTime())) ?? new Date(0);
}

function toSummary(message: FetchMessageObject, parsed: ParsedMail | null): MessageSummary {
  const envelope = message.envelope;
  const flags = message.flags ?? new Set<string>();
  const thread = parseThreadHeaders(message.headers);
  const messageId = parseMessageIds(envelope?.messageId)[0] ?? (envelope?.messageId?.trim() || null);
  const envelopeInReplyTo = parseMessageIds(envelope?.inReplyTo)[0] ?? null;
  return {
    uid: message.uid,
    messageId,
    inReplyTo: thread.inReplyTo ?? envelopeInReplyTo,
    references: trimReferences(thread.references, MAX_SUMMARY_REFERENCES),
    subject: (isDamaged(envelope?.subject) && parsed?.subject) || (envelope?.subject ?? ""),
    from: repairedAddresses(addresses(envelope?.from), parsed?.from)[0] ?? null,
    to: repairedAddresses(addresses(envelope?.to), parsed?.to),
    date: firstDate(envelope?.date, message.internalDate).toISOString(),
    seen: flags.has("\\Seen"),
    flagged: flags.has("\\Flagged"),
    answered: flags.has("\\Answered"),
    draft: flags.has("\\Draft"),
    hasAttachments: hasAttachments(message.bodyStructure),
    preview: preview(parsed),
    size: message.size ?? 0,
  };
}

export async function fetchSummaries(
  client: ImapFlow,
  range: string | number[],
  options?: { uid?: boolean },
): Promise<MessageSummary[]> {
  const fetched: FetchMessageObject[] = [];
  for await (const message of client.fetch(range, SUMMARY_FIELDS, options)) {
    fetched.push(message);
  }
  const summaries = await Promise.all(
    fetched.map(async (message) => toSummary(message, await parseStart(message.source))),
  );
  // Serwer układa folder według dodania, więc przeniesiona albo cofnięta starsza wiadomość byłaby na górze strony
  return summaries.sort((a, b) => Date.parse(b.date) - Date.parse(a.date) || b.uid - a.uid);
}

/** Strona wiadomości w folderze: ostatnio dodane na serwerze, w kolejności od najnowszej daty. */
export async function listMessages(
  config: MailboxConfig,
  policy: HostPolicy,
  { folder, page, pageSize }: { folder: string; page: number; pageSize: number },
): Promise<MessagePage> {
  return withImap(config, policy, async (client) => {
    const lock = await client.getMailboxLock(folder, { readOnly: true });
    try {
      const total = client.mailbox ? client.mailbox.exists : 0;
      const end = total - (page - 1) * pageSize;
      if (end < 1) return { folder, messages: [], total, page, pageSize };
      const start = Math.max(1, end - pageSize + 1);
      const messages = await fetchSummaries(client, `${start}:${end}`);
      return { folder, messages, total, page, pageSize };
    } finally {
      lock.release();
    }
  });
}

/** Szuka wiadomości w folderze na serwerze poczty (IMAP SEARCH), od najnowszych UID. */
export async function searchMessages(
  config: MailboxConfig,
  policy: HostPolicy,
  { folder, query, page, pageSize }: { folder: string; query: string; page: number; pageSize: number },
): Promise<MessagePage> {
  const criteria = searchQuery(query);
  if (!criteria) return { folder, messages: [], total: 0, page, pageSize };
  return withImap(config, policy, async (client) => {
    const lock = await client.getMailboxLock(folder, { readOnly: true });
    try {
      const found = await client.search(criteria, { uid: true });
      if (!found) {
        throw new MailError("MAIL_REJECTED", "IMAP: serwer odrzucił wyszukiwanie");
      }
      const uids = [...found].sort((a, b) => b - a);
      const total = uids.length;
      const start = (page - 1) * pageSize;
      const pageUids = uids.slice(start, start + pageSize);
      if (pageUids.length === 0) return { folder, messages: [], total, page, pageSize };
      const messages = await fetchSummaries(client, pageUids, { uid: true });
      return { folder, messages, total, page, pageSize };
    } finally {
      lock.release();
    }
  });
}

function parsedAddresses(value: AddressObject | AddressObject[] | undefined): Address[] {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list.flatMap((entry) =>
    entry.value
      .filter((item) => item.address)
      .map((item) => ({ name: item.name?.trim() || null, address: item.address! })),
  );
}

/**
 * Obrazy z załączników (cid:) zamienione na data: URI, żeby HTML pokazał je bez dostępu do serwera. `shown` to
 * załączniki, które naprawdę widać w treści; reszta zostaje na liście plików (np. PDF z Apple Mail ma `inline`).
 * Limit liczy każde użycie obrazu, bo jeden plik wstawiony tysiąc razy dałby ogromną treść.
 */
function inlineImages({ html, attachments }: ParsedMail): { html: string | null; shown: Set<ParsedAttachment> } {
  const shown = new Set<ParsedAttachment>();
  if (typeof html !== "string") return { html: null, shown };
  const images = new Map(
    attachments.flatMap((item) => (item.cid && item.contentType.startsWith("image/") ? [[item.cid, item]] : [])),
  );
  let budget = INLINE_IMAGES_LIMIT;
  const result = html.replace(/\bcid:([^'"\s)]{1,256})/g, (link, cid: string) => {
    const image = images.get(cid);
    if (!image || image.size > budget) return link;
    budget -= image.size;
    shown.add(image);
    return `data:${image.contentType};base64,${image.content.toString("base64")}`;
  });
  return { html: result, shown };
}

/** Numer części z plikiem; wiadomość, która cała jest plikiem, ma jedną część. */
const attachmentId = (attachment: ParsedAttachment): string => attachment.partId ?? "1";

/** Wiadomość dołączona do wiadomości zwykle nie ma nazwy pliku, a bez końcówki `.eml` trudno ją otworzyć. */
const attachmentFilename = ({ filename, contentType }: ParsedAttachment): string | null =>
  filename ?? (contentType === "message/rfc822" ? "wiadomość.eml" : null);

/** Lista załączników z wiadomości sparsowanej przez `mailparser`, z numerami części jak w IMAP. */
function parsedAttachmentsList(parsed: ParsedMail, shown: ReadonlySet<ParsedAttachment> = new Set()): Attachment[] {
  return parsed.attachments.map((attachment) => ({
    id: attachmentId(attachment),
    filename: attachmentFilename(attachment),
    contentType: attachment.contentType,
    size: attachment.size,
    inline: shown.has(attachment),
  }));
}

/** Cała wiadomość: treść HTML i tekst, adresy, lista załączników (bez ich zawartości). */
export async function getMessage(
  config: MailboxConfig,
  policy: HostPolicy,
  { folder, uid }: { folder: string; uid: number },
): Promise<Message> {
  return withImap(config, policy, async (client) => {
    const lock = await client.getMailboxLock(folder, { readOnly: true });
    try {
      const message = await client.fetchOne(
        String(uid),
        { uid: true, flags: true, envelope: true, bodyStructure: true, internalDate: true, size: true, source: true },
        { uid: true },
      );
      if (!message || !message.source) throw new MailError("NOT_FOUND", `Nie ma wiadomości ${uid} w ${folder}`);
      const parsed = await parseMessage(message.source, { keepCidLinks: true });
      const summary = toSummary(message, parsed);
      const references = Array.isArray(parsed.references)
        ? parsed.references
        : parsed.references
          ? [parsed.references]
          : [];
      const { html, shown } = inlineImages(parsed);
      const attachments = parsedAttachmentsList(parsed, shown);
      const text = parsed.text?.trim() ? parsed.text : null;
      const rawHeaders = parsed.headerLines.map(({ line }) => line).join("\r\n");
      const unsubscribe = unsubscribeOptions(rawHeaders, config.imap.host, policy);
      return {
        ...summary,
        subject: parsed.subject ?? summary.subject,
        hasAttachments: attachments.some((attachment) => !attachment.inline),
        cc: parsedAddresses(parsed.cc),
        bcc: parsedAddresses(parsed.bcc),
        replyTo: parsedAddresses(parsed.replyTo),
        inReplyTo: parsed.inReplyTo ?? null,
        references,
        html,
        text,
        attachments,
        ...(unsubscribe.length > 0 && !(await isJunk(client, folder)) ? { unsubscribe } : {}),
      };
    } finally {
      lock.release();
    }
  });
}

const toContent = (attachment: ParsedAttachment): AttachmentContent => ({
  filename: attachmentFilename(attachment),
  contentType: attachment.contentType,
  content: attachment.content,
});

/**
 * Pobiera z serwera tylko części z plikami, bo miniatura jednego zdjęcia nie powinna ściągać całej wiadomości z
 * dziesięcioma. Nagłówki części czyta ten sam parser co całą wiadomość, więc nazwy i typy są identyczne. `null`, gdy
 * którejś części nie da się tak odczytać, także gdy serwer odrzuca pytanie o nią.
 */
async function fetchParts(client: ImapFlow, uid: number, ids: readonly string[]): Promise<AttachmentContent[] | null> {
  const message = await client
    .fetchOne(
      String(uid),
      { uid: true, bodyParts: [...new Set(ids)].flatMap((id) => [`${id}.mime`, id]) },
      { uid: true },
    )
    .catch((error: unknown) => {
      if (error instanceof Error && "responseStatus" in error) return false as const;
      throw error;
    });
  const files: AttachmentContent[] = [];
  for (const id of ids) {
    const headers = message && message.bodyParts?.get(`${id}.mime`)?.toString("latin1").trimEnd();
    const body = message && message.bodyParts?.get(id);
    if (!headers || !body || /^content-type:\s*multipart\//im.test(headers)) return null;
    const { attachments } = await simpleParser(Buffer.concat([Buffer.from(`${headers}\r\n\r\n`, "latin1"), body]));
    if (attachments.length !== 1) return null;
    files.push(toContent(attachments[0]!));
  }
  return files;
}

/** Pliki z wiadomości w kolejności `ids`; brak któregoś to `NOT_FOUND`. */
export async function getAttachments(
  config: MailboxConfig,
  policy: HostPolicy,
  { folder, uid, ids }: { folder: string; uid: number; ids: readonly string[] },
): Promise<AttachmentContent[]> {
  return withImap(config, policy, async (client) => {
    const lock = await client.getMailboxLock(folder, { readOnly: true });
    try {
      const parts = await fetchParts(client, uid, ids);
      if (parts) return parts;
      const message = await client.fetchOne(String(uid), { uid: true, source: true }, { uid: true });
      if (!message || !message.source) throw new MailError("NOT_FOUND", `Nie ma wiadomości ${uid} w ${folder}`);
      const { attachments } = await simpleParser(message.source, { keepCidLinks: true });
      return ids.map((id) => {
        const attachment = attachments.find((item) => attachmentId(item) === id);
        if (!attachment) throw new MailError("NOT_FOUND", `Wiadomość ${uid} nie ma załącznika ${id}`);
        return toContent(attachment);
      });
    } finally {
      lock.release();
    }
  });
}

/** Archiwum skrzynki, w Gmailu „Cała poczta”; gdy nie ma żadnego z nich, zakłada `Archive`. */
async function resolveArchiveFolder(client: ImapFlow): Promise<string> {
  const existing = (await findFolder(client, "archive")) ?? (await findFolder(client, "all"));
  if (existing) return existing;
  return (await client.mailboxCreate("Archive")).path || "Archive";
}

/**
 * Jedno działanie na wielu wiadomościach z folderu, w jednym połączeniu i jednym poleceniu IMAP. Usuwanie przenosi do
 * kosza, a z kosza albo bez kosza usuwa na stałe.
 */
export async function changeMessages(
  config: MailboxConfig,
  policy: HostPolicy,
  { folder, uids, action }: BatchRequest,
): Promise<BatchResult> {
  const range = uids.join(",");
  const byUid = { uid: true };
  return withImap(config, policy, async (client) => {
    let target: string | null = null;
    if (action.type === "move") target = action.to;
    else if (action.type === "archive") target = await resolveArchiveFolder(client);
    else if (action.type === "delete") target = await findFolder(client, "trash");

    const lock = await client.getMailboxLock(folder);
    try {
      if (action.type === "flags") {
        const { seen, flagged } = action;
        for (const [flag, on] of [["\\Seen", seen] as const, ["\\Flagged", flagged] as const]) {
          if (on === true) await client.messageFlagsAdd(range, [flag], byUid);
          if (on === false) await client.messageFlagsRemove(range, [flag], byUid);
        }
        return { moved: null, permanently: false };
      }
      if (target && target !== folder) {
        const moved = await client.messageMove(range, target, byUid);
        if (!moved) throw new MailError("NOT_FOUND", `Nie udało się przenieść wiadomości ${range} do ${target}`);
        return { moved: { folder: target, uids: [...(moved.uidMap?.values() ?? [])] }, permanently: false };
      }
      if (action.type !== "delete") return { moved: null, permanently: false };
      if (!(await client.messageDelete(range, byUid))) {
        throw new MailError("NOT_FOUND", `Nie udało się usunąć wiadomości ${range} z ${folder}`);
      }
      return { moved: null, permanently: true };
    } finally {
      lock.release();
    }
  });
}

/** Dopisuje wysłaną wiadomość do folderu Wysłane; zwraca false, gdy folderu nie ma. */
export async function appendToSent(config: MailboxConfig, policy: HostPolicy, raw: Buffer): Promise<boolean> {
  return withImap(config, policy, async (client) => {
    const sent = await findFolder(client, "sent");
    if (!sent) return false;
    await client.append(sent, raw, ["\\Seen"]);
    return true;
  });
}

async function resolveDraftsFolder(client: ImapFlow): Promise<string> {
  const existing = await findFolder(client, "drafts");
  if (existing) return existing;
  try {
    const created = await client.mailboxCreate("Drafts");
    return created.path || "Drafts";
  } catch (error) {
    // Równoległy zapis mógł już utworzyć folder Drafts
    const retry = await findFolder(client, "drafts");
    if (retry) return retry;
    throw error;
  }
}

/** Usuwa na stałe wyłącznie wiadomość, która leży w folderze wersji roboczych i ma flagę `\Draft`. */
async function removeDraftIfValid(client: ImapFlow, draftsFolder: string, ref: MessageRef): Promise<boolean> {
  if (ref.folder !== draftsFolder) return false;
  const lock = await client.getMailboxLock(draftsFolder);
  try {
    const existing = await client.fetchOne(String(ref.uid), { uid: true, flags: true }, { uid: true });
    if (!existing || !existing.flags?.has("\\Draft")) return false;
    await client.messageDelete(String(ref.uid), { uid: true });
    return true;
  } finally {
    lock.release();
  }
}

/**
 * Zapisuje wersję roboczą w folderze wersji roboczych IMAP (tworzy `Drafts`, gdy go nie ma).
 * Po zapisaniu nowej wersji usuwa poprzednią, jeśli leży w tym samym folderze i ma flagę `\Draft`.
 */
export async function saveDraft(
  config: MailboxConfig,
  policy: HostPolicy,
  request: ComposableMessage & { replaces?: MessageRef },
  attachments: readonly AttachmentContent[] = [],
): Promise<DraftResult> {
  const { messageId, raw } = await composeMessage(config, request, attachments, { keepBcc: true });
  const parsed = await simpleParser(raw, { keepCidLinks: true });
  // Aplikacja łączy zapisane pliki ze swoją listą po kolejności, a obrazów z treści na niej nie ma
  const storedAttachments = parsedAttachmentsList(parsed, inlineImages(parsed).shown).filter(({ inline }) => !inline);

  return withImap(config, policy, async (client) => {
    const folder = await resolveDraftsFolder(client);
    const appended = await client.append(folder, raw, ["\\Draft", "\\Seen"]);
    if (!appended) {
      throw new MailError("MAIL_REJECTED", "IMAP: serwer odrzucił zapis wersji roboczej");
    }

    let uid = typeof appended.uid === "number" && appended.uid > 0 ? appended.uid : 0;
    if (!uid) {
      const lock = await client.getMailboxLock(folder, { readOnly: true });
      try {
        const found = await client.search({ header: { "message-id": messageId } }, { uid: true });
        if (found && found.length > 0) uid = Math.max(...found);
      } finally {
        lock.release();
      }
    }
    if (!uid) {
      throw new MailError("MAIL_REJECTED", "IMAP: nie udało się ustalić identyfikatora wersji roboczej");
    }

    if (request.replaces && (request.replaces.folder !== folder || request.replaces.uid !== uid)) {
      await removeDraftIfValid(client, folder, request.replaces).catch(() => false);
    }

    return { folder, uid, attachments: storedAttachments };
  });
}

/** Usuwa na stałe jedną wersję roboczą; odmawia dla wiadomości spoza folderu wersji roboczych albo bez `\Draft`. */
export async function deleteDraft(config: MailboxConfig, policy: HostPolicy, ref: MessageRef): Promise<void> {
  await withImap(config, policy, async (client) => {
    const drafts = await findFolder(client, "drafts");
    if (!drafts || !(await removeDraftIfValid(client, drafts, ref))) {
      throw new MailError("NOT_FOUND", `Nie ma wersji roboczej ${ref.uid} w ${ref.folder}`);
    }
  });
}
