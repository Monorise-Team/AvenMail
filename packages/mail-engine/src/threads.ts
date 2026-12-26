import { MAX_THREAD_MESSAGES, type FolderRole, type MessageSummary, type ThreadMessage } from "@aven/contracts";
import type { ImapFlow, ListResponse, SearchObject } from "imapflow";
import { MailError } from "./errors.js";
import type { HostPolicy } from "./hosts.js";
import { fetchSummaries, folderRole, withImap } from "./imap.js";
import type { MailboxConfig } from "./types.js";

/** RFC 5322 ogranicza długość pojedynczej linii nagłówka i identyfikatora do 998 znaków. */
const MAX_MESSAGE_ID_LENGTH = 998;
/** Tyle identyfikatorów z otwartej wiadomości używamy w zapytaniu IMAP SEARCH. */
const MAX_THREAD_SEARCH_IDS = 20;

// W nawiasach wystarczy jedno słowo, bo część programów tworzy identyfikatory bez `@`
const BRACKETED_ID = /^[^\s\p{Cc}<>]+$/u;
const BARE_ID = /^[^\s\p{Cc}<>()@,;:"[\]]+@[^\s\p{Cc}<>()@,;:"[\]]+$/u;
const TOKEN_PATTERN = /<([^<>]*)>|([^\s<>]+)/g;

const EXCLUDED_ROLES: ReadonlySet<FolderRole> = new Set(["drafts", "trash", "junk"]);

/**
 * Wyciąga identyfikatory wiadomości z nagłówków `Message-ID`, `In-Reply-To` albo `References`:
 * obsługuje zawinięte linie, brak nawiasów kątowych, odrzuca śmieci i identyfikatory dłuższe niż 998 znaków.
 */
export function parseMessageIds(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const unfolded = raw.replace(/\r?\n[ \t]+/g, " ");
  const result: string[] = [];
  const seen = new Set<string>();

  for (const match of unfolded.matchAll(TOKEN_PATTERN)) {
    const bracketed = match[1];
    const bare = match[2];
    const inner = bracketed !== undefined ? bracketed.trim() : bare!.trim();
    const valid = bracketed !== undefined ? BRACKETED_ID.test(inner) : BARE_ID.test(inner);
    if (!valid) continue;
    const id = `<${inner}>`;
    if (id.length > MAX_MESSAGE_ID_LENGTH || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result;
}

/** Zachowuje pierwszy identyfikator i końcowe `limit - 1`, żeby nie zgubić początku ani ostatnich odpowiedzi. */
export function trimReferences(ids: readonly string[], limit: number): string[] {
  if (ids.length <= limit) return [...ids];
  if (limit <= 1) return ids.slice(0, Math.max(0, limit));
  return [ids[0]!, ...ids.slice(-(limit - 1))];
}

/** Odczytuje `In-Reply-To` i `References` z nagłówków zwróconych przez IMAP (`message.headers`). */
export function parseThreadHeaders(headers: Buffer | undefined): { inReplyTo: string | null; references: string[] } {
  if (!headers?.length) return { inReplyTo: null, references: [] };
  const head = headers.toString("latin1").split(/\r?\n\r?\n/, 1)[0] ?? "";
  const lines: string[] = [];
  for (const line of head.split(/\r?\n/)) {
    if (!line) continue;
    if (/^[ \t]/.test(line) && lines.length > 0) {
      lines[lines.length - 1] = `${lines[lines.length - 1]!} ${line.trim()}`;
    } else {
      lines.push(line);
    }
  }

  const referencesParts: string[] = [];
  const inReplyToParts: string[] = [];
  for (const line of lines) {
    const lower = line.toLowerCase();
    if (lower.startsWith("references:")) referencesParts.push(line.slice("references:".length));
    else if (lower.startsWith("in-reply-to:")) inReplyToParts.push(line.slice("in-reply-to:".length));
  }

  const inReplyTo = parseMessageIds(inReplyToParts.join(" "))[0] ?? null;
  const references = parseMessageIds(referencesParts.join(" "));
  return { inReplyTo, references };
}

/** Buduje kryterium IMAP SEARCH dla rozmowy: dowolny z `ids` w `Message-ID`/`In-Reply-To` oraz korzeń/własny w `References`. */
export function buildThreadSearchQuery(ids: readonly string[], selfId: string | null): SearchObject {
  const clauses: SearchObject[] = [];
  for (const id of ids) {
    clauses.push({ header: { "message-id": id } });
    clauses.push({ header: { "in-reply-to": id } });
  }
  const rootId = ids[0];
  if (rootId) clauses.push({ header: { references: rootId } });
  if (selfId && selfId !== rootId) clauses.push({ header: { references: selfId } });
  return { or: clauses };
}

function isLinked(message: MessageSummary, idSet: ReadonlySet<string>): boolean {
  const own = parseMessageIds(message.messageId)[0] ?? message.messageId;
  if (own && idSet.has(own)) return true;
  const reply = parseMessageIds(message.inReplyTo)[0] ?? message.inReplyTo;
  if (reply && idSet.has(reply)) return true;
  return message.references.some((raw) => {
    const ref = parseMessageIds(raw)[0] ?? raw;
    return idSet.has(ref);
  });
}

function selectExtraFolders(list: readonly ListResponse[], openedFolder: string): string[] {
  const selectable = list.filter((item) => !item.flags.has("\\Noselect") && !item.flags.has("\\NonExistent"));
  const roleByPath = new Map<string, FolderRole | null>();
  const firstByRole = new Map<FolderRole, string>();

  for (const item of selectable) {
    const role = folderRole(item);
    roleByPath.set(item.path, role);
    if (role && !firstByRole.has(role)) firstByRole.set(role, item.path);
  }

  const candidates = [
    firstByRole.get("inbox"),
    firstByRole.get("sent"),
    firstByRole.get("archive") ?? firstByRole.get("all"),
  ];

  const folders: string[] = [];
  const seen = new Set<string>([openedFolder]);
  for (const path of candidates) {
    if (!path || seen.has(path)) continue;
    const role = roleByPath.get(path);
    if (role && EXCLUDED_ROLES.has(role)) continue;
    seen.add(path);
    folders.push(path);
  }
  return folders;
}

async function searchFolder(
  client: ImapFlow,
  folder: string,
  criteria: SearchObject,
  idSet: ReadonlySet<string>,
): Promise<ThreadMessage[]> {
  const found = await client.search(criteria, { uid: true });
  if (!found || found.length === 0) return [];
  const newestUids = [...found].sort((a, b) => b - a).slice(0, MAX_THREAD_MESSAGES);
  const summaries = await fetchSummaries(client, newestUids, { uid: true });
  // IMAP HEADER dopasowuje podciągi, więc w kodzie sprawdzamy pełną zgodność identyfikatorów
  return summaries.filter((summary) => isLinked(summary, idSet)).map((summary) => ({ ...summary, folder }));
}

/**
 * Pobiera wiadomości tej samej rozmowy w jednym połączeniu IMAP: najpierw z otwartego folderu,
 * potem z Odebranych, Wysłanych i Archiwum (albo „Całej poczty”, gdy nie ma Archiwum).
 * Wynik jest posortowany od najstarszej do najnowszej, ma najwyżej 100 wiadomości i zawsze zawiera otwartą.
 */
export async function getThread(
  config: MailboxConfig,
  policy: HostPolicy,
  { folder, uid }: { folder: string; uid: number },
): Promise<ThreadMessage[]> {
  return withImap(config, policy, async (client) => {
    let opened: MessageSummary;
    let searchIds: string[];
    let selfId: string | null;
    let idSet: Set<string>;
    const collected: ThreadMessage[] = [];

    const openedLock = await client.getMailboxLock(folder, { readOnly: true });
    try {
      const [first] = await fetchSummaries(client, [uid], { uid: true });
      if (!first) throw new MailError("NOT_FOUND", `Nie ma wiadomości ${uid} w ${folder}`);
      opened = first;
      selfId = parseMessageIds(opened.messageId)[0] ?? null;

      const rawIds: string[] = [];
      for (const candidate of [
        ...opened.references,
        ...(opened.inReplyTo ? [opened.inReplyTo] : []),
        ...(selfId ? [selfId] : []),
      ]) {
        const normalized = parseMessageIds(candidate)[0] ?? candidate.trim();
        if (normalized && !rawIds.includes(normalized)) rawIds.push(normalized);
      }

      if (rawIds.length === 0) return [{ ...opened, folder }];
      searchIds = trimReferences(rawIds, MAX_THREAD_SEARCH_IDS);
      idSet = new Set(searchIds);

      const criteria = buildThreadSearchQuery(searchIds, selfId);
      const openedMatches = await searchFolder(client, folder, criteria, idSet);
      collected.push({ ...opened, folder }, ...openedMatches);
    } finally {
      openedLock.release();
    }

    const criteria = buildThreadSearchQuery(searchIds, selfId);
    const extraFolders = selectExtraFolders(await client.list(), folder);
    for (const path of extraFolders) {
      // Jeden uszkodzony folder nie może ukryć całej rozmowy
      try {
        const lock = await client.getMailboxLock(path, { readOnly: true });
        try {
          collected.push(...(await searchFolder(client, path, criteria, idSet)));
        } finally {
          lock.release();
        }
      } catch {
        continue;
      }
    }

    const seenMessageIds = new Set<string>();
    const seenFolderUids = new Set<string>();
    const unique: ThreadMessage[] = [];

    for (const item of collected) {
      const isOpened = item.folder === folder && item.uid === uid;
      if (item.draft && !isOpened) continue;
      const locationKey = `${item.folder}\0${item.uid}`;
      if (seenFolderUids.has(locationKey)) continue;
      const normalizedId = parseMessageIds(item.messageId)[0] ?? item.messageId;
      if (normalizedId) {
        if (seenMessageIds.has(normalizedId)) continue;
        seenMessageIds.add(normalizedId);
      }
      seenFolderUids.add(locationKey);
      unique.push(item);
    }

    unique.sort((a, b) => Date.parse(a.date) - Date.parse(b.date) || a.uid - b.uid);
    if (unique.length <= MAX_THREAD_MESSAGES) return unique;

    const sliced = unique.slice(-MAX_THREAD_MESSAGES);
    if (sliced.some((item) => item.folder === folder && item.uid === uid)) return sliced;
    const openedItem = unique.find((item) => item.folder === folder && item.uid === uid)!;
    return [openedItem, ...unique.slice(-(MAX_THREAD_MESSAGES - 1))];
  });
}
