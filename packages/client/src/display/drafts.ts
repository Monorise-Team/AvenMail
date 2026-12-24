import type { MailAccount, Message, SendRequest } from "@aven/contracts";
import { parseAddresses, prefixSubject, quoteForReply } from "./format.js";

/** Pisana wiadomość; adresy zostają tekstem z pola, dopóki osoba nie wyśle. */
export interface Draft {
  to: string;
  cc: string;
  subject: string;
  text: string;
  inReplyTo?: string;
  references?: string[];
}

export const emptyDraft: Draft = { to: "", cc: "", subject: "", text: "" };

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
    inReplyTo: message.messageId ?? undefined,
    references: [...message.references, ...(message.messageId ? [message.messageId] : [])],
  };
}

export function forwardDraft(message: Message): Draft {
  return {
    ...emptyDraft,
    subject: prefixSubject("Fwd", message.subject),
    text: quoteForReply(message.text, message.from, message.date),
  };
}

/** Wiadomość gotowa do wysłania albo powód, dla którego nie można jej wysłać. */
export function draftToSend(draft: Draft): { input: SendRequest } | { problem: string } {
  const to = parseAddresses(draft.to);
  const cc = parseAddresses(draft.cc);
  const invalid = [...to.invalid, ...cc.invalid];
  if (invalid.length) return { problem: `Niepoprawny adres: ${invalid.join(", ")}` };
  if (!to.addresses.length) return { problem: "Podaj co najmniej jednego odbiorcę" };
  return {
    input: {
      to: to.addresses,
      cc: cc.addresses,
      subject: draft.subject,
      text: draft.text,
      inReplyTo: draft.inReplyTo,
      references: draft.references,
    },
  };
}
