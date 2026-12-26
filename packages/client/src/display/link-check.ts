import {
  decodeHost,
  decodePunycode,
  DIGITS,
  findAuthorityEnd,
  parseHttpUrl,
  registrableDomain,
  safeDecodeOnce,
  SCHEME_PREFIX,
  toAsciiDomain,
  type ParsedUrl,
} from "./link-address.js";

/**
 * Ostrzeżenia o linkach, które udają inny adres. Wszystko dzieje się na urządzeniu osoby: żaden adres nie trafia
 * do sieci, bazy ani logów. Fałszywy alarm szkodzi bardziej niż przeoczenie, bo uczy ignorować ostrzeżenia, więc
 * w razie wątpliwości reguły milczą.
 */

export type SuspiciousLinkReason = "other-address" | "ip-address" | "misleading-name" | "lookalike";

export interface LinkCandidate {
  text: string;
  href: string;
}

export interface SuspiciousLink {
  text: string;
  host: string;
  reason: SuspiciousLinkReason;
}

export const LINK_WARNING_TITLE = "Uważaj na linki w tej wiadomości";
export const LINK_OPEN_TITLE = "Otworzyć ten link?";

const MAX_WARNINGS = 20;
const MAX_VISIBLE_TEXT_LENGTH = 2048;
const MAX_TRACKING_SCAN_LENGTH = 8192;

/** Od najważniejszego powodu. */
const REASONS: readonly SuspiciousLinkReason[] = ["misleading-name", "other-address", "lookalike", "ip-address"];

/**
 * Usługi wysyłki newsletterów i filtry firmowe podmieniają każdy link na swój, a prawdziwy adres chowają w kodzie.
 * Bez tego wyjątku ostrzegałby prawie każdy newsletter ze stopką „www.acme.com”.
 */
const LINK_REWRITERS = new Set(
  (
    "list-manage.com mandrillapp.com sendgrid.net mailgun.org mjt.lu awstrack.me sparkpostmail.com hubspotlinks.com " +
    "hubspotemail.net rs6.net createsend.com createsend1.com cmail19.com cmail20.com klclick.com klclick1.com " +
    "emlnk.com sendibt2.com sendibt3.com getresponse.com exacttarget.com exct.net customeriomail.com mlsend.com " +
    "t.co lnkd.in urldefense.com proofpoint.com mimecast.com mimecastprotect.com sophos.com"
  ).split(" "),
);

/** Końcówki, po których sama nazwa bez „www.” wygląda na adres; „jan.kowalski” i „faktura.pdf” nimi nie są. */
const COMMON_TOP_DOMAINS = new Set(
  (
    "com net org info biz edu gov mil int name mobi pro app dev cloud online site website shop store tech digital blog " +
    "news live space world agency company group team academy center email finance bank money travel club xyz top"
  ).split(" "),
);
const TWO_LETTER_FILE_TYPES = new Set("ai cs db gz js md ps py rb rs sh ts vb xz".split(" "));

// Znaki niewidoczne, którymi bywa rozbijany tekst linku (miękki łącznik, spacja zerowej szerokości, znaki kierunku).
const INVISIBLE_CHARS = /[\u00AD\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]|\u034F/g;
const BLANK_CHAR = /[\s\u00AD\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]|\u034F/;

/** Małe litery cyrylicy i greki, które wyglądają jak łacińskie. */
const LATIN_TWINS = new Set("асԁеһіјӏорԛѕѵԝхуαικνορςτυχϲϳ");

/** Obcina brzegi bez wyrażenia regularnego, które na bardzo długim tekście by się cofało. */
function trimBlank(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && BLANK_CHAR.test(value[start]!)) start += 1;
  while (end > start && BLANK_CHAR.test(value[end - 1]!)) end -= 1;
  return value.slice(start, end);
}

function cleanText(raw: string): string {
  const text = trimBlank(raw).slice(0, MAX_VISIBLE_TEXT_LENGTH);
  return text.replace(INVISIBLE_CHARS, "").replace(/\s+/g, " ").trim();
}

function looksLikeTopDomain(label: string): boolean {
  if (label.startsWith("xn--")) return decodePunycode(label.slice(4)) !== null;
  return /^[a-z]{2}$/.test(label) ? !TWO_LETTER_FILE_TYPES.has(label) : COMMON_TOP_DOMAINS.has(label);
}

/** Host adresu widocznego jako tekst linku; `null`, gdy tekst nie jest samym adresem. */
function visibleAddress(rawText: string, target: ParsedUrl): { host: string; text: string } | null {
  const trimmed = trimBlank(rawText);
  if (!trimmed || trimmed.length > MAX_VISIBLE_TEXT_LENGTH) return null;
  const text = trimmed.replace(INVISIBLE_CHARS, "");
  if (/\s/.test(text)) return null;

  const scheme = SCHEME_PREFIX.exec(text)?.[0] ?? "";
  const address = text.slice(scheme.length);
  const [name = "", port, ...more] = address.slice(0, findAuthorityEnd(address)).split(":");
  if (!name || name.includes("@") || more.length > 0 || (port !== undefined && !DIGITS.test(port))) return null;

  // Nazwa ucięta wielokropkiem nie ostrzega, gdy jej początek zgadza się z prawdziwym adresem
  const cut = /(?:…|\.\.\.)$/.test(name);
  const shown = cut ? name.replace(/[.…]+$/, "") : name;
  if (cut) {
    const start = shown.toLowerCase().replace(/^www\./, "");
    const hosts = [target.asciiHost, decodeHost(target.asciiHost)].map((host) => host.replace(/^www\./, ""));
    if (hosts.some((host) => host.startsWith(start))) return null;
  } else if (!scheme && shown.endsWith(".")) {
    return null;
  }

  const host = toAsciiDomain(shown);
  const labels = host?.split(".") ?? [];
  if (!host || labels.length < 2) return null;
  const last = labels.at(-1)!;
  if (scheme || labels[0] === "www") return /^[a-z]/.test(last) ? { host, text } : null;
  return looksLikeTopDomain(last) ? { host, text } : null;
}

/** Ta sama strona, także miejska: `www.krakow.pl` i `bip.krakow.pl`, choć `krakow.pl` jest też końcówką. */
function isSameSite(visibleHost: string, targetHost: string): boolean {
  const visible = registrableDomain(visibleHost);
  const target = registrableDomain(targetHost);
  return visible === target || targetHost.endsWith(`.${visible}`) || visibleHost.endsWith(`.${target}`);
}

/** Host pełnego adresu albo samej nazwy z kawałka ścieżki lub zapytania. */
function embeddedHost(value: string): string | null {
  const url = parseHttpUrl(value);
  if (url) return url.ipKind || url.rawUserinfo ? null : url.asciiHost;
  const name = value.slice(0, findAuthorityEnd(value)).split(":", 1)[0]!;
  return name.includes(".") ? toAsciiDomain(name) : null;
}

/** Zliczanie kliknięć: link prowadzi przez pośrednika, ale widoczny adres jest w nim zapisany wprost. */
function leadsThrough(remainder: string, visibleHost: string): boolean {
  const bounded = remainder.split("#", 1)[0]!.slice(0, MAX_TRACKING_SCAN_LENGTH);
  const queryIndex = bounded.indexOf("?");
  const path = queryIndex >= 0 ? bounded.slice(0, queryIndex) : bounded;
  const query = queryIndex >= 0 ? bounded.slice(queryIndex + 1) : "";
  const pieces = [
    ...query.split("&").map((pair) => safeDecodeOnce(pair.slice(pair.indexOf("=") + 1))),
    ...path.split("/").map(safeDecodeOnce),
    ...(safeDecodeOnce(path).match(/https?:\/\/[^\s&"'<>]+/gi) ?? []),
  ];
  const wanted = registrableDomain(visibleHost);
  return pieces.some((piece) => {
    const host = embeddedHost(piece);
    return host !== null && registrableDomain(host) === wanted;
  });
}

function isLatinLetter(code: number): boolean {
  return (
    (code >= 0x0041 && code <= 0x005a) ||
    (code >= 0x0061 && code <= 0x007a) ||
    (code >= 0x00c0 && code <= 0x024f && code !== 0x00d7 && code !== 0x00f7) ||
    (code >= 0x1e00 && code <= 0x1eff)
  );
}

function isCyrillic(code: number): boolean {
  return code >= 0x0400 && code <= 0x052f;
}

function isGreek(code: number): boolean {
  return (code >= 0x0370 && code <= 0x03ff) || (code >= 0x1f00 && code <= 0x1fff);
}

/** Nazwa z cyrylicą albo greką, którą można wziąć za łacińską: mieszanka alfabetów albo same podobne litery. */
function isLookalike(asciiHost: string): boolean {
  const labels = asciiHost.split(".");
  const latinEnd = !labels.at(-1)!.startsWith("xn--");
  return labels.some((label) => {
    const decoded = label.startsWith("xn--") ? decodePunycode(label.slice(4)) : null;
    if (!decoded) return false;
    let latin = false;
    let foreign = false;
    let twinsOnly = true;
    for (const letter of decoded.toLowerCase()) {
      const code = letter.codePointAt(0)!;
      if (isLatinLetter(code)) {
        latin = true;
      } else if (isCyrillic(code) || isGreek(code)) {
        foreign = true;
        if (!LATIN_TWINS.has(letter)) twinsOnly = false;
      }
    }
    // Nazwa w całości obca, razem z końcówką (`рос.рф`), nie udaje łacińskiej
    return foreign && (latin || (twinsOnly && latinEnd));
  });
}

/** Najważniejszy powód do ostrożności przy jednym linku albo `null`. */
export function checkLink({ text, href }: LinkCandidate): SuspiciousLink | null {
  const target = parseHttpUrl(href);
  if (!target) return null;
  const host = target.asciiHost;

  if (target.rawUserinfo) {
    // Bez części po dwukropku: to może być hasło
    const user = cleanText(safeDecodeOnce(target.rawUserinfo.split(":", 1)[0]!));
    return { text: user, host, reason: "misleading-name" };
  }

  // Własne adresy w sieci firmy, np. `http://intranet/`, nie są stroną z internetu
  if (target.isPrivateIp || (!target.ipKind && !host.includes("."))) return null;

  const visible = visibleAddress(text, target);
  if (
    visible &&
    (target.ipKind || (!isSameSite(visible.host, host) && !LINK_REWRITERS.has(registrableDomain(host)))) &&
    !leadsThrough(target.remainder, visible.host)
  ) {
    return { text: visible.text, host, reason: "other-address" };
  }

  if (!target.ipKind) return isLookalike(host) ? { text: decodeHost(host), host, reason: "lookalike" } : null;
  const shown = cleanText(text);
  return shown.includes(host) ? null : { text: shown, host, reason: "ip-address" };
}

/** Podejrzane linki bez powtórzeń, od najważniejszego powodu, najwyżej 20. */
export function checkLinks(links: Iterable<LinkCandidate>): SuspiciousLink[] {
  const found = new Map<string, SuspiciousLink>();
  for (const candidate of links) {
    const link = checkLink(candidate);
    if (!link) continue;
    const key = `${link.reason}\0${link.host}\0${link.text}`;
    if (!found.has(key)) found.set(key, link);
    if (found.size >= MAX_WARNINGS) break;
  }
  return [...found.values()].sort((a, b) => REASONS.indexOf(a.reason) - REASONS.indexOf(b.reason));
}

/** Skraca długi napis w środku, żeby zachować początek i koniec nazwy lub adresu. */
export function shortenMiddle(value: string, max = 48): string {
  const chars = [...value];
  if (chars.length <= max) return value;
  const keepStart = Math.ceil((max - 1) / 2);
  const keepEnd = Math.floor((max - 1) / 2);
  return `${chars.slice(0, keepStart).join("")}…${chars.slice(chars.length - keepEnd).join("")}`;
}

/** Jeden zrozumiały wiersz ostrzeżenia, wspólny dla przeglądarki, komputera i telefonu. */
export function describeSuspiciousLink(link: SuspiciousLink): string {
  const host = shortenMiddle(link.host);
  const text = shortenMiddle(link.text);
  switch (link.reason) {
    case "other-address":
      return `„${text}” prowadzi do ${host}`;
    case "ip-address":
      return text
        ? `Link „${text}” prowadzi do adresu ${host} zamiast do nazwy strony`
        : `Link prowadzi do adresu ${host} zamiast do nazwy strony`;
    case "misleading-name":
      return text ? `Adres ${host} udaje inną stronę: „${text}”` : `Adres ${host} udaje inną stronę`;
    case "lookalike":
      return link.text && link.text !== link.host
        ? `Nazwa ${text} (${host}) używa liter podobnych do łacińskich`
        : `Nazwa ${host} używa liter podobnych do łacińskich`;
  }
}

/** Najwyżej `maxLines` wierszy ostrzeżenia oraz podsumowanie „i jeszcze N”. */
export function formatLinkWarnings(links: readonly SuspiciousLink[], maxLines = 3): string[] {
  const lines = links.slice(0, maxLines).map(describeSuspiciousLink);
  if (links.length > maxLines) {
    lines.push(`i jeszcze ${links.length - maxLines}`);
  }
  return lines;
}
