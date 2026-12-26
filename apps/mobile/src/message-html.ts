import {
  adaptElement,
  adaptStyleSheet,
  bodyStyle,
  FILLED_BODY,
  cleanCss,
  findHistory,
  hasRemoteCssImage,
  HIDDEN_IMAGE,
  HISTORY_CLASS,
  HISTORY_LABEL,
  isBackdrop,
  isEmbeddedImage,
  isRemoteImage,
  isSafeLink,
  isTrackingImage,
  mayHaveHistory,
  normalizeUrl,
  type ColorScope,
  type MessageMode,
  type MessageTree,
} from "@aven/client/display";
import { DomUtils, parseDocument, Parser } from "htmlparser2";

/**
 * Czyszczenie HTML wiadomości na telefonie. React Native nie ma DOM, którego potrzebuje DOMPurify z przeglądarki,
 * więc przepisujemy wiadomość od nowa i przepuszczamy tylko znane znaczniki, atrybuty i adresy. To pierwsza
 * z czterech osłon: strona ma też CSP, a widok strony działa bez JavaScriptu i sam nigdzie nie przechodzi.
 */
const TAGS = new Set(
  (
    "a abbr acronym address article aside b bdi bdo big blockquote br caption center cite code col colgroup dd del " +
    "details dfn dir div dl dt em figcaption figure font footer h1 h2 h3 h4 h5 h6 header hr i img ins kbd li main " +
    "mark nav ol p pre q s samp section small span strike strong sub summary sup table tbody td tfoot th thead " +
    "time tr tt u ul var wbr"
  ).split(" "),
);

/** Znikają razem z zawartością. Pozostałe nieznane znaczniki znikają same, a ich tekst zostaje. */
export const DROPPED = new Set(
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

export interface CleanOptions {
  remoteImages: boolean;
  /** Tryb karty, do którego dopasowujemy kolory, albo `null` dla oryginalnych kolorów na białej kartce. */
  mode: MessageMode | null;
  /** Zwija cytowaną historię pod nową treścią. */
  foldHistory?: boolean;
}

type ParsedNode = ReturnType<typeof parseDocument>["children"][number];

const PARSED_TREE: MessageTree<ParsedNode> = {
  children: (node) => DomUtils.getChildren(node),
  tag: (node) => ("attribs" in node ? node.name : null),
  attribute: (node, name) => ("attribs" in node ? (node.attribs[name] ?? null) : null),
  text: (node) => (node.type === "text" ? node.data : ""),
};

/** Chowa historię w `<details>`, które rozwija się bez skryptów; `html` jest już oczyszczony. */
function foldQuotedHistory(html: string): string {
  if (!mayHaveHistory(html)) return html;
  const page = parseDocument(html);
  const history = findHistory<ParsedNode>(page as unknown as ParsedNode, PARSED_TREE);
  if (!history) return html;
  const box = `<details class="${HISTORY_CLASS}"><summary>${HISTORY_LABEL}</summary></details>`;
  const [details] = DomUtils.getElementsByTagName("details", parseDocument(box));
  DomUtils.prepend(history[0]!, details!);
  for (const node of history) DomUtils.appendChild(details!, node);
  return DomUtils.getOuterHTML(page, { encodeEntities: "utf8" });
}

export function cleanMessageHtml(source: string, options: CleanOptions): CleanMessage {
  const { remoteImages, mode } = options;
  const colors = mode && { mode, remoteImages };
  // Na czym leżą kolejne otwarte elementy; ostatni to ten, w którym teraz jesteśmy
  const scopes: ColorScope[] = ["page"];
  let html = "";
  let sheet = "";
  let sheets = "";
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
    if (name === "style") return fitWidths(cleanCss(value));
    // Obraz zachowuje proporcje z własnych wymiarów, a zwęża go arkusz strony
    if (name === "width" && tag !== "img") return fitWidthAttribute(value);
    if (ATTRIBUTES.has(name) || name.startsWith("aria-")) return value;
    if (name === "href" && tag === "a") return isSafeLink(normalizeUrl(value)) ? normalizeUrl(value) : null;
    if ((name === "src" && tag === "img") || name === "background") return image(value);
    return null;
  };

  /** Bezpieczne atrybuty z kolorami dopasowanymi do karty; zapisuje też, na czym leżą dzieci elementu. */
  const attributesOf = (tag: string, source: Record<string, string>): Map<string, string> => {
    const kept = new Map<string, string>();
    for (const [name, raw] of Object.entries(source)) {
      const value = attribute(tag, name, raw);
      if (value !== null) kept.set(name, value);
    }
    const look = (name: string) => kept.get(name) ?? null;
    hasRemoteImages ||= hasRemoteCssImage(look("style") ?? "");
    if (!colors) return kept;
    const adapted = adaptElement(
      { style: look("style"), bgcolor: look("bgcolor"), color: look("color"), image: kept.has("background") },
      {
        ...colors,
        scope: scopes.at(-1)!,
        backdrop: isBackdrop(tag, source["width"] ?? null, source["style"] ?? null),
      },
    );
    scopes[scopes.length - 1] = adapted.scope;
    for (const name of ["style", "bgcolor", "color"] as const) {
      const value = adapted[name];
      if (value === null) kept.delete(name);
      else kept.set(name, value);
    }
    if (tag === "body" && adapted.scope !== "page") kept.set("class", `${look("class") ?? ""} ${FILLED_BODY}`.trim());
    return kept;
  };

  const parser = new Parser(
    {
      onopentag(tag, attributes) {
        if (dropped > 0 || DROPPED.has(tag)) {
          dropped += 1;
          return;
        }
        scopes.push(scopes.at(-1)!);
        if (tag === "style") {
          inStyle = true;
          return;
        }
        // Znacznik <body> ma często czcionkę, kolor i tło całej wiadomości
        const { text = null, style = null, bgcolor = null, ...rest } = tag === "body" ? attributes : {};
        const look = bodyStyle({ style, text, bgcolor, sheet: sheets });
        const own = tag === "body" ? { ...rest, ...(look && { style: look }) } : attributes;
        if (tag !== "body" && !TAGS.has(tag)) return;
        const { src = "", width = null, height = null, style: css = null } = attributes;
        if (tag === "img" && isTrackingImage({ src: normalizeUrl(src), width, height, style: css })) return;
        const safe = attributesOf(tag, own);
        if (tag === "img" && !safe.has("src")) {
          const description = safe.get("alt")?.trim();
          if (description) html += `<span class="${HIDDEN_IMAGE}">${escapeText(description)}</span>`;
          return;
        }
        html += tag === "body" ? "<div" : `<${tag}`;
        for (const [name, value] of safe) html += ` ${name}="${escapeAttribute(value)}"`;
        html += ">";
      },
      ontext(text) {
        if (dropped > 0) return;
        if (inStyle) sheet += text;
        else html += escapeText(text);
      },
      onclosetag(tag) {
        if (dropped > 0) {
          dropped -= 1;
          return;
        }
        scopes.pop();
        if (tag === "style") {
          // Przeglądarka czyta arkusz dosłownie, więc `cleanCss` usuwa z niego początek znacznika zamykającego
          const css = fitWidths(cleanCss(sheet));
          sheets += css;
          hasRemoteImages ||= hasRemoteCssImage(css);
          html += `<style>${colors ? adaptStyleSheet(css, colors) : css}</style>`;
          sheet = "";
          inStyle = false;
        } else if (tag === "body") html += "</div>";
        else if (TAGS.has(tag) && !VOID.has(tag)) html += `</${tag}>`;
      },
    },
    { decodeEntities: true },
  );
  parser.end(source);
  return { html: options.foldHistory ? foldQuotedHistory(html) : html, hasRemoteImages };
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
