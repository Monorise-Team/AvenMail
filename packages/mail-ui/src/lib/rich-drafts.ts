import {
  attachmentName,
  forwardDraft,
  forwardHeader,
  messageHtml,
  quoteContent,
  replyDraft,
  replyHeader,
  textToHtml,
  type Draft,
} from "@aven/client/display";
import type { MailAccount, Message } from "@aven/contracts";
import { quotedMessage } from "./html.js";

/** Szkic dla edytora z formatowaniem: zwykły tekst, np. z linku `mailto:`, staje się akapitami. */
export const richDraft = (draft: Draft): Draft => ({
  ...draft,
  html: draft.html ?? messageHtml(textToHtml(draft.text), null),
});

/** Odpowiedź z cytatem, który wygląda jak oryginał. */
export function richReply(message: Message, account: Pick<MailAccount, "email">, all: boolean): Draft {
  const quote = quoteContent({ kind: "reply", header: replyHeader(message), html: quotedMessage(message).html });
  return { ...replyDraft(message, account, all), html: messageHtml("<p></p>", quote) };
}

/** Przekazanie dalej z wyglądem oryginału; obrazy za duże na treść idą jako zwykłe pliki. */
export function richForward(message: Message, folder: string): Draft {
  const draft = forwardDraft(message, folder);
  const { html, withoutImages } = quotedMessage(message);
  const images = message.attachments.filter(({ inline }) => inline && withoutImages);
  return {
    ...draft,
    html: messageHtml("<p></p>", quoteContent({ kind: "forward", header: forwardHeader(message), html })),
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
