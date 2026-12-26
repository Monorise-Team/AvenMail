import type { FolderRole } from "@aven/contracts";
import type { ImapFlow, ListResponse } from "imapflow";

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

export type ListedFolder = Pick<
  ListResponse,
  "path" | "name" | "parentPath" | "flags" | "specialUse" | "specialUseSource"
>;

/** Czy w folderze mogą leżeć wiadomości; reszta to tylko człony ścieżki, np. `[Gmail]`. */
export const isSelectable = ({ flags }: Pick<ListResponse, "flags">): boolean =>
  !flags.has("\\Noselect") && !flags.has("\\NonExistent");

const isInbox = (path: string): boolean => path.toUpperCase() === "INBOX";

/**
 * Role folderów skrzynki, każda najwyżej raz: ze znacznika serwera (SPECIAL-USE), a gdy go nie ma, z typowej nazwy.
 * Nazwa liczy się tylko na najwyższym poziomie, bo „Klienci/Archiwum” to zwykły folder osoby, a nie Archiwum skrzynki.
 */
export function folderRoles(listed: readonly ListedFolder[]): Map<string, FolderRole> {
  const list = listed.filter(isSelectable);
  const roles = new Map<string, FolderRole>();
  const taken = new Set<FolderRole>();
  const assign = (path: string, role: FolderRole | undefined) => {
    if (!role || taken.has(role) || roles.has(path)) return;
    roles.set(path, role);
    taken.add(role);
  };
  const isTopLevel = ({ parentPath }: ListedFolder) => !parentPath || isInbox(parentPath);

  for (const { path } of list) if (isInbox(path)) assign(path, "inbox");
  for (const { path, specialUse, specialUseSource } of list) {
    if (specialUse && specialUseSource !== "name") assign(path, SPECIAL_USE[specialUse]);
  }
  for (const folder of list.filter(isTopLevel)) {
    const byName = NAME_ROLES.find(([pattern]) => pattern.test(folder.name))?.[1];
    assign(folder.path, (folder.specialUse && SPECIAL_USE[folder.specialUse]) || byName);
  }
  return roles;
}

/** Ścieżka folderu o podanej roli albo `null`, gdy skrzynka takiego nie ma. */
export async function findFolder(client: ImapFlow, role: FolderRole): Promise<string | null> {
  for (const [path, found] of folderRoles(await client.list())) if (found === role) return path;
  return null;
}
