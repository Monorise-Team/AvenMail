import {
  adaptElement,
  adaptStyleSheet,
  bodyStyle,
  FILLED_BODY,
  cleanCss,
  hasRemoteCssImage,
  HIDDEN_IMAGE,
  isBackdrop,
  isEmbeddedImage,
  isRemoteImage,
  isSafeLink,
  isTrackingImage,
  messagePage,
  normalizeUrl,
  type ColorOptions,
  type ColorScope,
  type PageColors,
} from "@aven/client/display";
import DOMPurify from "dompurify";

export interface MessageDocumentOptions {
  remoteImages: boolean;
  /** Kolory karty albo `null` dla oryginalnych kolorów na białej kartce. */
  colors: PageColors | null;
  fontSize?: number;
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

/**
 * HTML wiadomości do ramki bez skryptów: DOMPurify usuwa skrypty i obsługę zdarzeń, a polityka CSP w ramce
 * blokuje zewnętrzne zasoby. Obrazy z internetu (często piksele śledzące) ładują się dopiero po zgodzie.
 * Style nadawcy zostają, bo ramka oddziela je od aplikacji, a z `colors` pasują do jej trybu i motywu.
 */
export function messageDocument(
  html: string,
  { remoteImages, colors, fontSize }: MessageDocumentOptions,
): MessageDocument {
  const source = new DOMParser().parseFromString(html, "text/html");
  const styles = cleanCss([...source.querySelectorAll("style")].map((style) => style.textContent ?? "").join("\n"));

  // Znacznik <body> znika przy czyszczeniu, a często ma czcionkę, kolor i tło całej wiadomości
  const { body } = source;
  const wrapper = source.createElement("div");
  for (const name of ["id", "class", "dir", "lang", "bgcolor", "background"]) {
    setAttribute(wrapper, name, body.getAttribute(name));
  }
  const { style = null, text = null } = Object.fromEntries(
    [...body.attributes].map(({ name, value }) => [name, value]),
  );
  setAttribute(wrapper, "style", bodyStyle({ style, text, sheet: styles }));
  wrapper.innerHTML = body.innerHTML;

  const clean = DOMPurify.sanitize(wrapper.outerHTML, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: FORBIDDEN_TAGS,
    FORBID_ATTR: ["srcset", "sizes", "target", "ping"],
    RETURN_DOM_FRAGMENT: true,
  });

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

  const holder = document.createElement("div");
  holder.append(clean);
  const css = styles.trim() ? `<style>${options ? adaptStyleSheet(styles, options) : styles}</style>` : "";
  return {
    page: messagePage(css + holder.innerHTML, { remoteImages, target: "frame", colors, fontSize }),
    hasRemoteImages,
  };
}
