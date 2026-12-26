import {
  attachmentName,
  forwardDraft,
  forwardHeader,
  messageHtml,
  newDraft,
  quoteContent,
  replyDraft,
  replyHeader,
  textToHtml,
  type Draft,
} from "@aven/client/display";
import type { MailAccount, Message } from "@aven/contracts";
import { cleanSignature, quotedMessage } from "./html.js";

/** Szkic dla edytora z formatowaniem: zwykły tekst, np. z linku `mailto:`, staje się akapitami. */
export const richDraft = (draft: Draft): Draft => ({
  ...draft,
  html: draft.html ?? messageHtml(textToHtml(draft.text), null),
});

/** Treść na start i pod nią, po pustym wierszu, podpis skrzynki. */
const signedHtml = (content: string, { signature }: Pick<MailAccount, "signature">): string =>
  signature ? `${content}<p></p>${cleanSignature(signature)}` : content;

/** Nowa wiadomość z podpisem skrzynki; `start` to np. odbiorca albo szkic z linku `mailto:`. */
export function richNew(account: Pick<MailAccount, "signature">, start: Partial<Draft> = {}): Draft {
  return { ...newDraft(account, start), html: messageHtml(signedHtml(textToHtml(start.text ?? ""), account), null) };
}

/** Odpowiedź z cytatem, który wygląda jak oryginał. */
export function richReply(message: Message, account: Pick<MailAccount, "email" | "signature">, all: boolean): Draft {
  const quote = quoteContent({ kind: "reply", header: replyHeader(message), html: quotedMessage(message).html });
  return { ...replyDraft(message, account, all), html: messageHtml(signedHtml("<p></p>", account), quote) };
}

/** Przekazanie dalej z wyglądem oryginału; obrazy za duże na treść idą jako zwykłe pliki. */
export function richForward(message: Message, folder: string, account: Pick<MailAccount, "signature">): Draft {
  const draft = forwardDraft(message, folder, account);
  const { html, withoutImages } = quotedMessage(message);
  const images = message.attachments.filter(({ inline }) => inline && withoutImages);
  const quote = quoteContent({ kind: "forward", header: forwardHeader(message), html });
  return {
    ...draft,
    html: messageHtml(signedHtml("<p></p>", account), quote),
    attachments: [
      ...draft.attachments,
      ...images.map((image) => ({
        name: attachmentName(image),
        size: image.size,
        ref: { folder, uid: message.uid, id: image.id },
      })),
    ],
  };
}
