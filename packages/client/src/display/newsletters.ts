/** „Newslettery”: nadawcy, od których da się wypisać, ze skrzynki albo ze wszystkich skrzynek. */
import type { MessageRef, Newsletter, NewsletterList } from "@aven/contracts";
import { foldText } from "./contacts.js";
import { unsubscribeSteps, type UnsubscribeStep } from "./unsubscribe.js";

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
