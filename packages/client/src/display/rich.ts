/**
 * Treść z formatowaniem (HTML) i jej zwykły tekst. Same napisy, bez DOM, żeby działały też w aplikacji na telefon.
 * Cudzy HTML musi być wcześniej oczyszczony (`quotedHtml` w `@aven/mail-ui`).
 */

/** Cytowana albo przekazywana wiadomość pod treścią; po tej klasie okno pisania poznaje ją w wersji roboczej. */
export const QUOTE_CLASS = "aven-quote";

const ESCAPES: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };

export const escapeHtml = (text: string): string => text.replace(/[&<>"]/g, (character) => ESCAPES[character]!);

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };

function unescapeHtml(text: string): string {
  return text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi, (whole, decimal, hex, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? whole;
    const code = decimal ? Number(decimal) : Number.parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
}

/** Zwykły tekst jako akapity, po jednym na wiersz. */
export const textToHtml = (text: string): string =>
  text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join("");

/** Program odbiorcy nie zna stylów AvenMail, więc każdy znacznik z edytora dostaje własne. */
const ELEMENT_STYLES: Readonly<Record<string, string>> = {
  p: "margin:0",
  h1: "margin:16px 0 8px;font-size:22px;line-height:1.3",
  h2: "margin:14px 0 6px;font-size:18px;line-height:1.3",
  h3: "margin:12px 0 4px;font-size:16px;line-height:1.3",
  ul: "margin:4px 0;padding-left:24px",
  ol: "margin:4px 0;padding-left:24px",
  blockquote: "margin:8px 0;padding-left:12px;border-left:2px solid #cbd5da",
  pre: "margin:8px 0;padding:10px 12px;border-radius:6px;background:#f3f4f6;color:#1f2937;font-family:monospace;white-space:pre-wrap",
  code: "font-family:monospace",
  hr: "margin:12px 0;border:0;border-top:1px solid #cbd5da",
  img: "max-width:100%;height:auto",
};

const FONT = "font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5";

/** Treść z edytora gotowa do wysłania, z wyglądem niezależnym od programu odbiorcy. */
export function emailHtml(editorHtml: string): string {
  const styled = editorHtml
    // Pusty akapit nie miałby u odbiorcy wysokości
    .replace(/<p><\/p>/g, "<p><br></p>")
    .replace(/<(p|h[1-3]|ul|ol|blockquote|pre|code|hr|img)(?=[\s>])/g, (tag, name: string) => {
      return `${tag} style="${ELEMENT_STYLES[name]}"`;
    });
  return `<div style="${FONT}">${styled}</div>`;
}

/** Cytat w odpowiedzi (`reply`) albo przekazywana wiadomość; `header` to zwykły tekst, a `html` oczyszczona treść. */
export function quoteContent({ kind, header, html }: { kind: "reply" | "forward"; header: string; html: string }) {
  const lines = header.split("\n").map(escapeHtml).join("<br>");
  const content =
    kind === "reply"
      ? `<blockquote type="cite" style="${ELEMENT_STYLES.blockquote}">${html}</blockquote>`
      : `<div>${html}</div>`;
  return `<p style="margin:16px 0 8px">${lines}</p>${content}`;
}

/** Cała treść wiadomości: to, co napisała osoba, i pod spodem cytat, jeśli jest. */
export const messageHtml = (editorHtml: string, quote: string | null): string =>
  emailHtml(editorHtml) + (quote ? `<div class="${QUOTE_CLASS}">${quote}</div>` : "");

// ── HTML → zwykły tekst ─────────────────────────────────────────────────────

const TOKEN = /<!--[\s\S]*?-->|<(\/?)([a-z][a-z0-9]*)((?:"[^"]*"|'[^']*'|[^"'<>])*)>|([^<]+|<)/gi;
const HIDDEN = new Set(["style", "script", "title", "head", "template"]);
const HEADINGS = /^h[1-6]$/;
const BLOCKS = new Set(
  "address article aside center dd div dl dt fieldset figure footer form header main nav section table tr".split(" "),
);
/** Dłuższe adresy to zwykle linki śledzące z newsletterów, których nikt nie przepisze. */
const LONGEST_LINK = 200;

const attribute = (source: string, name: string): string | null => {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(source);
  return match ? unescapeHtml(match[1] ?? match[2] ?? "") : null;
};

/** Wiersze zwykłego tekstu; bieżący składa się z kawałków, bo sklejanie długiego napisu od nowa byłoby za wolne. */
class TextLines {
  readonly #lines: string[] = [];
  #parts: string[] = [];
  #marker = "";
  #gap = false;
  #lastQuotes = 0;
  quotes = 0;
  readonly lists: { ordered: boolean; next: number }[] = [];

  /** Miejsce w tekście, od którego zaczyna się link. */
  get position() {
    return { line: this.#lines.length, part: this.#parts.length };
  }

  textSince(start: TextLines["position"]): string {
    return this.#parts
      .slice(start.line === this.#lines.length ? start.part : 0)
      .join("")
      .trim();
  }

  write(text: string): void {
    if (this.#gap && text.trim()) {
      const last = this.#lines.at(-1);
      if (last && /[^>\s]/.test(last) && this.quotes <= this.#lastQuotes) this.#lines.push(this.#prefix.trimEnd());
      this.#gap = false;
    }
    const glued = this.#parts.length === 0 || this.#parts.at(-1)!.endsWith(" ") ? text.replace(/^ /, "") : text;
    if (glued) this.#parts.push(glued);
  }

  /** Tekst z zachowanymi odstępami, np. kod. */
  writeExact(text: string): void {
    const [first = "", ...rest] = text.split("\n");
    if (first) this.#parts.push(first);
    for (const line of rest) {
      this.push();
      if (line) this.#parts.push(line);
    }
  }

  push(): void {
    const indent = "  ".repeat(Math.max(0, this.lists.length - 1));
    const bullet = this.#marker || (this.lists.length ? "  " : "");
    this.#lines.push(`${this.#prefix}${indent}${bullet}${this.#parts.join("")}`.trimEnd());
    this.#lastQuotes = this.quotes;
    this.#parts = [];
    this.#marker = "";
  }

  /** Kończy wiersz, jeśli jest w nim jakaś treść. */
  flush(): void {
    if (this.#parts.some((part) => part.trim())) this.push();
    this.#parts = [];
  }

  /** Następny tekst oddzieli od poprzedniego pusty wiersz. */
  separate(): void {
    this.#gap = true;
  }

  openItem(): void {
    this.flush();
    const list = this.lists.at(-1);
    this.#marker = list?.ordered ? `${list.next++}. ` : "- ";
  }

  closeItem(): void {
    this.flush();
    // Pusta pozycja listy też jest wierszem
    if (this.#marker) this.push();
  }

  get #prefix(): string {
    return "> ".repeat(this.quotes);
  }

  toString(): string {
    this.flush();
    return this.#lines.join("\n").replaceAll("\u00a0", " ").replace(/^\n+/, "").trimEnd();
  }
}

const sameAddress = (label: string, href: string): boolean => {
  const bare = (url: string) => url.replace(/^https?:\/\/|\/$/gi, "").toLowerCase();
  return bare(label) === bare(href);
};

/** Zwykły tekst wiadomości dla programów bez HTML: listy, cytaty z „>” i adresy linków w nawiasach. */
export function htmlToText(html: string): string {
  const out = new TextLines();
  const links: { href: string; start: TextLines["position"] }[] = [];
  let preformatted = 0;
  let hidden: string | null = null;

  for (const [, closing, tag, attributes = "", text] of html.matchAll(TOKEN)) {
    const name = tag?.toLowerCase();
    if (hidden) {
      if (closing && name === hidden) hidden = null;
    } else if (text !== undefined) {
      if (preformatted) out.writeExact(unescapeHtml(text));
      else out.write(unescapeHtml(text.replace(/[ \t\r\n\f]+/g, " ")));
    } else if (!name) {
      continue;
    } else if (HIDDEN.has(name)) {
      if (!closing) hidden = name;
    } else if (name === "br") {
      out.push();
    } else if (name === "hr") {
      out.flush();
      out.write("---");
      out.push();
    } else if (name === "img") {
      const alt = attribute(attributes, "alt")?.trim();
      if (alt) out.write(`[${alt}]`);
    } else if (name === "a") {
      if (!closing) {
        links.push({ href: attribute(attributes, "href") ?? "", start: out.position });
        continue;
      }
      const link = links.pop();
      if (!link || !/^https?:/i.test(link.href) || link.href.length > LONGEST_LINK) continue;
      const label = out.textSince(link.start);
      if (label && !sameAddress(label, link.href)) out.write(` (${link.href})`);
    } else if (name === "td" || name === "th") {
      if (closing) out.write(" ");
    } else if (name === "li") {
      if (closing) out.closeItem();
      else out.openItem();
    } else if (name === "blockquote") {
      out.flush();
      out.quotes = Math.max(0, out.quotes + (closing ? -1 : 1));
    } else if (name === "pre") {
      out.flush();
      preformatted = Math.max(0, preformatted + (closing ? -1 : 1));
    } else if (name === "p" || HEADINGS.test(name)) {
      out.flush();
      // Nasze akapity mają `margin:0`, a cudze zwykle odstęp
      if (!closing && !/margin\s*:\s*0(?:px)?\s*[;"']/i.test(attributes)) out.separate();
    } else if (name === "ul" || name === "ol") {
      out.flush();
      if (closing) out.lists.pop();
      else out.lists.push({ ordered: name === "ol", next: Number(attribute(attributes, "start") ?? 1) || 1 });
    } else if (BLOCKS.has(name)) {
      out.flush();
    }
  }
  return out.toString();
}

/** Zwykły tekst tego, co jest w edytorze: akapity są tam bez odstępów, tak jak w wysłanej wiadomości. */
export const editorText = (editorHtml: string): string => htmlToText(emailHtml(editorHtml));

/** Czy HTML zawiera wyłącznie zwykły tekst, akapity `<p>` i przełamania `<br>` bez atrybutów. */
export function isPlainHtml(html: string): boolean {
  if (html === "") return true;
  for (const [, closing, tag, attributes = "", text] of html.matchAll(TOKEN)) {
    if (text !== undefined) {
      if (text.includes("<")) return false;
      continue;
    }
    if (!tag) return false;
    const name = tag.toLowerCase();
    if (name === "p") {
      if (attributes.trim() !== "") return false;
    } else if (name === "br") {
      if (closing || !/^\s*\/?\s*$/.test(attributes)) return false;
    } else {
      return false;
    }
  }
  return true;
}
