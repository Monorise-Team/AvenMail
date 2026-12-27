import type { Address, Folder, FolderRole, Message, MessageSummary, Security, ServerSettings } from "@aven/contracts";

const time = new Intl.DateTimeFormat("pl-PL", { hour: "2-digit", minute: "2-digit" });
const dayMonth = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "short" });
const full = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "numeric", year: "numeric" });
const long = new Intl.DateTimeFormat("pl-PL", { dateStyle: "long", timeStyle: "short" });

/** Data w liście: dziś godzina, w tym roku dzień i miesiąc, wcześniej pełna data. */
export function listDate(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (date.toDateString() === now.toDateString()) return time.format(date);
  if (date.getFullYear() === now.getFullYear()) return dayMonth.format(date);
  return full.format(date);
}

export const formatTime = (date: Date): string => time.format(date);

export const readerDate = (iso: string): string => long.format(new Date(iso));

export const displayName = (address: Address | null | undefined): string =>
  address ? address.name || address.address : "(bez nadawcy)";

/** Osoba w wierszu listy: nadawca, a w „Wysłanych” i „Wersjach roboczych” odbiorcy. */
export function listPerson(
  message: Pick<MessageSummary, "from" | "to">,
  role: FolderRole | null | undefined,
): { title: string; name: string; address: string } {
  const outgoing = role === "sent" || role === "drafts";
  const person = outgoing ? message.to[0] : message.from;
  const name = person ? displayName(person) : outgoing ? "(bez odbiorcy)" : displayName(null);
  const title = !outgoing ? name : person ? `Do: ${message.to.map(displayName).join(", ")}` : name;
  return { title, name, address: person?.address ?? "?" };
}

/** Nazwa ze znakiem, który rozdziela adresy, np. „Nowak, Anna”, musi być w cudzysłowie. */
const quotedName = (name: string): string => (/[,;<>"\n]/.test(name) ? `"${name.replace(/["\n]/g, "").trim()}"` : name);

export const formatAddresses = (list: Address[]): string =>
  list.map((a) => (a.name ? `${quotedName(a.name)} <${a.address}>` : a.address)).join(", ");

/** „Anna <anna@acme.com>, marek@nowak.pl” → lista adresów; zwraca też niepoprawne fragmenty. */
export function parseAddresses(value: string): { addresses: Address[]; invalid: string[] } {
  const addresses: Address[] = [];
  const invalid: string[] = [];
  // Przecinek w cudzysłowie należy do nazwy; niedomknięty cudzysłów to zwykły znak
  for (const part of (value.match(/(?:"[^"\n]*"|[^,;\n])+/g) ?? []).map((p) => p.trim()).filter(Boolean)) {
    const match = /^(?:"([^"]*)"|([^"<]*))\s*<([^>]+)>$/.exec(part);
    const name = (match?.[1] ?? match?.[2])?.trim() || null;
    const address = (match ? match[3]! : part).trim();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) addresses.push({ name, address });
    else invalid.push(part);
  }
  return { addresses, invalid };
}

export const FOLDER_NAMES: Record<FolderRole, string> = {
  inbox: "Odebrane",
  flagged: "Oznaczone",
  drafts: "Wersje robocze",
  sent: "Wysłane",
  archive: "Archiwum",
  junk: "Spam",
  trash: "Kosz",
  all: "Cała poczta",
};

/** Nazwa folderu: polska dla znanych ról, a dla własnych folderów taka jak na serwerze poczty. */
export const folderLabel = (folder: Pick<Folder, "name" | "role">): string =>
  folder.role ? FOLDER_NAMES[folder.role] : folder.name;

export const SECURITY_LABELS: Readonly<Record<Security, string>> = {
  ssl: "SSL/TLS",
  starttls: "STARTTLS",
  none: "Bez szyfrowania",
};

/** Adres serwera poczty w jednym wierszu, np. „imap.acme.com, port 993, SSL/TLS”. */
export const serverLabel = ({ host, port, security }: ServerSettings): string =>
  `${host}, port ${port}, ${SECURITY_LABELS[security]}`;

/** Rozmiar załącznika, np. „114 KB”. */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

/** Wiersz nad cytatem w odpowiedzi. */
export const replyHeader = ({ from, date }: Pick<MessageSummary, "from" | "date">): string =>
  `${readerDate(date)}, ${displayName(from)} napisał(a):`;

export function quoteForReply(message: Pick<Message, "text" | "from" | "date">): string {
  const quoted = (message.text ?? "")
    .trimEnd()
    .split("\n")
    .map((line) => `> ${line}`.trimEnd())
    .join("\n");
  return `\n\n${replyHeader(message)}\n${quoted}`;
}

/** Nagłówek nad przekazywaną wiadomością: od kogo, kiedy, jaki temat i do kogo. */
export function forwardHeader({
  from,
  date,
  subject,
  to,
  cc,
}: Pick<Message, "from" | "date" | "subject" | "to" | "cc">): string {
  const rows = [
    ["Od", from ? formatAddresses([from]) : ""],
    ["Data", readerDate(date)],
    ["Temat", subject],
    ["Do", formatAddresses(to)],
    ["DW", formatAddresses(cc)],
  ];
  return ["Przekazana wiadomość", ...rows.flatMap(([label, value]) => (value ? [`${label}: ${value}`] : []))].join(
    "\n",
  );
}

export function prefixSubject(prefix: "Re" | "Fwd", subject: string): string {
  return new RegExp(`^${prefix}:`, "i").test(subject.trim()) ? subject : `${prefix}: ${subject}`;
}

/** Polska odmiana rzeczownika po liczbie (bez `Intl.PluralRules`, którego nie ma silnik Hermes na telefonie). */
export function polishPlural(count: number, one: string, few: string, many: string): string {
  if (count === 1) return one;
  const mod10 = count % 10;
  const mod100 = count % 100;
  return mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14) ? few : many;
}
