import type { Address } from "@aven/contracts";
import MailComposer from "nodemailer/lib/mail-composer/index.js";
import type { AttachmentContent, MailboxConfig } from "./types.js";

export interface ComposableMessage {
  to: Address[];
  cc: Address[];
  bcc: Address[];
  subject: string;
  text: string;
  inReplyTo?: string;
  references?: string[];
}

const format = (address: Address) =>
  address.name ? { name: address.name, address: address.address } : address.address;

/**
 * Składa wiadomość MIME i zwraca jej Message-ID oraz surowe źródło.
 * Dla wysyłki pomija nagłówek Bcc; dla wersji roboczej zachowuje go (`keepBcc: true`).
 */
export async function composeMessage(
  config: Pick<MailboxConfig, "email" | "displayName">,
  message: ComposableMessage,
  attachments: readonly AttachmentContent[] = [],
  options: { keepBcc?: boolean } = {},
): Promise<{ messageId: string; raw: Buffer }> {
  const from = { name: config.displayName || "", address: config.email };
  const keepBcc = Boolean(options.keepBcc);
  const composer = new MailComposer({
    from: from.name ? from : from.address,
    to: message.to.length ? message.to.map(format) : undefined,
    cc: message.cc.length ? message.cc.map(format) : undefined,
    bcc: keepBcc && message.bcc.length ? message.bcc.map(format) : undefined,
    subject: message.subject,
    text: message.text,
    inReplyTo: message.inReplyTo,
    references: message.references,
    attachments: attachments.map(({ filename, contentType, content }) => ({
      // Bez nazwy biblioteka nada własną, np. `attachment-1.pdf`
      filename: filename ?? undefined,
      contentType,
      content,
    })),
  });
  const mail = composer.compile();
  mail.keepBcc = keepBcc;
  const raw = await mail.build();
  const messageId = mail.messageId();
  return { messageId, raw };
}
