import type { Newsletter, NewsletterList, NewslettersQuery } from "@aven/contracts";
import type { ImapFlow } from "imapflow";
import { MailError } from "./errors.js";
import type { HostPolicy } from "./hosts.js";
import { addresses, firstDate, withImap } from "./imap.js";
import { newestInParts } from "./search.js";
import type { MailboxConfig } from "./types.js";
import { isJunk, unsubscribeOptions } from "./unsubscribe.js";

/** Najwyżej tyle ostatnich newsletterów bierzemy z folderu. */
const MAX_FOUND = 3_000;
/** Tyle ostatnich wiadomości przeglądamy na serwerze, który nie umie szukać po nazwie nagłówka. */
const MAX_SCANNED = 1_000;

/** Tylko nagłówki, z których powstają sposoby wypisania się; bez treści wiadomości. */
const HEADERS = ["List-Unsubscribe", "List-Unsubscribe-Post", "Authentication-Results"];

async function findNewsletters(client: ImapFlow, since: Date | undefined): Promise<number[][]> {
  const period = since ? { since } : { all: true };
  const found = await client.search({ header: { "List-Unsubscribe": true }, ...period }, { uid: true });
  if (found && found.length > 0) return newestInParts(found, MAX_FOUND);
  // Pusty wynik może też znaczyć, że serwer nie szuka po samej nazwie nagłówka
  const every = await client.search(period, { uid: true });
  if (!every) throw new MailError("MAIL_REJECTED", "IMAP: serwer odrzucił wyszukiwanie");
  return newestInParts(every, MAX_SCANNED);
}

/**
 * Nadawcy newsletterów z jednego folderu, od tego, który napisał ostatnio. Wiadomość, z której nie da się bezpiecznie
 * wypisać (spam albo podszywanie się pod nadawcę), do spisu nie trafia.
 */
export async function listNewsletters(
  config: MailboxConfig,
  policy: HostPolicy,
  { folder, since }: NewslettersQuery,
): Promise<NewsletterList> {
  return withImap(config, policy, async (client) => {
    if (await isJunk(client, folder)) return { newsletters: [] };
    const senders = new Map<string, Newsletter>();
    const lock = await client.getMailboxLock(folder, { readOnly: true });
    try {
      for (const uids of await findNewsletters(client, since ? new Date(since) : undefined)) {
        const messages = client.fetch(
          uids,
          { uid: true, envelope: true, flags: true, internalDate: true, headers: HEADERS },
          { uid: true },
        );
        for await (const { uid, envelope, flags, internalDate, headers } of messages) {
          const from = addresses(envelope?.from)[0];
          const unsubscribe = unsubscribeOptions(headers?.toString("latin1") ?? "", config.imap.host, policy);
          if (!from || unsubscribe.length === 0) continue;
          const date = firstDate(envelope?.date, internalDate).toISOString();
          const key = from.address.toLowerCase();
          const known = senders.get(key);
          const newest = !known || date > known.date || (date === known.date && uid > known.uids[0]!);
          senders.set(key, {
            ...(newest ? { from, subject: envelope?.subject ?? "", date, unsubscribe } : known),
            uids: newest ? [uid, ...(known?.uids ?? [])] : [...known.uids, uid],
            unread: (known?.unread ?? 0) + (flags?.has("\\Seen") ? 0 : 1),
          });
        }
      }
    } finally {
      lock.release();
    }
    return { newsletters: [...senders.values()].sort((a, b) => b.date.localeCompare(a.date)) };
  });
}
