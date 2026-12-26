import {
  canonicalLinkUrl,
  checkLinks,
  normalizeUrl,
  type LinkCandidate,
  type SuspiciousLink,
} from "@aven/client/display";
import { Parser } from "htmlparser2";
import { DROPPED } from "./message-html";

// O jeden znak więcej niż limit w regułach, żeby nie uciąć długiego tekstu do samego adresu
const MAX_TEXT = 2049;

export interface MessageLinks {
  links: readonly LinkCandidate[];
  warnings: readonly SuspiciousLink[];
}

/** Linki wiadomości z ich widocznym tekstem (albo opisem obrazu) i ostrzeżenia ze wspólnych reguł. */
export function checkMessageLinks(html: string): MessageLinks {
  const links: LinkCandidate[] = [];
  const open: { href: string; text: string; alt: string }[] = [];
  let dropped = 0;

  const close = () => {
    const link = open.pop();
    if (link) links.push({ text: link.text.trim() ? link.text : link.alt, href: link.href });
  };
  const parser = new Parser({
    onopentag(tag, attributes) {
      const link = open.at(-1);
      if (dropped > 0 || DROPPED.has(tag)) dropped += 1;
      else if (tag === "a") open.push({ href: normalizeUrl(attributes["href"] ?? ""), text: "", alt: "" });
      else if (tag === "img" && link) link.alt ||= (attributes["alt"] ?? "").trim().slice(0, MAX_TEXT);
    },
    ontext(text) {
      const link = open.at(-1);
      if (dropped === 0 && link) link.text += text.slice(0, MAX_TEXT - link.text.length);
    },
    onclosetag(tag) {
      if (dropped > 0) dropped -= 1;
      else if (tag === "a") close();
    },
  });
  parser.end(html);
  while (open.length > 0) close();

  return { links, warnings: checkLinks(links) };
}

/** Ostrzeżenie dla dotkniętego adresu; widok strony oddaje go w postaci znormalizowanej. */
export function findSuspiciousLink({ links }: MessageLinks, url: string): SuspiciousLink | null {
  const address = canonicalLinkUrl(url);
  if (!address) return null;
  const touched = links.filter(({ href }) => canonicalLinkUrl(href) === address);
  return checkLinks([...touched, { text: "", href: url }])[0] ?? null;
}
