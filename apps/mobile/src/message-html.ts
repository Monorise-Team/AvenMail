import { Parser } from "htmlparser2";

/**
 * Czyszczenie HTML wiadomości na telefonie. React Native nie ma DOM, którego potrzebuje DOMPurify z przeglądarki,
 * więc przepisujemy wiadomość od nowa i przepuszczamy tylko znane znaczniki, atrybuty i adresy. To pierwsza
 * z czterech osłon: strona ma też CSP, a widok strony działa bez JavaScriptu i sam nigdzie nie przechodzi.
 */
const TAGS = new Set(
  (
    "a abbr acronym address article aside b bdi bdo big blockquote br caption center cite code col colgroup dd del " +
    "details dfn dir div dl dt em figcaption figure font footer h1 h2 h3 h4 h5 h6 header hr i img ins kbd li main " +
    "mark nav ol p pre q s samp section small span strike strong style sub summary sup table tbody td tfoot th thead " +
    "time tr tt u ul var wbr"
  ).split(" "),
);

/** Znikają razem z zawartością. Pozostałe nieznane znaczniki znikają same, a ich tekst zostaje. */
const DROPPED = new Set(
  "applet audio embed iframe math noembed noframes noscript object script select svg template textarea title video".split(
    " ",
  ),
);

const VOID = new Set(["br", "col", "hr", "img", "wbr"]);

const ATTRIBUTES = new Set(
  (
    "align alt bgcolor border cellpadding cellspacing class color colspan datetime dir face height hspace id lang " +
    "nowrap role rowspan size span start style title type valign vspace width"
  ).split(" "),
);

export interface CleanMessage {
  html: string;
  /** Wiadomość ma obrazy z internetu (do przycisku „Pokaż obrazy”). */
  hasRemoteImages: boolean;
}

const escapeText = (value: string): string => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttribute = (value: string): string => escapeText(value).replace(/"/g, "&quot;");

/** Adres tak, jak czyta go przeglądarka: bez białych i sterujących znaków, którymi da się ukryć `javascript:`. */
// eslint-disable-next-line no-control-regex -- właśnie te znaki usuwamy
const normalizeUrl = (value: string): string => value.replace(/[\u0000-\u0020]/g, "");

const isLink = (url: string): boolean => /^(https?:\/\/|mailto:|tel:|#)/i.test(url);
const isRemoteImage = (url: string): boolean => /^https?:\/\//i.test(url);
const isEmbeddedImage = (url: string): boolean => /^data:image\//i.test(url);

/** Tyle mieści się obok marginesów na każdym telefonie; szersze elementy zajmują całą dostępną szerokość. */
const NARROWEST_PAGE = 320;

/**
 * Newslettery mają stałą szerokość około 600 px, zwykle w zagnieżdżonych tabelach, których sam arkusz strony nie
 * zwęzi. Warunki `@media (min-width: 600px)` zostają, bo opisują ekran, a nie element.
 */
const fitWidths = (css: string): string =>
  css.replace(
    /(?<=^|[;{\s])(?<!\(\s*)(min-)?width\s*:\s*(\d+(?:\.\d+)?)px/gi,
    (declaration: string, minimum: string | undefined, width: string) =>
      Number(width) <= NARROWEST_PAGE ? declaration : minimum ? "min-width:0" : "width:100%",
  );

const fitWidthAttribute = (value: string): string =>
  /^\s*\d+(\.\d+)?(px)?\s*$/i.test(value) && parseFloat(value) > NARROWEST_PAGE ? "100%" : value;

export function cleanMessageHtml(source: string, { remoteImages }: { remoteImages: boolean }): CleanMessage {
  let html = "";
  let hasRemoteImages = false;
  // Głębokość wewnątrz usuwanego znacznika; parser zawsze zamyka to, co otworzył
  let dropped = 0;
  let inStyle = false;

  /** Obrazy pobieramy tylko szyfrowanym połączeniem i tylko po zgodzie osoby. */
  const image = (value: string): string | null => {
    const url = normalizeUrl(value);
    if (isEmbeddedImage(url)) return url;
    if (!isRemoteImage(url)) return null;
    hasRemoteImages = true;
    return remoteImages ? url.replace(/^http:/i, "https:") : null;
  };

  const attribute = (tag: string, name: string, value: string): string | null => {
    if (name === "style") return fitWidths(value);
    // Obraz zachowuje proporcje z własnych wymiarów, a zwęża go arkusz strony
    if (name === "width" && tag !== "img") return fitWidthAttribute(value);
    if (ATTRIBUTES.has(name) || name.startsWith("aria-")) return value;
    if (name === "href" && tag === "a") return isLink(normalizeUrl(value)) ? normalizeUrl(value) : null;
    if ((name === "src" && tag === "img") || name === "background") return image(value);
    return null;
  };

  const parser = new Parser(
    {
      onopentag(tag, attributes) {
        if (dropped > 0 || DROPPED.has(tag)) {
          dropped += 1;
          return;
        }
        if (!TAGS.has(tag)) return;
        inStyle = tag === "style";
        html += `<${tag}`;
        for (const [name, raw] of Object.entries(attributes)) {
          const value = attribute(tag, name, raw);
          if (value !== null) html += ` ${name}="${escapeAttribute(value)}"`;
        }
        html += ">";
      },
      ontext(text) {
        if (dropped > 0) return;
        // Arkusz stylów przeglądarka czyta dosłownie, więc nie może w nim zostać początek znacznika zamykającego
        html += inStyle ? fitWidths(text).replace(/<\//g, "<\\/") : escapeText(text);
      },
      onclosetag(tag) {
        if (dropped > 0) {
          dropped -= 1;
          return;
        }
        if (tag === "style") inStyle = false;
        if (TAGS.has(tag) && !VOID.has(tag)) html += `</${tag}>`;
      },
    },
    { decodeEntities: true },
  );
  parser.end(source);
  return { html, hasRemoteImages };
}

export type LinkTarget =
  /** Sama strona z wiadomością albo miejsce w niej (`#rozdzial`). */
  { kind: "page" } | { kind: "write"; to: string } | { kind: "open"; url: string } | { kind: "ignore" };

/** Co zrobić z adresem, do którego chce przejść widok strony; wiadomość nigdy nie zmienia się w inną stronę. */
export function linkTarget(url: string): LinkTarget {
  if (/^about:blank(#|$)/i.test(url)) return { kind: "page" };
  if (/^mailto:/i.test(url)) {
    const address = url.slice("mailto:".length).split("?")[0] ?? "";
    try {
      return { kind: "write", to: decodeURIComponent(address) };
    } catch {
      return { kind: "write", to: address };
    }
  }
  if (/^(https?:\/\/|tel:)/i.test(url)) return { kind: "open", url };
  return { kind: "ignore" };
}
