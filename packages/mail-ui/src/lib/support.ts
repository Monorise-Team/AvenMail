import type { SupportMailbox } from "@aven/client";

/** Szuka po osobie, adresie, loginie i serwerach; kilka słów naraz zawęża wynik. */
export function matchesMailbox(mailbox: SupportMailbox, query: string): boolean {
  const text = [
    mailbox.ownerName,
    mailbox.email,
    mailbox.displayName,
    mailbox.username,
    mailbox.imap.host,
    mailbox.smtp.host,
  ]
    .filter(Boolean)
    .join(" ")
    .toLocaleLowerCase("pl");
  return query
    .toLocaleLowerCase("pl")
    .split(/\s+/)
    .every((word) => text.includes(word));
}
