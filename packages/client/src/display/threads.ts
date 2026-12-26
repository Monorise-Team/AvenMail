import type { FolderRole, MessageSummary } from "@aven/contracts";
import { listPerson } from "./format.js";

/** Jedna rozmowa na liście: najnowsza wiadomość oraz wszystkie jej wiadomości w folderze od najnowszej. */
export interface Thread {
  latest: MessageSummary;
  messages: readonly MessageSummary[];
}

function normalizeThreadId(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let value = raw.trim();
  if (value.startsWith("<") && value.endsWith(">")) value = value.slice(1, -1).trim();
  return value || null;
}

function messageThreadIds(message: Pick<MessageSummary, "messageId" | "inReplyTo" | "references">): string[] {
  const ids: string[] = [];
  for (const raw of [message.messageId, message.inReplyTo, ...message.references]) {
    const id = normalizeThreadId(raw);
    if (id) ids.push(id);
  }
  return ids;
}

/**
 * Grupuje wiadomości w rozmowy wyłącznie po identyfikatorach `Message-ID`, `In-Reply-To` i `References`
 * (iteracyjny union-find bez rekurencji). Nigdy nie łączy po temacie. Wersje robocze zostają osobno.
 * Kolejność rozmów odpowiada pozycji ich najnowszej wiadomości w `messages`.
 */
export function groupThreads(messages: readonly MessageSummary[]): Thread[] {
  const count = messages.length;
  if (count === 0) return [];

  const parent = new Int32Array(count);
  const rank = new Int32Array(count);
  for (let i = 0; i < count; i++) parent[i] = i;

  const find = (index: number): number => {
    let root = index;
    while (parent[root] !== root) root = parent[root]!;
    let current = index;
    while (current !== root) {
      const next = parent[current]!;
      parent[current] = root;
      current = next;
    }
    return root;
  };

  const union = (a: number, b: number): void => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA === rootB) return;
    if (rank[rootA]! < rank[rootB]!) parent[rootA] = rootB;
    else if (rank[rootA]! > rank[rootB]!) parent[rootB] = rootA;
    else {
      parent[rootB] = rootA;
      rank[rootA] = rank[rootA]! + 1;
    }
  };

  const ownerById = new Map<string, number>();
  for (let i = 0; i < count; i++) {
    const message = messages[i]!;
    if (message.draft) continue;
    for (const id of messageThreadIds(message)) {
      const owner = ownerById.get(id);
      if (owner === undefined) ownerById.set(id, i);
      else union(i, owner);
    }
  }

  const groups = new Map<number, number[]>();
  for (let i = 0; i < count; i++) {
    const root = find(i);
    const indices = groups.get(root);
    if (indices) indices.push(i);
    else groups.set(root, [i]);
  }

  const threads: { order: number; thread: Thread }[] = [];
  for (const indices of groups.values()) {
    indices.sort((a, b) => {
      const left = messages[a]!;
      const right = messages[b]!;
      return Date.parse(right.date) - Date.parse(left.date) || right.uid - left.uid || a - b;
    });
    const ordered = indices.map((index) => messages[index]!);
    const latestIndex = indices[0]!;
    threads.push({
      order: latestIndex,
      thread: { latest: ordered[0]!, messages: ordered },
    });
  }

  threads.sort((a, b) => a.order - b.order);
  return threads.map(({ thread }) => thread);
}

/** Tekst nadawcy dla wiersza rozmowy: unikalne osoby od najstarszej do najnowszej wiadomości. */
export function threadSenders(thread: Thread, folderRole: FolderRole | null | undefined): string {
  if (thread.messages.length <= 1) return listPerson(thread.latest, folderRole).title;

  const outgoing = folderRole === "sent" || folderRole === "drafts";
  const seen = new Set<string>();
  const realNames: string[] = [];
  let fallback: string | null = null;

  for (let i = thread.messages.length - 1; i >= 0; i--) {
    const person = listPerson(thread.messages[i]!, folderRole);
    if (person.address === "?") {
      fallback ??= person.name;
      continue;
    }
    const key = person.address.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    realNames.push(person.name);
  }

  if (realNames.length === 0) return fallback ?? listPerson(thread.latest, folderRole).title;
  const joined = realNames.join(", ");
  return outgoing ? `Do: ${joined}` : joined;
}

/** Czy jest powód pytać serwer o resztę rozmowy (zwykły newsletter nie kosztuje dodatkowego połączenia IMAP). */
export function mayHaveThread(
  message: Pick<MessageSummary, "inReplyTo" | "references" | "answered" | "draft">,
  group?: Thread | null,
): boolean {
  if (message.draft) return false;
  return Boolean(
    message.inReplyTo || message.references.length > 0 || message.answered || (group && group.messages.length > 1),
  );
}
