/** Fragment zwykłego tekstu: zwykły albo adres strony do otwarcia. */
export interface TextPart {
  text: string;
  href?: string;
}

const URL_PATTERN = /https?:\/\/[^\s<>"]+/gi;

/** Znaki kończące zdanie nie należą do adresu; nawias tylko wtedy, gdy nie otwiera się w samym adresie. */
function trimUrl(url: string): string {
  let end = url.replace(/[.,;:!?'”„]+$/, "");
  while (end.endsWith(")") && !end.includes("(")) end = end.slice(0, -1).replace(/[.,;:!?'”„]+$/, "");
  return end;
}

/** Dzieli tekst wiadomości na zwykłe fragmenty i adresy `http(s)`, żeby dało się je otworzyć. */
export function splitLinks(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let from = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const href = trimUrl(match[0]);
    if (match.index > from) parts.push({ text: text.slice(from, match.index) });
    parts.push({ text: href, href });
    from = match.index + href.length;
  }
  if (from < text.length) parts.push({ text: text.slice(from) });
  return parts;
}
