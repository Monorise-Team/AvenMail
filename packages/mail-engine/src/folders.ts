import type {
  CreateFolderRequest,
  Folder,
  FolderMessagesRequest,
  FolderRef,
  FolderRole,
  UpdateFolderRequest,
} from "@aven/contracts";
import type { ImapFlow, ListResponse } from "imapflow";
import { MailError } from "./errors.js";
import type { HostPolicy } from "./hosts.js";
import { withImap } from "./imap.js";
import { folderRoles, isSelectable } from "./roles.js";
import type { MailboxConfig } from "./types.js";

const ROLE_ORDER: FolderRole[] = ["inbox", "flagged", "drafts", "sent", "archive", "junk", "trash", "all"];

export async function listFolders(config: MailboxConfig, policy: HostPolicy): Promise<Folder[]> {
  return withImap(config, policy, async (client) => {
    const list = await client.list({ statusQuery: { messages: true, unseen: true, uidNext: true } });
    const roles = folderRoles(list);
    const folders = list.filter(isSelectable).map((folder): Folder => ({
      path: folder.path,
      name: folder.name,
      role: roles.get(folder.path) ?? null,
      delimiter: folder.delimiter ?? null,
      total: folder.status?.messages ?? 0,
      unread: folder.status?.unseen ?? 0,
      uidNext: folder.status?.uidNext,
    }));
    const rank = (folder: Folder) => (folder.role ? ROLE_ORDER.indexOf(folder.role) : ROLE_ORDER.length);
    return folders.sort((a, b) => rank(a) - rank(b) || a.path.localeCompare(b.path, "pl"));
  });
}

// ── Zmiany folderów ─────────────────────────────────────────────────────────
// Nazwa folderu to dane ze skrzynki (np. nazwisko klienta), więc komunikaty błędów jej nie podają.

const missing = () => new MailError("NOT_FOUND", "Nie ma takiego folderu");
const taken = () => new MailError("CONFLICT", "Folder o tej nazwie już istnieje");

/** Odmowa serwera poczty to nie awaria połączenia ani złe hasło, z czym myli ją ogólna zamiana błędów. */
async function command<T>(run: Promise<T>): Promise<T> {
  try {
    return await run;
  } catch (error) {
    const { responseStatus, serverResponseCode, mailboxMissing } = error as {
      responseStatus?: string;
      serverResponseCode?: string;
      mailboxMissing?: boolean;
    };
    if (serverResponseCode === "ALREADYEXISTS") throw taken();
    if (serverResponseCode === "NONEXISTENT" || mailboxMissing) throw missing();
    if (responseStatus) {
      throw new MailError("MAIL_REJECTED", "IMAP: serwer odrzucił zmianę folderu", { cause: error });
    }
    throw error;
  }
}

const samePath = (a: string, b: string): boolean =>
  a === b || (a.toUpperCase() === "INBOX" && b.toUpperCase() === "INBOX");

/** Folder osoby razem z podfolderami; folder systemowy albo taki, który go zawiera, zostaje bez zmian. */
function ownFolder(list: readonly ListResponse[], path: string): { folder: ListResponse; below: ListResponse[] } {
  const folder = list.find((item) => item.path === path && !item.flags.has("\\NonExistent"));
  if (!folder) throw missing();
  const below = folder.delimiter ? list.filter((item) => item.path.startsWith(`${path}${folder.delimiter}`)) : [];
  const roles = folderRoles(list);
  if ([folder, ...below].some((item) => roles.has(item.path))) {
    throw new MailError("VALIDATION_FAILED", "Folderu systemowego nie można zmienić ani usunąć");
  }
  return { folder, below };
}

/** Pełna ścieżka folderu o nazwie `name`; `parent` to `null` na najwyższym poziomie. */
function targetPath(client: ImapFlow, list: readonly ListResponse[], parent: string | null, name: string): string {
  const namespace = client.namespace || undefined;
  const above = parent === null ? undefined : list.find((item) => item.path === parent);
  if (parent !== null && !above) throw missing();
  const delimiter = above?.delimiter || namespace?.delimiter || list[0]?.delimiter || "";
  if (above && !delimiter) throw new MailError("MAIL_REJECTED", "IMAP: ten serwer nie ma podfolderów");
  if (delimiter && name.includes(delimiter)) {
    throw new MailError("VALIDATION_FAILED", "Nazwa folderu nie może zawierać znaku, który rozdziela foldery");
  }
  const path = above ? `${above.path}${delimiter}${name}` : `${namespace?.prefix ?? ""}${name}`;
  // Folder, w którym nic nie może leżeć (`\Noselect`), wolno założyć na nowo jako zwykły
  if (list.some((item) => isSelectable(item) && samePath(item.path, path))) throw taken();
  return path;
}

/** Zakłada folder; `parent` to folder nadrzędny albo `null` na najwyższym poziomie. */
export async function createFolder(
  config: MailboxConfig,
  policy: HostPolicy,
  { name, parent }: CreateFolderRequest,
): Promise<FolderRef> {
  return withImap(config, policy, async (client) => {
    const path = targetPath(client, await client.list(), parent, name);
    const created = await command(client.mailboxCreate(path));
    if (!created.created) throw taken();
    return { path: created.path };
  });
}

/** Zmienia nazwę folderu albo przenosi go razem z podfolderami; bez `parent` zostaje tam, gdzie jest. */
export const updateFolder = (config: MailboxConfig, policy: HostPolicy, request: UpdateFolderRequest) =>
  withImap(config, policy, (client) => renameFolder(client, request));

/** Osobno od połączenia, bo GreenMail zmienia tylko nazwę i nie umie przenieść folderu w inne miejsce. */
export async function renameFolder(client: ImapFlow, { path, name, parent }: UpdateFolderRequest): Promise<FolderRef> {
  const list = await client.list();
  const { folder, below } = ownFolder(list, path);
  if (parent && (parent === path || below.some((item) => item.path === parent))) {
    throw new MailError("VALIDATION_FAILED", "Folderu nie można przenieść do niego samego");
  }
  // Nadrzędny może być tylko członem ścieżki, bez własnego folderu, więc sama zmiana nazwy go nie szuka
  const target =
    parent === undefined && folder.parentPath
      ? targetPath(client, [...list, { ...folder, path: folder.parentPath }], folder.parentPath, name)
      : targetPath(client, list, parent ?? null, name);
  const { newPath } = await command(client.mailboxRename(path, target));

  // Subskrypcje zostają przy starych nazwach, a programy takie jak Thunderbird pokazują tylko foldery subskrybowane
  for (const old of [folder, ...below]) {
    await client.mailboxUnsubscribe(old.path);
    if (old.subscribed) await client.mailboxSubscribe(`${newPath}${old.path.slice(path.length)}`);
  }
  return { path: newPath };
}

/** Zostawia folder pusty: wiadomości trafiają do Kosza, a bez Kosza znikają na stałe razem z folderem. */
async function moveToTrash(client: ImapFlow, path: string, trash: string): Promise<void> {
  const lock = await command(client.getMailboxLock(path));
  try {
    if (client.mailbox && client.mailbox.exists && !(await client.messageMove("1:*", trash))) {
      throw new MailError("MAIL_REJECTED", "IMAP: serwer nie przeniósł wiadomości do Kosza");
    }
  } finally {
    lock.release();
  }
  // Wiadomość, która doszła w międzyczasie albo nie dała się przenieść, zniknęłaby razem z folderem
  const status = await client.status(path, { messages: true });
  if (!status || status.messages) {
    throw new MailError("MAIL_REJECTED", "IMAP: w folderze zostały wiadomości, więc go nie usuwamy");
  }
}

/**
 * Usuwa folder osoby razem z podfolderami. Wiadomości trafiają do Kosza, a z folderu w Koszu albo ze skrzynki bez Kosza
 * znikają na stałe. W Gmailu folder to etykieta: wiadomości zostają w „Całej poczcie”, więc usuwamy tylko foldery.
 */
export async function deleteFolder(config: MailboxConfig, policy: HostPolicy, path: string): Promise<void> {
  await withImap(config, policy, async (client) => {
    const list = await client.list();
    const { folder, below } = ownFolder(list, path);
    const trash = [...folderRoles(list)].find(([, role]) => role === "trash")?.[0];
    const inTrash = trash !== undefined && path.startsWith(`${trash}${folder.delimiter}`);
    // Najgłębsze najpierw, bo części serwerów nie pozwala usunąć folderu z podfolderami
    const doomed = [folder, ...below].sort((a, b) => b.path.length - a.path.length);
    if (trash !== undefined && !inTrash && !client.capabilities.has("X-GM-EXT-1")) {
      for (const item of doomed.filter(isSelectable)) await moveToTrash(client, item.path, trash);
    }
    for (const item of doomed) {
      try {
        await command(client.mailboxDelete(item.path));
      } catch (error) {
        // Folder bez wiadomości, który był tylko w ścieżce, znika na części serwerów sam razem z ostatnim podfolderem
        if (isSelectable(item)) throw error;
      }
      await client.mailboxUnsubscribe(item.path);
    }
  });
}

/** Jedno działanie na wszystkich wiadomościach folderu; na stałe usuwamy tylko z Kosza i Spamu. */
export async function changeFolderMessages(
  config: MailboxConfig,
  policy: HostPolicy,
  { folder, action }: FolderMessagesRequest,
): Promise<void> {
  await withImap(config, policy, async (client) => {
    if (action === "empty") {
      const role = folderRoles(await client.list()).get(folder);
      if (role !== "trash" && role !== "junk") {
        throw new MailError("VALIDATION_FAILED", "Opróżnić można tylko Kosz i Spam");
      }
    }
    const lock = await command(client.getMailboxLock(folder));
    try {
      if (action === "read") {
        await client.messageFlagsAdd({ seen: false }, ["\\Seen"], { uid: true, silent: true });
      } else if (client.mailbox && client.mailbox.exists && !(await client.messageDelete("1:*"))) {
        throw new MailError("MAIL_REJECTED", "IMAP: serwer nie usunął wiadomości");
      }
    } finally {
      lock.release();
    }
  });
}
