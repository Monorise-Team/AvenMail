/** Działania na jednej albo wielu wiadomościach: teksty i natychmiastowa zmiana listy, wspólne dla aplikacji. */
import type { BatchAction, Folder, MessagePage } from "@aven/contracts";

/** Foldery, do których nie da się przenieść wiadomości, bo serwer poczty sam ustala ich zawartość. */
const VIRTUAL_ROLES: readonly Folder["role"][] = ["flagged", "all"];

/** Foldery, do których można przenieść wiadomość z folderu `from`. */
export const moveTargets = (folders: readonly Folder[], from: string): Folder[] =>
  folders.filter(({ path, role }) => path !== from && !VIRTUAL_ROLES.includes(role));

/** Z Archiwum, „Wszystkich” i Wersji roboczych nie ma czego archiwizować. */
export const canArchiveFrom = (role: Folder["role"] | undefined): boolean =>
  role !== "archive" && role !== "all" && role !== "drafts";

/** Usunięcie z Kosza albo ze skrzynki bez Kosza jest na stałe i wymaga potwierdzenia. */
export function removesPermanently(folders: readonly Folder[], from: string): boolean {
  const trash = folders.find(({ role }) => role === "trash");
  return !trash || trash.path === from;
}

/** Potwierdzenie po przeniesieniu, np. „Przeniesiono 3 wiadomości do folderu „Archiwum””. */
export const movedLabel = (count: number, folderName: string): string =>
  `Przeniesiono ${count === 1 ? "wiadomość" : `${count} wiadomości`} do folderu „${folderName}”`;

export const removedLabel = (count: number): string =>
  `Usunięto ${count === 1 ? "wiadomość" : `${count} wiadomości`} na stałe`;

export const permanentRemovalQuestion = (count: number): string =>
  count === 1
    ? "Wiadomość zniknie ze skrzynki i nie da się jej przywrócić."
    : `Ze skrzynki znikną zaznaczone wiadomości (${count}) i nie da się ich przywrócić.`;

/** Lista po działaniu, zanim odpowie serwer poczty: ze zmienionymi znacznikami albo bez zabranych wiadomości. */
export function changePages(
  pages: readonly MessagePage[],
  uids: ReadonlySet<number>,
  action: BatchAction,
): MessagePage[] {
  if (action.type === "flags") {
    const { seen, flagged } = action;
    return pages.map((page) => ({
      ...page,
      messages: page.messages.map((message) =>
        uids.has(message.uid)
          ? { ...message, seen: seen ?? message.seen, flagged: flagged ?? message.flagged }
          : message,
      ),
    }));
  }
  const gone = pages.reduce((sum, page) => sum + page.messages.filter(({ uid }) => uids.has(uid)).length, 0);
  return pages.map((page) => ({
    ...page,
    total: Math.max(0, page.total - gone),
    messages: page.messages.filter(({ uid }) => !uids.has(uid)),
  }));
}
