import { folderLabel, groupThreads, type Thread } from "@aven/client/display";
import type { Folder, FolderRole, MessagePage, MessageSummary, ThreadMessage } from "@aven/contracts";

/** Nowa poczta przesuwa strony, więc ta sama wiadomość może przyjść na dwóch; lista pokazuje ją raz. */
export function uniqueMessages(pages: readonly MessagePage[]): MessageSummary[] {
  const messages = new Map<number, MessageSummary>();
  for (const page of pages) for (const message of page.messages) messages.set(message.uid, message);
  return [...messages.values()];
}

const isThreadingActive = (enabled: boolean, folderRole: FolderRole | null | undefined): boolean =>
  enabled && folderRole !== "drafts";

/** Układa wiadomości listy w rozmowy albo zostawia pojedyncze wiersze, zależnie od ustawienia i folderu. */
export function threadsForFolder(
  messages: readonly MessageSummary[],
  groupThreadsEnabled: boolean,
  folderRole: FolderRole | null | undefined,
): Thread[] {
  if (!isThreadingActive(groupThreadsEnabled, folderRole)) {
    return messages.map((item) => ({ latest: item, messages: [item] }));
  }
  return groupThreads(messages);
}

/** Szuka grupy rozmowy zawierającej wiadomość `uid` w zapisanych listach folderu i wynikach wyszukiwania. */
export function findThreadGroup(
  pagesList: readonly (readonly MessagePage[])[],
  uid: number,
  groupThreadsEnabled: boolean,
  folderRole: FolderRole | null | undefined,
): Thread | null {
  if (!isThreadingActive(groupThreadsEnabled, folderRole)) return null;
  for (const pages of pagesList) {
    const groups = groupThreads(uniqueMessages(pages));
    const found = groups.find((group) => group.messages.some((item) => item.uid === uid));
    if (found) return found;
  }
  return null;
}

export interface ThreadPosition {
  /** Pozycja 1-indeksowana od najstarszej do najnowszej wiadomości. */
  readonly index: number;
  readonly total: number;
  readonly older: ThreadMessage | null;
  readonly newer: ThreadMessage | null;
}

export function threadPosition(
  items: readonly ThreadMessage[] | undefined,
  current: Pick<ThreadMessage, "folder" | "uid">,
): ThreadPosition | null {
  if (!items || items.length < 2) return null;
  const found = items.findIndex((item) => item.folder === current.folder && item.uid === current.uid);
  if (found < 0) return null;
  return {
    index: found + 1,
    total: items.length,
    older: items[found - 1] ?? null,
    newer: items[found + 1] ?? null,
  };
}

export const threadPositionLabel = ({ index, total }: Pick<ThreadPosition, "index" | "total">): string =>
  `${index} z ${total} w rozmowie`;

export interface ActionTargetInput {
  folder: string;
  originFolder: string;
  uid: number;
  groupThreads: boolean;
  folderRole: FolderRole | null | undefined;
  group: Thread | null | undefined;
}

/**
 * Wiadomości objęte przeniesieniem albo usunięciem: cała rozmowa w folderze, z którego przyszliśmy,
 * a po przejściu strzałką do innego folderu (np. Wysłane) tylko ta jedna wiadomość.
 */
export function actionTargetUids({
  folder,
  originFolder,
  uid,
  groupThreads: groupEnabled,
  folderRole,
  group,
}: ActionTargetInput): number[] {
  if (!isThreadingActive(groupEnabled, folderRole) || folder !== originFolder) return [uid];
  if (group && group.messages.length > 1 && group.messages.some((item) => item.uid === uid)) {
    return group.messages.map((item) => item.uid);
  }
  return [uid];
}

export interface UnreadOnOpenInput {
  message: Pick<MessageSummary, "uid" | "seen">;
  folder: string;
  originFolder: string;
  groupThreads: boolean;
  folderRole: FolderRole | null | undefined;
  group: Thread | null | undefined;
}

/** Wiadomości do oznaczenia jako przeczytane przy otwarciu: cała grupa w swoim folderze albo tylko otwarta. */
export function unreadUidsOnOpen({
  message,
  folder,
  originFolder,
  groupThreads: groupEnabled,
  folderRole,
  group,
}: UnreadOnOpenInput): number[] {
  const uids = new Set<number>();
  if (!message.seen) uids.add(message.uid);
  if (
    isThreadingActive(groupEnabled, folderRole) &&
    folder === originFolder &&
    group &&
    group.messages.some((item) => item.uid === message.uid)
  ) {
    for (const item of group.messages) {
      if (!item.seen) uids.add(item.uid);
    }
  }
  return [...uids];
}

/** Nazwa folderu dla etykiety w liście rozmowy, albo `null`, gdy wiadomość jest w otwartym folderze. */
export function folderHint(folders: readonly Folder[], path: string, originFolder: string): string | null {
  if (path === originFolder) return null;
  const match = folders.find((item) => item.path === path);
  return match ? folderLabel(match) : path;
}
