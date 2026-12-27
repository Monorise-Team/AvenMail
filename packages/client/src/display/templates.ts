/**
 * Pola szablonów i podpisu firmowego (ADR-0129), np. „[imię i nazwisko odbiorcy]”. W treści z formatowaniem pole ma
 * znacznik `data-field`, a w zwykłym tekście samą nazwę w nawiasie, więc przeżywa też zapis wersji roboczej.
 */
import { TEMPLATE_FIELDS, type Contact, type Me, type TemplateField } from "@aven/contracts";
import type { Draft } from "./drafts.js";
import { parseAddresses } from "./format.js";
import { escapeHtml, QUOTE_CLASS } from "./rich.js";

export const FIELD_LABELS: Readonly<Record<TemplateField, string>> = {
  recipient: "imię i nazwisko odbiorcy",
  sender: "moje imię i nazwisko",
  position: "moje stanowisko",
  company: "nazwa firmy",
};

/** Nazwa pola na początku wiersza, np. w menu albo jako etykieta. */
export const fieldTitle = (field: TemplateField): string =>
  FIELD_LABELS[field].charAt(0).toUpperCase() + FIELD_LABELS[field].slice(1);

/** Pola, które mają sens w podpisie: odbiorcy jeszcze wtedy nie ma. */
export const SIGNATURE_FIELDS = TEMPLATE_FIELDS.filter((field) => field !== "recipient");

export const fieldToken = (field: TemplateField): string => `[${FIELD_LABELS[field]}]`;

export const fieldHtml = (field: TemplateField): string => `<span data-field="${field}">${fieldToken(field)}</span>`;

/** Wartości pól; puste pole zostaje w treści, a przed wysłaniem AvenMail o nie zapyta. */
export type FieldValues = Partial<Readonly<Record<TemplateField, string | null>>>;

/** Moje dane z Core. AvenMail wpisuje je od razu przy wstawianiu szablonu albo podpisu. */
export const ownFields = ({ employee, organization }: Pick<Me, "employee" | "organization">): FieldValues => ({
  sender: employee.fullName,
  position: employee.jobTitle,
  company: organization.name,
});

/**
 * Imię i nazwisko odbiorcy z pola „Do” albo z podpowiedzi adresów. `null` przy kilku osobach, bo nie wiadomo, do której
 * się zwrócić, i gdy znamy sam adres.
 */
export function recipientName(to: string, contacts: readonly Contact[] = []): string | null {
  const { addresses, invalid } = parseAddresses(to);
  const [person] = addresses;
  if (!person || addresses.length > 1 || invalid.length) return null;
  const address = person.address.toLowerCase();
  const name = person.name ?? contacts.find((contact) => contact.address.toLowerCase() === address)?.name;
  return name && !name.includes("@") ? name.trim() || null : null;
}

const FIELD_SPAN = /<span\b[^>]*\bdata-field="([a-z]+)"[^>]*>([\s\S]*?)<\/span>/g;

export const isTemplateField = (name: string): name is TemplateField =>
  (TEMPLATE_FIELDS as readonly string[]).includes(name);

/** Wypełnia pola w zwykłym tekście. */
export function fillText(text: string, values: FieldValues): string {
  return TEMPLATE_FIELDS.reduce((filled, field) => {
    const value = values[field]?.trim();
    return value ? filled.replaceAll(fieldToken(field), () => value) : filled;
  }, text);
}

/** Wypełnia pola w treści z formatowaniem; wartość zostaje zwykłym tekstem. */
export function fillHtml(html: string, values: FieldValues): string {
  const escaped = Object.fromEntries(
    Object.entries(values).map(([field, value]) => [field, value && escapeHtml(value.trim())]),
  ) as FieldValues;
  const spans = html.replace(FIELD_SPAN, (span, name: string, label: string) =>
    isTemplateField(name) ? escaped[name] || span : label,
  );
  return fillText(spans, escaped);
}

type Content = Pick<Draft, "text" | "html">;

const QUOTE_START = `<div class="${QUOTE_CLASS}">`;
const FORWARD_START = /^Przekazana wiadomość\n(?:Od|Data|Temat): /m;

/** Zmienia tylko to, co napisała osoba: cytat i przekazywana wiadomość to cudze słowa, nawet z takim samym nawiasem. */
function mapOwn<T extends Content>(
  draft: T,
  change: { html: (own: string) => string; text: (own: string) => string },
): T {
  if (draft.html !== undefined) {
    const quote = draft.html.indexOf(QUOTE_START);
    const end = quote < 0 ? draft.html.length : quote;
    return { ...draft, html: change.html(draft.html.slice(0, end)) + draft.html.slice(end) };
  }
  const forwarded = draft.text.search(FORWARD_START);
  const end = forwarded < 0 ? draft.text.length : forwarded;
  const lines = draft.text.slice(0, end).split("\n");
  const own = lines.map((line, index) => {
    const isQuoteHeader = line.endsWith("napisał(a):") && lines[index + 1]?.startsWith(">");
    return line.startsWith(">") || isQuoteHeader ? line : change.text(line);
  });
  return { ...draft, text: own.join("\n") + draft.text.slice(end) };
}

/** Wypełnia pola w pisanej wiadomości. */
export const fillDraft = <T extends Content>(draft: T, values: FieldValues): T =>
  mapOwn(draft, { html: (own) => fillHtml(own, values), text: (own) => fillText(own, values) });

/** Pola, które zostały puste w tym, co napisała osoba. */
export function missingFields(draft: Content): TemplateField[] {
  const missing = new Set<TemplateField>();
  const find = (own: string) => {
    for (const field of TEMPLATE_FIELDS) if (own.includes(fieldToken(field))) missing.add(field);
    return own;
  };
  const findHtml = (own: string) => {
    for (const [, name = ""] of own.matchAll(FIELD_SPAN)) if (isTemplateField(name)) missing.add(name);
    return find(own);
  };
  mapOwn(draft, { html: findHtml, text: find });
  return TEMPLATE_FIELDS.filter((field) => missing.has(field));
}

/** Powód, dla którego wiadomość albo podpis z pustymi polami nie wychodzi dalej. */
export const missingFieldsProblem = (fields: readonly TemplateField[], before = "wysłaniem"): string =>
  `Uzupełnij przed ${before}: ${fields.map((field) => FIELD_LABELS[field]).join(", ")}`;
