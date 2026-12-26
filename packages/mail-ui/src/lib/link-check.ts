import { checkLinks, normalizeUrl, type LinkCandidate, type SuspiciousLink } from "@aven/client/display";
import type { Message } from "@aven/contracts";

// Nie zbieramy linków z kontenerów, których i tak nie pokazujemy w treści wiadomości.
const IGNORED_CONTAINERS = "noscript, svg, iframe, object, embed, math, textarea, title, script, style, template";

function linkText(anchor: Element): string {
  const text = anchor.textContent ?? "";
  if (text.trim()) return text;
  for (const image of anchor.querySelectorAll("img[alt]")) {
    const alt = image.getAttribute("alt") ?? "";
    if (alt.trim()) return alt;
  }
  return "";
}

/**
 * Zbiera linki z HTML w osobnym, martwym dokumencie (`DOMParser`), bez przenoszenia węzłów do strony, dzięki czemu
 * przeglądarka nie pobiera obrazów z internetu. Dla zwykłego tekstu zwraca pustą listę, bo widoczny adres jest prawdziwy.
 */
export function suspiciousLinks(message: Pick<Message, "html">): SuspiciousLink[] {
  if (!message.html) return [];
  const doc = new DOMParser().parseFromString(message.html, "text/html");
  const candidates: LinkCandidate[] = [];
  for (const anchor of doc.querySelectorAll("a[href]")) {
    if (anchor.closest(IGNORED_CONTAINERS)) continue;
    const rawHref = anchor.getAttribute("href");
    if (!rawHref) continue;
    candidates.push({ text: linkText(anchor), href: normalizeUrl(rawHref) });
  }
  return checkLinks(candidates);
}
