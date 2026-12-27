import { profileFromCore, type MailTemplate } from "@aven/client";
import {
  editorText,
  fillHtml,
  fillText,
  isPlainHtml,
  missingFields,
  ownFields,
  textToHtml,
  type FieldValues,
} from "@aven/client/display";
import type { Me as CoreMe } from "@monorise-team/sdk";

/** Moje dane do pól szablonu; bez odpowiedzi z Core pola zostają puste i AvenMail o nie zapyta. */
const myFields = (me: CoreMe | null): FieldValues => (me ? ownFields(profileFromCore(me)) : {});

/** Szablon tak, jak trafi do pola treści: zwykły tekst z moimi danymi. */
export const templateText = ({ content }: Pick<MailTemplate, "content">, me: CoreMe | null): string =>
  fillText(editorText(content), myFields(me));

/** Podpis w formularzu. Zwykły zmienia się w polu, a podpis z formatowaniem (`html`) telefon tylko pokazuje. */
export interface SignatureDraft {
  text: string;
  html?: string;
}

export const signatureDraft = (html: string): SignatureDraft =>
  isPlainHtml(html) ? { text: editorText(html) } : { text: editorText(html), html };

/** Podpis firmowy z moimi danymi. Z pustym polem jest zwykłym tekstem, żeby dało się je uzupełnić na telefonie. */
export function companySignatureDraft(companySignature: string, me: CoreMe | null): SignatureDraft {
  const html = fillHtml(companySignature, myFields(me));
  return missingFields({ text: "", html }).length ? { text: editorText(html) } : signatureDraft(html);
}

export const signatureHtml = ({ text, html }: SignatureDraft): string => html ?? (text.trim() ? textToHtml(text) : "");
