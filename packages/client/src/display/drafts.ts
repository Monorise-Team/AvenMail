import {
  MAX_ATTACHMENTS_BYTES,
  MAX_HTML_LENGTH,
  type Address,
  type Attachment,
  type AttachmentRef,
  type DraftRequest,
  type DraftResult,
  type MailAccount,
  type Message,
  type MessageRef,
  type SendRequest,
  type TemplateField,
} from "@aven/contracts";
import { forwardHeader, formatAddresses, formatSize, parseAddresses, prefixSubject, quoteForReply } from "./format.js";
import { editorText, htmlToText } from "./rich.js";
import { missingFields, missingFieldsProblem } from "./templates.js";

/** Plik przy pisanej wiadomości: nowy z urządzenia (`file`) albo z innej wiadomości w skrzynce (`ref`). */
export type DraftAttachment = {
  name: string;
  size: number;
  /** Skąd plik jest naprawdę. Każdy zapis wersji roboczej zmienia `ref`, a miniatura nie może pobierać się od nowa. */
  origin?: Blob | AttachmentRef;
} & ({ file: Blob } | { ref: AttachmentRef });

/** Pisana wiadomość; adresy zostają tekstem z pola, dopóki osoba nie wyśle. */
export interface Draft {
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  /** Zwykły tekst; nieużywany, gdy wiadomość ma `html`. */
  text: string;
  /** Treść z formatowaniem, gotowa do wysłania razem z cytatem; zwykły tekst powstaje z niej przy zapisie. */
  html?: string;
  attachments: DraftAttachment[];
  inReplyTo?: string;
  references?: string[];
  /** Zapisana wersja robocza na serwerze poczty, jeśli już istnieje. */
  saved?: MessageRef;
}

export const emptyDraft: Draft = { to: "", cc: "", bcc: "", subject: "", text: "", attachments: [] };

/** Podpis skrzynki zwykłym tekstem, oddzielony od treści pustym wierszem. */
const signatureText = ({ signature }: Pick<MailAccount, "signature">): string => {
  const text = signature ? editorText(signature) : "";
  return text ? `\n\n${text}` : "";
};

/**
 * Podmienia zwykły podpis po zmianie skrzynki. Szuka ostatniego wystąpienia poprzedniego podpisu (z pustym wierszem
 * przed nim, kończącego się końcem tekstu albo końcem wiersza); jeśli osoba go zmieniła albo usunęła, zostawia treść.
 */
export function swapSignatureText(
  text: string,
  previous: Pick<MailAccount, "signature">,
  next: Pick<MailAccount, "signature">,
): string {
  const before = signatureText(previous);
  const after = signatureText(next);
  if (before === after) return text;
  if (!before) return text + after;
  let from = text.length;
  while (from >= 0) {
    const index = text.lastIndexOf(before, from);
    if (index < 0) return text;
    const end = index + before.length;
    if (end === text.length || text[end] === "\n") {
      return text.slice(0, index) + after + text.slice(end);
    }
    if (index === 0) break;
    from = index - 1;
  }
  return text;
}

/** Nowa wiadomość z podpisem skrzynki; `start` to np. odbiorca albo szkic z linku `mailto:`. */
export function newDraft(account: Pick<MailAccount, "signature">, start: Partial<Draft> = {}): Draft {
  const draft = { ...emptyDraft, ...start };
  return { ...draft, text: draft.text + signatureText(account) };
}

/** Tyle poprzednich wiadomości przyjmuje serwer przy wysyłaniu. */
const MAX_REPLY_REFERENCES = 100;

/**
 * Odpowiedź do nadawcy albo, z `all`, także do pozostałych odbiorców (bez własnej skrzynki). Odpowiedź na własną
 * wysłaną wiadomość idzie do osób, do których była wysłana, a nie do siebie.
 */
export function replyDraft(message: Message, account: Pick<MailAccount, "email" | "signature">, all: boolean): Draft {
  const isOwn = ({ address }: Address) => address.toLowerCase() === account.email.toLowerCase();
  const withoutOwn = (people: Address[]) => people.filter((person) => !isOwn(person));
  const sentTo = message.from && isOwn(message.from) ? withoutOwn(message.to) : [];
  const sender = message.replyTo.length ? message.replyTo : message.from ? [message.from] : [];
  const recipients = sentTo.length ? sentTo : sender;
  const others = all ? withoutOwn(sentTo.length ? message.cc : [...message.to, ...message.cc]) : [];
  const references = [...message.references, ...(message.messageId ? [message.messageId] : [])];
  return {
    to: recipients.map((a) => a.address).join(", "),
    cc: others.map((a) => a.address).join(", "),
    bcc: "",
    subject: prefixSubject("Re", message.subject),
    text: signatureText(account) + quoteForReply(message),
    attachments: [],
    inReplyTo: message.messageId ?? undefined,
    // Początek rozmowy i jej koniec wystarczą programom pocztowym, żeby ją złożyć
    references:
      references.length > MAX_REPLY_REFERENCES
        ? [references[0]!, ...references.slice(1 - MAX_REPLY_REFERENCES)]
        : references,
  };
}

/** Otwiera zapisaną wersję roboczą do dalszego pisania. */
export function draftFromMessage(message: Message, folder: string): Draft {
  return {
    to: formatAddresses(message.to),
    cc: formatAddresses(message.cc),
    bcc: formatAddresses(message.bcc),
    subject: message.subject,
    text: message.text ?? "",
    html: message.html ?? undefined,
    attachments: listedAttachments(message).map((attachment) => ({
      name: attachmentName(attachment),
      size: attachment.size,
      ref: { folder, uid: message.uid, id: attachment.id },
    })),
    inReplyTo: message.inReplyTo ?? undefined,
    references: message.references.length ? message.references : undefined,
    saved: { folder, uid: message.uid },
  };
}

/** Przekazanie dalej razem z plikami; serwer bierze je prosto ze skrzynki, bez pobierania na urządzenie. */
export function forwardDraft(message: Message, folder: string, account: Pick<MailAccount, "signature">): Draft {
  return {
    ...emptyDraft,
    subject: prefixSubject("Fwd", message.subject),
    text: `${signatureText(account)}\n\n${forwardHeader(message)}\n\n${message.text ?? ""}`,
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

/** Powód, dla którego nie da się zapisać ani wysłać wiadomości o takiej wielkości, albo `null`. */
export function sizeProblem({ attachments, html = "" }: Pick<Draft, "attachments" | "html">): string | null {
  if (html.length > MAX_HTML_LENGTH) return "Obrazy w treści są razem za duże. Dodaj je jako pliki.";
  return attachmentsProblem(attachments);
}

const contentOf = ({ text, html }: Pick<Draft, "text" | "html">) =>
  html === undefined ? { text } : { text: htmlToText(html), html };

function sameAttachment(a: DraftAttachment, b: DraftAttachment): boolean {
  if (a === b) return true;
  if ("ref" in a && "ref" in b) {
    return a.ref.folder === b.ref.folder && a.ref.uid === b.ref.uid && a.ref.id === b.ref.id;
  }
  return false;
}

/** Czy oba stany formularza mają taką samą treść, odbiorców i listę plików. */
export function sameDraft(a: Draft, b: Draft): boolean {
  return (
    a.to === b.to &&
    a.cc === b.cc &&
    a.bcc === b.bcc &&
    a.subject === b.subject &&
    (a.html ?? a.text) === (b.html ?? b.text) &&
    a.attachments.length === b.attachments.length &&
    a.attachments.every((attachment, index) => sameAttachment(attachment, b.attachments[index]!))
  );
}

/** Nie zapisujemy formularza, którego osoba nie zmieniła albo wyczyściła do zera. */
export function isEmptyDraft(draft: Draft, initial?: Draft): boolean {
  if (initial && sameDraft(draft, initial)) return true;
  return (
    draft.to.trim() === "" &&
    draft.cc.trim() === "" &&
    draft.bcc.trim() === "" &&
    draft.subject.trim() === "" &&
    contentOf(draft).text.trim() === "" &&
    !/<img\s/i.test(draft.html ?? "") &&
    draft.attachments.length === 0
  );
}

/** Wersja robocza do zapisu: niedokończone adresy pomija, a sprawdza tylko wielkość wiadomości. */
export function draftToSave(draft: Draft): { input: DraftRequest; files: Blob[] } | { problem: string } {
  const tooLarge = sizeProblem(draft);
  if (tooLarge) return { problem: tooLarge };
  return {
    input: {
      to: parseAddresses(draft.to).addresses,
      cc: parseAddresses(draft.cc).addresses,
      bcc: parseAddresses(draft.bcc).addresses,
      subject: draft.subject,
      ...contentOf(draft),
      inReplyTo: draft.inReplyTo,
      references: draft.references,
      attachments: draft.attachments.flatMap((attachment) => ("ref" in attachment ? [attachment.ref] : [])),
      replaces: draft.saved,
    },
    files: draft.attachments.flatMap((attachment) => ("file" in attachment ? [attachment.file] : [])),
  };
}

/**
 * Scala wynik zapisu z aktualnym stanem formularza: pliki ze zrzutu dostają odwołania do nowej wersji (po tożsamości
 * obiektów, w kolejności serwera), a dodane lub usunięte w trakcie zapisu zostają bez zmian.
 */
export function afterSave(current: Draft, savedSnapshot: Draft, result: DraftResult): Draft {
  const ordered = [
    ...savedSnapshot.attachments.filter((attachment) => "ref" in attachment),
    ...savedSnapshot.attachments.filter((attachment) => "file" in attachment),
  ];
  const mapped = new Map<DraftAttachment, DraftAttachment>();
  ordered.forEach((attachment, index) => {
    const stored = result.attachments[index];
    if (!stored) return;
    mapped.set(attachment, {
      name: stored.filename ?? attachment.name,
      size: stored.size,
      origin: attachment.origin ?? ("file" in attachment ? attachment.file : attachment.ref),
      ref: { folder: result.folder, uid: result.uid, id: stored.id },
    });
  });
  return {
    ...current,
    saved: { folder: result.folder, uid: result.uid },
    attachments: current.attachments.map((attachment) => mapped.get(attachment) ?? attachment),
  };
}

/** Powód, dla którego nie można wysłać wiadomości; `missing` to puste pola z szablonu, o które aplikacja zapyta. */
export interface SendProblem {
  problem: string;
  missing?: TemplateField[];
}

/** Wiadomość gotowa do wysłania albo powód, dla którego nie można jej wysłać. */
export function draftToSend(draft: Draft): { input: SendRequest; files: Blob[] } | SendProblem {
  const to = parseAddresses(draft.to);
  const cc = parseAddresses(draft.cc);
  const bcc = parseAddresses(draft.bcc);
  const invalid = [...to.invalid, ...cc.invalid, ...bcc.invalid];
  if (invalid.length) return { problem: `Niepoprawny adres: ${invalid.join(", ")}` };
  if (!to.addresses.length) return { problem: "Podaj co najmniej jednego odbiorcę" };
  const missing = missingFields(draft);
  if (missing.length) return { problem: missingFieldsProblem(missing), missing };
  const tooLarge = sizeProblem(draft);
  if (tooLarge) return { problem: tooLarge };
  return {
    input: {
      to: to.addresses,
      cc: cc.addresses,
      bcc: bcc.addresses,
      subject: draft.subject,
      ...contentOf(draft),
      inReplyTo: draft.inReplyTo,
      references: draft.references,
      attachments: draft.attachments.flatMap((attachment) => ("ref" in attachment ? [attachment.ref] : [])),
      draft: draft.saved,
    },
    files: draft.attachments.flatMap((attachment) => ("file" in attachment ? [attachment.file] : [])),
  };
}
