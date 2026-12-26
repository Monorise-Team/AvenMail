import { simpleParser, type ParsedMail, type SimpleParserOptions } from "mailparser";

// ── Podgląd na liście ───────────────────────────────────────────────────────

const PREVIEW_LENGTH = 200;
/** Niewidoczne znaki, którymi newslettery dopychają podgląd, żeby nie było w nim widać dalszej treści. */
const FILLERS = /\u00ad|\u034f|\u061c|\u115f|\u17b4|\u17b5|\u180e|[\u200b\u200c\u200e\u200f\u2007\u2060-\u2064\ufeff]/g;

/** Tekst podglądu: jeden wiersz, bez niewidocznych znaków i bez ucięcia w środku znaku albo emoji. */
export function previewText(text: string): string | null {
  const line = text
    .replace(FILLERS, "")
    // Łącznik emoji zostaje tylko między znakami, np. w „👨‍👩‍👧”
    .replace(/(?<=^|\s)\u200d+|\u200d+(?=\s|$)/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!line) return null;
  let preview = "";
  let count = 0;
  const start = line.slice(0, PREVIEW_LENGTH * 4);
  for (const { segment } of new Intl.Segmenter("pl", { granularity: "grapheme" }).segment(start)) {
    if (count === PREVIEW_LENGTH) break;
    preview += segment;
    count += 1;
  }
  return preview.trimEnd();
}

// ── Kodowanie znaków ────────────────────────────────────────────────────────

/**
 * Ślady złego kodowania: znak zastępczy, znaki sterujące w miejscu liter (windows-1250 podpisane jako iso-8859-2)
 * i litery, które powstają z UTF-8 odczytanego jako kodowanie jednobajtowe, np. „Å¼” zamiast „ż”.
 */
// eslint-disable-next-line no-control-regex -- właśnie te znaki świadczą o złym kodowaniu
const BROKEN = /\ufffd|[\u0080-\u009f]|[ÂÃÄÅĂĹâďï](?=[^\u0000-\u007f\s])/g;

const brokenCharacters = (text: string): number => text.match(BROKEN)?.length ?? 0;
const readable = ({ text, html }: ParsedMail): string => `${text ?? ""}\n${html || ""}`;

/** Z takim kodowaniem przychodzą zwykle polskie maile, których nadawca podał je źle albo wcale. */
const LIKELY_CHARSETS = ["utf-8", "windows-1250"];
/** Powtórne czytanie dużej wiadomości kosztuje więcej, niż daje. */
const MAX_REPAIRED_BYTES = 10 * 1024 * 1024;

const TEXT_PART = /^(content-type:[ \t]*text\/(?:plain|html))((?:[^\r\n]|\r?\n[ \t])*)/gim;

/** Ta sama wiadomość z innym kodowaniem w nagłówkach części tekstowych. */
function withCharset(source: string, charset: string): Buffer {
  const headers = source.slice(0, source.search(/\r?\n\r?\n/));
  const typed = /^content-type:/im.test(headers) ? source : `Content-Type: text/plain\r\n${source}`;
  return Buffer.from(
    typed.replace(
      TEXT_PART,
      (_, type: string, parameters: string) =>
        `${type}; charset=${charset}${parameters.replace(/;\s*charset\s*=\s*(?:"[^"]*"|[^;\s]*)/i, "")}`,
    ),
    "latin1",
  );
}

/**
 * Czyta wiadomość, a gdy w treści widać ślady złego kodowania, próbuje innych i bierze najlepsze. Podane przez nadawcę
 * wygrywa, dopóki inne nie jest wyraźnie lepsze.
 */
export async function parseMessage(source: Buffer, options?: SimpleParserOptions): Promise<ParsedMail> {
  const parsed = await simpleParser(source, options);
  let fewest = brokenCharacters(readable(parsed));
  if (fewest === 0 || source.length > MAX_REPAIRED_BYTES) return parsed;
  const raw = source.toString("latin1");
  // Strona HTML często sama podaje kodowanie, którego zabrakło w nagłówku
  const declared = /<meta[^>]+charset\s*=\s*["']?([\w-]{3,20})/i.exec(raw)?.[1];
  let best = parsed;
  for (const charset of new Set([...(declared ? [declared.toLowerCase()] : []), ...LIKELY_CHARSETS])) {
    const candidate = await simpleParser(withCharset(raw, charset), options);
    const broken = brokenCharacters(readable(candidate));
    if (broken >= fewest) continue;
    fewest = broken;
    best = candidate;
  }
  const { text, html, textAsHtml } = best;
  return { ...parsed, text, html, textAsHtml };
}
