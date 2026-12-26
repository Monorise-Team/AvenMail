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

/** Adres wpisany w oknie linku, np. „acme.com” albo „anna@acme.com”, jako pełny link; `null`, gdy to nie adres. */
export function linkAddress(value: string): string | null {
  const text = value.trim();
  if (!text || /\s/.test(text)) return null;
  if (/^(?:mailto|tel):./i.test(text)) return text;
  if (/^[^@/:]+@[^@/:]+\.[^@/:]+$/.test(text)) return `mailto:${text}`;
  const url = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  if (!URL.canParse(url)) return null;
  const { hostname, username } = new URL(url);
  return !username && (hostname === "localhost" || /[^.]\.[^.]+$/.test(hostname)) ? url : null;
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
