import { MAX_HTML_LENGTH, type Message } from "@aven/contracts";
import {
  adaptElement,
  adaptStyleSheet,
  bodyStyle,
  FILLED_BODY,
  cleanCss,
  escapeHtml,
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
  messagePage,
  normalizeUrl,
  QUOTE_CLASS,
  type ColorOptions,
  type ColorScope,
  type MessageTree,
  type PageColors,
} from "@aven/client/display";
import DOMPurify from "dompurify";

export interface MessageDocumentOptions {
  remoteImages: boolean;
  /** Kolory karty albo `null` dla oryginalnych kolorów na białej kartce. */
  colors: PageColors | null;
  fontSize?: number;
  /** Zwija cytowaną historię pod nową treścią. */
  foldHistory?: boolean;
}

export interface MessageDocument {
  /** Cała strona do ramki bez skryptów. */
  page: string;
  /** Wiadomość ma obrazy z internetu (do przycisku „Pokaż obrazy”). */
  hasRemoteImages: boolean;
}

const FORBIDDEN_TAGS = ["style", "form", "input", "button", "select", "option", "textarea", "video", "audio", "dialog"];

/** Zmienia atrybut tylko wtedy, gdy trzeba, żeby reszta została dokładnie taka, jak u nadawcy. */
function setAttribute(element: Element, name: string, value: string | null): void {
  if (element.getAttribute(name) === value) return;
  if (value === null) element.removeAttribute(name);
  else element.setAttribute(name, value);
}

/** Opis zamiast obrazu, którego nie pokazujemy; przeglądarka narysowałaby w tym miejscu ikonę błędu. */
function hideImage(image: Element): void {
  const text = image.getAttribute("alt")?.trim();
  if (!text) return image.remove();
  const label = image.ownerDocument.createElement("span");
  label.className = HIDDEN_IMAGE;
  label.textContent = text;
  image.replaceWith(label);
}

/** Obraz, link i style jednego elementu; zwraca `false`, gdy element ma zniknąć. */
function cleanElement(element: Element): boolean {
  if (element.tagName === "IMG") {
    const src = normalizeUrl(element.getAttribute("src") ?? "");
    const [width, height, style] = ["width", "height", "style"].map((name) => element.getAttribute(name));
    if (isTrackingImage({ src, width: width!, height: height!, style: style! })) return false;
    setAttribute(element, "src", isEmbeddedImage(src) || isRemoteImage(src) ? src : null);
  } else if (element.hasAttribute("href")) {
    const href = normalizeUrl(element.getAttribute("href")!);
    setAttribute(element, "href", isSafeLink(href) ? href : null);
    // Miejsce w tej samej wiadomości, a wszystko inne w nowej karcie bez dostępu do tej
    if (href.startsWith("#")) element.setAttribute("target", "_self");
    else element.setAttribute("rel", "noopener noreferrer");
  }
  const style = element.getAttribute("style");
  if (style !== null) setAttribute(element, "style", cleanCss(style));
  return true;
}

const showsRemoteImage = (element: Element): boolean =>
  isRemoteImage(element.getAttribute("src") ?? "") ||
  isRemoteImage(element.getAttribute("background") ?? "") ||
  hasRemoteCssImage(element.getAttribute("style") ?? "");

function adaptColors(element: Element, tag: string, options: ColorOptions & { scope: ColorScope }): ColorScope {
  const background = element.getAttribute("background") ?? "";
  const adapted = adaptElement(
    {
      style: element.getAttribute("style"),
      bgcolor: element.getAttribute("bgcolor"),
      color: element.getAttribute("color"),
      image: isEmbeddedImage(background) || (options.remoteImages && isRemoteImage(background)),
    },
    { ...options, backdrop: isBackdrop(tag, element.getAttribute("width"), element.getAttribute("style")) },
  );
  setAttribute(element, "style", adapted.style);
  setAttribute(element, "bgcolor", adapted.bgcolor);
  setAttribute(element, "color", adapted.color);
  return adapted.scope;
}

/** Treść bez skryptów, formularzy i obsługi zdarzeń, w jednym elemencie w miejscu `<body>`, i osobno arkusz stylów. */
function cleanMessage(html: string): { clean: DocumentFragment; styles: string } {
  const source = new DOMParser().parseFromString(html, "text/html");
  const styles = cleanCss([...source.querySelectorAll("style")].map((style) => style.textContent ?? "").join("\n"));

  // Znacznik <body> znika przy czyszczeniu, a często ma czcionkę, kolor i tło całej wiadomości
  const { body } = source;
  const wrapper = source.createElement("div");
  for (const name of ["id", "class", "dir", "lang", "background"]) {
    setAttribute(wrapper, name, body.getAttribute(name));
  }
  const {
    style = null,
    text = null,
    bgcolor = null,
  } = Object.fromEntries([...body.attributes].map(({ name, value }) => [name, value]));
  setAttribute(wrapper, "style", bodyStyle({ style, text, bgcolor, sheet: styles }));
  wrapper.innerHTML = body.innerHTML;

  const clean = DOMPurify.sanitize(wrapper.outerHTML, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: FORBIDDEN_TAGS,
    FORBID_ATTR: ["srcset", "sizes", "target", "ping"],
    RETURN_DOM_FRAGMENT: true,
  });
  return { clean, styles };
}

const DOM_TREE: MessageTree<ChildNode> = {
  children: ({ childNodes }) => childNodes,
  tag: (node) => (node.nodeType === Node.ELEMENT_NODE ? node.nodeName.toLowerCase() : null),
  attribute: (node, name) => (node as Element).getAttribute(name),
  text: (node) => (node.nodeType === Node.TEXT_NODE ? (node.nodeValue ?? "") : ""),
};

/** Chowa cytowaną historię w `<details>`, które rozwija się bez skryptów. */
function foldHistory(message: Element): void {
  const history = findHistory<ChildNode>(message, DOM_TREE);
  if (!history) return;
  const document = message.ownerDocument;
  const details = document.createElement("details");
  details.className = HISTORY_CLASS;
  const summary = document.createElement("summary");
  summary.textContent = HISTORY_LABEL;
  history[0]!.before(details);
  details.append(summary, ...history);
}

/** Osobny dokument, bo w stronie aplikacji przeglądarka od razu pobrałaby obrazy z internetu. */
function serialize(nodes: DocumentFragment): string {
  const holder = document.implementation.createHTMLDocument("").createElement("div");
  holder.append(nodes);
  return holder.innerHTML;
}

const SIGNATURE_TAGS = "p br strong em u s a h1 h2 h3 ul ol li blockquote pre code hr".split(" ");

const cleanContent = (html: string, tags: string[], attributes: string[]): string =>
  DOMPurify.sanitize(html, { ALLOWED_TAGS: tags, ALLOWED_ATTR: attributes, ALLOW_DATA_ATTR: false });

/** Podpis z serwera: tylko to, co umie edytor podpisu, bez obrazów, stylów i skryptów. */
export const cleanSignature = (html: string): string => cleanContent(html, SIGNATURE_TAGS, ["href", "start"]);

/** Szablon albo podpis firmowy, który mogła napisać inna osoba: to samo co w podpisie i pola do wypełnienia. */
export const cleanTemplate = (html: string): string =>
  cleanContent(html, [...SIGNATURE_TAGS, "span"], ["href", "start", "data-field"]);

/**
 * HTML wiadomości do ramki bez skryptów: DOMPurify usuwa skrypty i obsługę zdarzeń, a polityka CSP w ramce
 * blokuje zewnętrzne zasoby. Obrazy z internetu (często piksele śledzące) ładują się dopiero po zgodzie.
 * Style nadawcy zostają, bo ramka oddziela je od aplikacji, a z `colors` pasują do jej trybu i motywu.
 */
export function messageDocument(
  html: string,
  { remoteImages, colors, fontSize, foldHistory: folded = false }: MessageDocumentOptions,
): MessageDocument {
  const { clean, styles } = cleanMessage(html);
  const cleanBody = clean.firstElementChild;
  let hasRemoteImages = hasRemoteCssImage(styles);
  const options = colors && { mode: colors.mode, remoteImages };
  const pending: { parent: ParentNode; scope: ColorScope }[] = [{ parent: clean, scope: "page" }];
  for (let next = pending.pop(); next; next = pending.pop()) {
    for (const element of [...next.parent.children]) {
      if (!cleanElement(element)) {
        element.remove();
        continue;
      }
      hasRemoteImages ||= showsRemoteImage(element);
      const src = element.getAttribute("src");
      if (element.tagName === "IMG" && (!src || (!remoteImages && isRemoteImage(src)))) {
        hideImage(element);
        continue;
      }
      const isBody = element === cleanBody;
      const scope = options
        ? adaptColors(element, isBody ? "body" : element.tagName, { ...options, scope: next.scope })
        : next.scope;
      if (isBody && scope !== "page") element.classList.add(FILLED_BODY);
      if (element.children.length) pending.push({ parent: element, scope });
    }
  }

  if (folded && cleanBody) foldHistory(cleanBody);
  const css = styles.trim() ? `<style>${options ? adaptStyleSheet(styles, options) : styles}</style>` : "";
  return {
    page: messagePage(css + serialize(clean), { remoteImages, target: "frame", colors, fontSize }),
    hasRemoteImages,
  };
}

/** Tyle znaków może mieć cytat, żeby nad nim zmieściła się jeszcze treść z obrazami. */
const LONGEST_QUOTE = MAX_HTML_LENGTH * 0.75;
const EMBEDDED_IMAGES = 'img[src^="data:"]';

export interface QuotedMessage {
  html: string;
  /** Obrazy z treści były za duże, więc zamiast nich jest sam opis. */
  withoutImages: boolean;
}

/**
 * Cudza treść do wysłania w odpowiedzi albo przekazaniu dalej: bez skryptów i pikseli śledzących. Arkusz stylów
 * nadawcy odpada, bo zmieniałby też wygląd tekstu nad cytatem; style zapisane przy elementach zostają.
 */
export function quotedMessage({ html, text }: Pick<Message, "html" | "text">): QuotedMessage {
  if (html) {
    const { clean } = cleanMessage(html);
    for (const element of clean.querySelectorAll("*")) {
      if (!cleanElement(element)) element.remove();
      for (const name of ["id", "class"]) element.removeAttribute(name);
    }
    const withImages = serialize(clean.cloneNode(true) as DocumentFragment);
    if (withImages.length <= LONGEST_QUOTE) return { html: withImages, withoutImages: false };
    for (const image of clean.querySelectorAll(EMBEDDED_IMAGES)) hideImage(image);
    const withoutImages = serialize(clean);
    if (withoutImages.length <= LONGEST_QUOTE) return { html: withoutImages, withoutImages: true };
  }
  const plain = escapeHtml(text?.trimEnd() ?? "").replaceAll("\n", "<br>");
  return { html: `<div>${plain}</div>`, withoutImages: Boolean(html) };
}

export interface SplitContent {
  /** Treść do edytora. */
  editor: string;
  /** Cytat spod treści albo `null`. */
  quote: string | null;
}

/** Rozdziela treść wersji roboczej na część do pisania i cytat, który edytor uprościłby i zepsuł jego wygląd. */
export function splitContent(html: string): SplitContent {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  const block = body.querySelector(`.${QUOTE_CLASS}`);
  block?.remove();
  // Pusty wiersz ma w wiadomości `<br>`, a w edytorze byłby to drugi wiersz w tym samym akapicie
  const editor = body.innerHTML.replace(/<br[^>]*>\s*(?=<\/(?:p|div|li|h[1-6])>)/gi, "");
  return { editor, quote: block ? quotedMessage({ html: block.innerHTML, text: null }).html : null };
}
