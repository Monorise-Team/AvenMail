import {
  MAX_ATTACHMENTS_BYTES,
  type Attachment,
  type AttachmentRef,
  type MailAccount,
  type Message,
  type SendRequest,
} from "@aven/contracts";
import { formatSize, parseAddresses, prefixSubject, quoteForReply } from "./format.js";

/** Plik przy pisanej wiadomości: nowy z urządzenia (`file`) albo z innej wiadomości w skrzynce (`ref`). */
export type DraftAttachment = { name: string; size: number } & ({ file: Blob } | { ref: AttachmentRef });

/** Pisana wiadomość; adresy zostają tekstem z pola, dopóki osoba nie wyśle. */
export interface Draft {
  to: string;
  cc: string;
  subject: string;
  text: string;
  attachments: DraftAttachment[];
  inReplyTo?: string;
  references?: string[];
}

export const emptyDraft: Draft = { to: "", cc: "", subject: "", text: "", attachments: [] };

/** Odpowiedź do nadawcy albo, z `all`, także do pozostałych odbiorców (bez własnej skrzynki). */
export function replyDraft(message: Message, account: Pick<MailAccount, "email">, all: boolean): Draft {
  const others = all
    ? [...message.to, ...message.cc].filter((a) => a.address.toLowerCase() !== account.email.toLowerCase())
    : [];
  const recipients = message.replyTo.length ? message.replyTo : message.from ? [message.from] : [];
  return {
    to: recipients.map((a) => a.address).join(", "),
    cc: others.map((a) => a.address).join(", "),
    subject: prefixSubject("Re", message.subject),
    text: quoteForReply(message.text, message.from, message.date),
    attachments: [],
    inReplyTo: message.messageId ?? undefined,
    references: [...message.references, ...(message.messageId ? [message.messageId] : [])],
  };
}

/** Przekazanie dalej razem z plikami; serwer bierze je prosto ze skrzynki, bez pobierania na urządzenie. */
export function forwardDraft(message: Message, folder: string): Draft {
  return {
    ...emptyDraft,
    subject: prefixSubject("Fwd", message.subject),
    text: quoteForReply(message.text, message.from, message.date),
    attachments: listedAttachments(message).map((attachment) => ({
      name: attachmentName(attachment),
      size: attachment.size,
      ref: { folder, uid: message.uid, id: attachment.id },
    })),
  };
}

/** Pliki pod wiadomością; obrazy widoczne w treści nie są osobną pozycją. */
export const listedAttachments = (message: Message): Attachment[] =>
  message.attachments.filter((attachment) => !attachment.inline);

export const attachmentName = (attachment: Pick<Attachment, "filename">): string => attachment.filename ?? "załącznik";

/** Powód, dla którego tych plików nie da się wysłać razem, albo `null`. */
export function attachmentsProblem(attachments: readonly DraftAttachment[]): string | null {
  const size = attachments.reduce((sum, attachment) => sum + attachment.size, 0);
  if (size <= MAX_ATTACHMENTS_BYTES) return null;
  return `Załączniki mają razem ${formatSize(size)}, a mogą mieć najwyżej 25 MB.`;
}

/** Wiadomość gotowa do wysłania albo powód, dla którego nie można jej wysłać. */
export function draftToSend(draft: Draft): { input: SendRequest; files: Blob[] } | { problem: string } {
  const to = parseAddresses(draft.to);
  const cc = parseAddresses(draft.cc);
  const invalid = [...to.invalid, ...cc.invalid];
  if (invalid.length) return { problem: `Niepoprawny adres: ${invalid.join(", ")}` };
  if (!to.addresses.length) return { problem: "Podaj co najmniej jednego odbiorcę" };
  const tooLarge = attachmentsProblem(draft.attachments);
  if (tooLarge) return { problem: tooLarge };
  return {
    input: {
      to: to.addresses,
      cc: cc.addresses,
      subject: draft.subject,
      text: draft.text,
      inReplyTo: draft.inReplyTo,
      references: draft.references,
      attachments: draft.attachments.flatMap((attachment) => ("ref" in attachment ? [attachment.ref] : [])),
    },
    files: draft.attachments.flatMap((attachment) => ("file" in attachment ? [attachment.file] : [])),
  };
}
