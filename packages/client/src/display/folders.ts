/** Foldery jako drzewo i zasady ich zmiany, wspólne dla przeglądarki, komputera i telefonu. */
import { MAX_FOLDER_NAME, type Folder } from "@aven/contracts";
import { ApiError, type AvenClient } from "../index.js";
import { errorMessage } from "./errors.js";
import { FOLDER_NAMES, folderLabel } from "./format.js";

export interface FolderNode {
  folder: Folder;
  /** Nazwa na liście folderów, np. „Acme”. */
  label: string;
  /** Nazwa tam, gdzie nie widać drzewa, np. „Klienci / Acme”. */
  pathLabel: string;
  depth: number;
  parent: FolderNode | null;
  children: FolderNode[];
}

/** Człon ścieżki, który niczego osobie nie mówi, np. `[Gmail]`. */
const isTechnical = (segment: string): boolean => /^\[.+\]$/.test(segment);

const isInbox = (path: string): boolean => path.toUpperCase() === "INBOX";

/**
 * Drzewo folderów: systemowe (z rolą) i założone przez osobę. Część serwerów trzyma wszystkie foldery w Odebranych
 * (`INBOX.Klienci`), więc folder leżący wprost w nich pokazujemy na najwyższym poziomie. Folder, którego nadrzędny nie
 * jest osobnym folderem, ma jego nazwę przed swoją.
 */
export function folderTree(folders: readonly Folder[]): { system: FolderNode[]; own: FolderNode[] } {
  const nodes = new Map<string, FolderNode>();
  for (const folder of folders) {
    const label = folderLabel(folder);
    nodes.set(folder.path, { folder, label, pathLabel: label, depth: 0, parent: null, children: [] });
  }
  const system: FolderNode[] = [];
  const own: FolderNode[] = [];
  // Nadrzędny przed podfolderem, bo z niego bierze się głębokość i pełna nazwa
  for (const node of [...nodes.values()].sort((a, b) => a.folder.path.length - b.folder.path.length)) {
    const { path, role, delimiter } = node.folder;
    if (role || !delimiter) continue;
    const segments = path.split(delimiter);
    let above = segments.length - 1;
    while (above > 0 && !nodes.has(segments.slice(0, above).join(delimiter))) above -= 1;
    const parentPath = segments.slice(0, above).join(delimiter);
    const parent = isInbox(parentPath) ? undefined : nodes.get(parentPath);
    node.label = segments
      .slice(above)
      .filter((segment, index, rest) => index === rest.length - 1 || !isTechnical(segment))
      .join(" / ");
    node.pathLabel = parent ? `${parent.pathLabel} / ${node.label}` : node.label;
    if (parent) {
      node.parent = parent;
      node.depth = parent.depth + 1;
    }
  }
  for (const node of nodes.values()) {
    if (node.parent) node.parent.children.push(node);
    else (node.folder.role ? system : own).push(node);
  }
  return { system, own };
}

/** Wiersze drzewa od góry do dołu, bez tego, co leży w zwiniętych folderach. */
export const flattenFolders = (
  nodes: readonly FolderNode[],
  isCollapsed: (node: FolderNode) => boolean = () => false,
): FolderNode[] =>
  nodes.flatMap((node) => [node, ...(isCollapsed(node) ? [] : flattenFolders(node.children, isCollapsed))]);

/** Wszystkie foldery w kolejności z drzewa: najpierw systemowe, potem osoby. */
export function folderNodes(folders: readonly Folder[]): FolderNode[] {
  const { system, own } = folderTree(folders);
  return flattenFolders([...system, ...own]);
}

/** Foldery, do których nie da się przenieść wiadomości, bo serwer poczty sam ustala ich zawartość. */
const VIRTUAL_ROLES: readonly Folder["role"][] = ["flagged", "all"];

/** Foldery, do których można przenieść wiadomość z folderu `from`. */
export const moveTargets = (folders: readonly Folder[], from: string): FolderNode[] =>
  folderNodes(folders).filter(({ folder: { path, role } }) => path !== from && !VIRTUAL_ROLES.includes(role));

/** Liczba nieprzeczytanych przy folderze; w Wysłanych, Koszu i podobnych nikt na nie nie czeka. */
export const unreadCount = ({ role, unread }: Folder): number =>
  role === null || role === "inbox" || role === "drafts" ? unread : 0;

/** W „Całej poczcie” i Oznaczonych leżą wiadomości z wielu folderów, więc tam nie oznaczamy wszystkiego naraz. */
export const canMarkAllRead = ({ role, unread }: Folder): boolean => unread > 0 && !VIRTUAL_ROLES.includes(role);

/** Folder i wszystko, co w nim leży. */
export const isInside = ({ path, delimiter }: Folder, candidate: string): boolean =>
  candidate === path || (delimiter !== null && candidate.startsWith(`${path}${delimiter}`));

/** Ścieżka po zmianie nazwy albo miejsca folderu, w którym leży. */
export const pathAfterMove = (path: string, from: Folder, to: string): string =>
  isInside(from, path) ? `${to}${path.slice(from.path.length)}` : path;

/** Czy folder można zmienić i usunąć: założyła go osoba i nie ma w sobie folderu systemowego. */
export const isOwnFolder = (folders: readonly Folder[], folder: Folder): boolean =>
  !folders.some(({ path, role }) => role !== null && isInside(folder, path));

/** Podfoldery zakładamy w folderach osoby i w Archiwum, np. „Archiwum / 2026”, jeśli serwer je zna. */
export const canHaveSubfolders = ({ role, delimiter }: Folder): boolean =>
  delimiter !== null && (role === null || role === "archive");

/** Foldery, do których można przenieść ten folder; `null` to najwyższy poziom. */
export function parentTargets(folders: readonly Folder[], folder: Folder): (FolderNode | null)[] {
  const nodes = folderNodes(folders);
  const parent = nodes.find((node) => node.folder.path === folder.path)?.parent ?? null;
  const targets = nodes.filter(
    (node) => node !== parent && canHaveSubfolders(node.folder) && !isInside(folder, node.folder.path),
  );
  return parent ? [null, ...targets] : targets;
}

/** Dlaczego folder nie może się tak nazywać; `null`, gdy nazwa jest dobra. `renamed` to folder, który ją dostaje. */
export function folderNameProblem(
  folders: readonly Folder[],
  name: string,
  parent: Folder | null,
  renamed?: Folder,
): string | null {
  const wanted = name.trim();
  if (!wanted) return "Wpisz nazwę folderu";
  if (wanted.length > MAX_FOLDER_NAME) return `Nazwa może mieć najwyżej ${MAX_FOLDER_NAME} znaków`;
  const delimiter = (parent ?? folders[0])?.delimiter;
  const forbidden = [...new Set(["*", "%", ...(delimiter ? [delimiter] : [])])].filter((sign) => wanted.includes(sign));
  if (forbidden.length) return `Nazwa nie może zawierać znaku ${forbidden[0]}`;
  const { system, own } = folderTree(folders);
  const siblings = parent
    ? flattenFolders([...system, ...own]).find(({ folder }) => folder.path === parent.path)?.children
    : [...system, ...own];
  const isTaken = siblings?.some(
    ({ folder, label }) =>
      folder.path !== renamed?.path &&
      [label, folder.name].some((taken) => taken.toLowerCase() === wanted.toLowerCase()),
  );
  return isTaken ? "Masz już tutaj folder o tej nazwie" : null;
}

/** Gmail ma etykiety zamiast folderów: po usunięciu etykiety wiadomości zostają w „Całej poczcie”. */
const hasLabels = (folders: readonly Folder[]): boolean =>
  folders.some(({ path }) => /^\[(Gmail|Google Mail)\]/.test(path));

/**
 * Co się stanie po usunięciu folderu, np. „Ten folder zniknie ze skrzynki. Wiadomości (14) trafią do Kosza.” Liczba
 * z listy folderów mogła się zestarzeć, więc przy zerze też mówimy, co stanie się z wiadomościami.
 */
export function folderRemovalQuestion(folders: readonly Folder[], folder: Folder): string {
  const inside = folders.filter(({ path }) => isInside(folder, path));
  const messages = inside.reduce((sum, { total }) => sum + total, 0);
  const subfolders = inside.length - 1;
  const what = subfolders
    ? `Ze skrzynki zniknie ten folder i jego podfoldery (${subfolders}).`
    : "Ten folder zniknie ze skrzynki.";
  const mail = messages ? `Wiadomości (${messages})` : "Jeśli są tam wiadomości,";
  if (hasLabels(folders)) return `${what} ${mail} zostaną w folderze „${FOLDER_NAMES.all}”.`;
  const trash = folders.find(({ role }) => role === "trash");
  return trash && !isInside(trash, folder.path)
    ? `${what} ${mail} trafią do Kosza.`
    : `${what} ${mail} znikną na stałe i nie da się ich przywrócić.`;
}

/** „Opróżnij Kosz” albo „Opróżnij Spam”; `null` w pozostałych folderach. */
export const emptyFolderLabel = ({ role }: Folder): string | null =>
  role === "trash" || role === "junk" ? `Opróżnij ${FOLDER_NAMES[role]}` : null;

export const emptyFolderQuestion = ({ total }: Folder): string =>
  `Wiadomości z tego folderu (${total}) usuniemy na stałe i nie da się ich przywrócić.`;

/** Zmiana folderu; bez `parent` folder zostaje tam, gdzie jest, a `null` to najwyższy poziom. */
export type FolderChange =
  | { kind: "create"; name: string; parent: string | null }
  | { kind: "update"; folder: Folder; name: string; parent?: string | null }
  | { kind: "remove" | "empty" | "read"; folder: Folder };

/** Wykonuje zmianę na serwerze poczty; zwraca ścieżkę nowego albo zmienionego folderu. */
export async function changeFolder(
  mail: AvenClient["mail"],
  accountId: string,
  change: FolderChange,
): Promise<string | null> {
  switch (change.kind) {
    case "create":
      return (await mail.createFolder(accountId, { name: change.name, parent: change.parent })).path;
    case "update": {
      const { folder, name, parent } = change;
      return (await mail.updateFolder(accountId, { path: folder.path, name, parent })).path;
    }
    case "remove":
      return mail.deleteFolder(accountId, change.folder.path);
    default:
      return mail.changeFolderMessages(accountId, { folder: change.folder.path, action: change.kind });
  }
}

/** Komunikat po udanej zmianie. */
export function folderChangedLabel(change: FolderChange): string {
  switch (change.kind) {
    case "create":
      return `Utworzono folder „${change.name}”`;
    case "update":
      return change.parent === undefined
        ? `Folder ma teraz nazwę „${change.name}”`
        : `Przeniesiono folder „${change.name}”`;
    case "remove":
      return `Usunięto folder „${folderLabel(change.folder)}”`;
    case "empty":
      return `${folderLabel(change.folder)} jest teraz pusty`;
    case "read":
      return "Oznaczono wszystkie jako przeczytane";
  }
}

/** Tytuł komunikatu po nieudanej zmianie; powód podaje `folderProblem`. */
export const FOLDER_CHANGE_FAILED: Readonly<Record<FolderChange["kind"], string>> = {
  create: "Nie udało się utworzyć folderu",
  update: "Nie udało się zmienić folderu",
  remove: "Nie udało się usunąć folderu",
  empty: "Nie udało się opróżnić folderu",
  read: "Nie udało się oznaczyć wiadomości",
};

/** Powód nieudanej zmiany folderu; ogólne teksty błędów mówią o wiadomościach. */
export function folderProblem(error: unknown): string {
  const code = error instanceof ApiError ? error.code : null;
  if (code === "CONFLICT") return "Masz już tutaj folder o tej nazwie.";
  if (code === "NOT_FOUND") return "Nie ma już tego folderu. Mógł zniknąć na innym urządzeniu.";
  if (code === "MAIL_REJECTED") return "Serwer poczty nie pozwolił na tę zmianę.";
  return errorMessage(error);
}
