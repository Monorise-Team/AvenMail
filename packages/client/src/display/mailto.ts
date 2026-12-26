/** Linki `mailto:` z treści wiadomości i ze stron (RFC 6068). */
import { emptyDraft, type Draft } from "./drafts.js";

const MAILTO = /^mailto:/i;

export const isMailto = (href: string): boolean => MAILTO.test(href.trim());

/** Uszkodzony zapis `%` zostaje taki, jaki jest, zamiast blokować cały link. */
function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/** Nowa wiadomość z linku. Inne pola, np. pliki z dysku, celowo pomijamy, bo link pochodzi od obcej osoby. */
export function draftFromMailto(href: string): Draft {
  const [address = "", ...rest] = href.trim().replace(MAILTO, "").split("?");
  const fields = { to: [decode(address)], cc: [] as string[], bcc: [] as string[], subject: "", body: "" };
  for (const pair of rest.join("?").split("&")) {
    const [name = "", ...value] = pair.split("=");
    const text = decode(value.join("="));
    switch (decode(name).toLowerCase()) {
      case "to":
        fields.to.push(text);
        break;
      case "cc":
        fields.cc.push(text);
        break;
      case "bcc":
        fields.bcc.push(text);
        break;
      case "subject":
        fields.subject = text;
        break;
      case "body":
        fields.body = text;
        break;
    }
  }
  const people = (list: string[]) => list.map(oneLine).filter(Boolean).join(", ");
  return {
    ...emptyDraft,
    to: people(fields.to),
    cc: people(fields.cc),
    bcc: people(fields.bcc),
    subject: oneLine(fields.subject),
    text: fields.body.replace(/\r\n?/g, "\n"),
  };
}
