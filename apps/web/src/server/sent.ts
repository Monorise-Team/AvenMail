import "server-only";
import { appendToSent, type MailboxConfig } from "@aven/mail-engine";
import { policy } from "./mailboxes";

/** Serwery, które same zapisują wysłaną wiadomość w folderze Wysłane. */
const SAVES_SENT_ITSELF = [/(^|\.)gmail\.com$/, /(^|\.)googlemail\.com$/];

/** Dopisuje wysłaną wiadomość do folderu Wysłane, gdy serwer SMTP nie robi tego sam; błąd daje `false`. */
export async function saveToSent(
  mailbox: MailboxConfig,
  raw: Buffer,
  append: typeof appendToSent = appendToSent,
): Promise<boolean> {
  if (SAVES_SENT_ITSELF.some((pattern) => pattern.test(mailbox.smtp.host))) return true;
  return append(mailbox, policy(), raw).catch(() => false);
}
