import { randomUUID } from "node:crypto";
import type { Address } from "@aven/contracts";
import MailComposer from "nodemailer/lib/mail-composer/index.js";
import type { AttachmentContent, MailboxConfig } from "./types.js";

export interface CalendarEventPart {
  method: "REQUEST" | "REPLY" | "CANCEL" | "PUBLISH";
  filename?: string;
  content: string;
}

export interface ComposableMessage {
  to: Address[];
  cc: Address[];
  bcc: Address[];
  subject: string;
  text: string;
  /** Treść z formatowaniem; obrazy `data:` wychodzą jako części wiadomości. */
  html?: string;
  inReplyTo?: string;
  references?: string[];
  /** Część kalendarza (iMIP, RFC 6047), np. odpowiedź `REPLY` na zaproszenie na spotkanie. */
  icalEvent?: CalendarEventPart;
}

const format = (address: Address) =>
  address.name ? { name: address.name, address: address.address } : address.address;

const IMAGE_TAG = /<img\b(?:"[^"]*"|'[^']*'|[^"'<>])*>/gi;
const EMBEDDED_SOURCE = /(\ssrc=)(["'])data:(image\/[a-z0-9.+-]{1,40});base64,([a-z0-9+/=]+)\2/i;

/** Programy pocztowe nie pokazują obrazów `data:`, więc każdy staje się częścią wiadomości (`cid:`). */
function attachEmbeddedImages(html: string) {
  const images = new Map<string, { cid: string; filename: string; contentType: string; content: Buffer }>();
  const attach = (_: string, before: string, quote: string, type: string, data: string) => {
    let image = images.get(data);
    if (!image) {
      const extension = /^image\/([a-z0-9]+)/i.exec(type)![1]!.toLowerCase().replace("jpeg", "jpg");
      image = {
        cid: `${randomUUID()}@avenmail`,
        filename: `obraz-${images.size + 1}.${extension}`,
        contentType: type.toLowerCase(),
        content: Buffer.from(data, "base64"),
      };
      images.set(data, image);
    }
    return `${before}${quote}cid:${image.cid}${quote}`;
  };
  return {
    html: html.replace(IMAGE_TAG, (tag) => tag.replace(EMBEDDED_SOURCE, attach)),
    images: [...images.values()].map((image) => ({ ...image, contentDisposition: "inline" as const })),
  };
}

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
  const rich = message.html ? attachEmbeddedImages(message.html) : null;
  const composer = new MailComposer({
    from: from.name ? from : from.address,
    to: message.to.length ? message.to.map(format) : undefined,
    cc: message.cc.length ? message.cc.map(format) : undefined,
    bcc: keepBcc && message.bcc.length ? message.bcc.map(format) : undefined,
    subject: message.subject,
    text: message.text,
    html: rich?.html,
    inReplyTo: message.inReplyTo,
    references: message.references,
    icalEvent: message.icalEvent,
    attachments: [
      ...(rich?.images ?? []),
      ...attachments.map(({ filename, contentType, content }) => ({
        // Bez nazwy biblioteka nada własną, np. `attachment-1.pdf`
        filename: filename ?? undefined,
        contentType,
        content,
      })),
    ],
  });
  const mail = composer.compile();
  mail.keepBcc = keepBcc;
  const raw = await mail.build();
  const messageId = mail.messageId();
  return { messageId, raw };
}
