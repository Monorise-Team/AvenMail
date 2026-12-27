/** „Newslettery”: nadawcy, od których da się wypisać, ze skrzynki albo ze wszystkich skrzynek. */
import type { Folder, MessageRef, Newsletter, NewsletterList } from "@aven/contracts";
import { foldText } from "./contacts.js";
import { folderNodes, type FolderNode } from "./folders.js";
import { isUnsubscribeRefused, unsubscribeSteps, type UnsubscribeStep } from "./unsubscribe.js";

export const NEWSLETTERS_LABEL = "Newslettery";

export const NEWSLETTER_SORTS = ["count", "date"] as const;
export type NewsletterSort = (typeof NEWSLETTER_SORTS)[number];

export const NEWSLETTER_SORT_LABELS: Readonly<Record<NewsletterSort, string>> = {
  count: "Najwięcej wiadomości",
  date: "Ostatnio napisali",
};

/** Nadawca razem ze skrzynką, do której pisze. */
export interface NewsletterSender extends Newsletter {
  /** Jedyny we wszystkich skrzynkach. */
  key: string;
  accountId: string;
  name: string;
}

/** Nadawcy z pobranych spisów, w których nazwie albo adresie są wszystkie wpisane słowa. */
export function newsletterSenders(
  lists: ReadonlyMap<string, NewsletterList | undefined>,
  sort: NewsletterSort,
  text: string,
): NewsletterSender[] {
  const words = foldText(text).split(/\s+/).filter(Boolean);
  return [...lists]
    .flatMap(([accountId, list]) =>
      (list?.newsletters ?? []).map((item) => ({
        ...item,
        key: `${accountId}/${item.from.address.toLowerCase()}`,
        accountId,
        name: item.from.name ?? item.from.address,
      })),
    )
    .filter(({ name, from }) => {
      const content = foldText(`${name} ${from.address}`);
      return words.every((word) => content.includes(word));
    })
    .sort((a, b) => (sort === "count" && b.uids.length - a.uids.length) || b.date.localeCompare(a.date));
}

/** Spis bez wiadomości, które właśnie znikają z folderu; nadawca bez wiadomości też znika. */
export function withoutMessages(list: NewsletterList, uids: readonly number[]): NewsletterList {
  const taken = new Set(uids);
  return {
    newsletters: list.newsletters
      .map((item) => ({ ...item, uids: item.uids.filter((uid) => !taken.has(uid)) }))
      .filter((item) => item.uids.length > 0),
  };
}

export type AutomaticStep = Exclude<UnsubscribeStep, { type: "page" }>;

/** Sposoby, które AvenMail wykona bez udziału osoby; pusto, gdy zostaje tylko strona nadawcy. */
export const automaticSteps = (sender: Pick<Newsletter, "unsubscribe">, canSend: boolean): AutomaticStep[] =>
  unsubscribeSteps(sender, canSend).filter((step) => step.type !== "page");

/** Wiadomość, z której nadawcę da się wypisać. */
export const newestMessage = ({ uids }: Pick<Newsletter, "uids">, folder: string): MessageRef => ({
  folder,
  uid: uids[0]!,
});

/** Liczba wiadomości i nieprzeczytanych od nadawcy, np. „3 wiadomości, nieprzeczytane: 2”. */
export const messagesOf = ({ uids, unread }: Pick<Newsletter, "uids" | "unread">): string =>
  [
    `${uids.length} ${uids.length === 1 ? "wiadomość" : "wiadomości"}`,
    ...(unread ? [`nieprzeczytane: ${unread}`] : []),
  ].join(", ");

/** W tych folderach nikt nie szuka newsletterów, a w spamie wypisanie potwierdziłoby tylko, że adres działa. */
const SKIPPED_ROLES: readonly Folder["role"][] = ["sent", "drafts", "junk", "trash"];

/** Foldery, w których można szukać newsletterów, w kolejności drzewa. */
export const newsletterFolders = (folders: readonly Folder[]): FolderNode[] =>
  folderNodes(folders).filter((node) => !SKIPPED_ROLES.includes(node.folder.role));

export interface LeaveSenderPlan<T extends Pick<NewsletterSender, "key" | "name"> = NewsletterSender> {
  sender: T;
  steps: readonly AutomaticStep[];
}

export interface LeaveSendersOptions<T extends Pick<NewsletterSender, "key" | "name"> = NewsletterSender> {
  /** Tylko nadawcy z co najmniej jednym automatycznym sposobem wypisania. */
  plan: readonly LeaveSenderPlan<T>[];
  perform: (sender: T, step: AutomaticStep) => Promise<void>;
  onProgress?: (current: number, total: number) => void;
  onLeft?: (sender: T) => void;
  isStopped?: () => boolean;
}

/** Wypisuje z list po kolei: następny sposób tylko po odmowie nadawcy, zatrzymanie między nadawcami. */
export async function leaveSenders<T extends Pick<NewsletterSender, "key" | "name"> = NewsletterSender>({
  plan,
  perform,
  onProgress,
  onLeft,
  isStopped,
}: LeaveSendersOptions<T>): Promise<{ left: number; refused: string[] }> {
  let left = 0;
  const refused: string[] = [];
  // Po kolei, bo każda prośba to osobne połączenie ze skrzynką i z serwerem nadawcy
  for (const [index, { sender, steps }] of plan.entries()) {
    if (isStopped?.()) break;
    onProgress?.(index + 1, plan.length);
    let done = false;
    for (const step of steps) {
      try {
        await perform(sender, step);
        done = true;
        break;
      } catch (error) {
        if (!isUnsubscribeRefused(error)) break;
      }
    }
    if (done) {
      left += 1;
      onLeft?.(sender);
    } else {
      refused.push(sender.name);
    }
  }
  return { left, refused };
}
