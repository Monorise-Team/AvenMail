/** Zasady czyszczenia wiadomości HTML wspólne dla przeglądarki (DOMPurify) i telefonu (własny parser). */

/** Adres tak, jak czyta go przeglądarka: bez białych i sterujących znaków, którymi da się ukryć `javascript:`. */
// eslint-disable-next-line no-control-regex -- właśnie te znaki usuwamy
export const normalizeUrl = (value: string): string => value.replace(/[\u0000-\u0020]/g, "");

export const isSafeLink = (url: string): boolean => /^(https?:\/\/|mailto:|tel:|#)/i.test(url);
export const isRemoteImage = (url: string): boolean => /^https?:\/\//i.test(url);
export const isEmbeddedImage = (url: string): boolean => /^data:image\//i.test(url);

const REMOTE_CSS_IMAGE = /url\(\s*["']?\s*https?:/i;
/** Styl z obrazem z internetu, np. tłem nagłówka. */
export const hasRemoteCssImage = (css: string): boolean => REMOTE_CSS_IMAGE.test(css);

/** Ramka ma wysokość treści, więc wymiar liczony od wysokości okna rósłby bez końca; bierzemy zwykłe okno. */
const WINDOW_HEIGHT_PX = 800;
const WINDOW_UNITS = /(?<![\w-])(\d*\.?\d+)(?:[dls]?v(?:h|b|min|max)|cq(?:h|b|min|max))\b/gi;

/**
 * Style nadawcy bez wszystkiego, co mogłoby coś wczytać albo uruchomić. CSP i tak to blokuje, więc to druga osłona.
 * Warunki trybu ciemnego odpadają, bo kolory dopasowujemy sami do trybu aplikacji, a nie systemu.
 */
export function cleanCss(css: string): string {
  return css
    .replace(/<!--|-->/g, "")
    .replace(/@import\b[^;]*;?/gi, "")
    .replace(/expression\s*\(|(?:java|vb)script\s*:|behavior\s*:|-moz-binding\s*:/gi, "")
    .replace(/\(\s*prefers-color-scheme\s*:\s*dark\s*\)/gi, "(max-width:0)")
    .replace(/\(\s*prefers-color-scheme\s*:\s*light\s*\)/gi, "(min-width:0)")
    .replace(WINDOW_UNITS, (_, value: string) => `${(Number(value) * WINDOW_HEIGHT_PX) / 100}px`)
    .replace(/<\//g, "<\\/");
}

/** Adresy, które służą tylko do sprawdzenia, czy ktoś otworzył wiadomość. */
const TRACKER_URL =
  /\/(?:wf|track|trk)\/open|\/open\.(?:php|aspx|gif)|\/o\.gif|list-manage\.com\/track|mailtrack\.io|\/e\/o\/|emltrk\.com|\/pixel(?:\.gif|\.png)?(?:[?/]|$)/i;

export interface ImageLook {
  src: string;
  width: string | null;
  height: string | null;
  style: string | null;
}

/** Niewidoczny obraz z internetu (najwyżej 3 na 3 piksele, ukryty albo ze znanego adresu śledzącego). */
export function isTrackingImage({ src, width, height, style }: ImageLook): boolean {
  if (!isRemoteImage(src)) return false;
  if (parseFloat(width ?? "") <= 3 && parseFloat(height ?? "") <= 3) return true;
  const css = (style ?? "").replace(/\s/g, "").toLowerCase();
  if (/display:none|visibility:hidden/.test(css)) return true;
  if (/(?:^|;)width:[0-3](?:px|;|$)/.test(css) && /(?:^|;)height:[0-3](?:px|;|$)/.test(css)) return true;
  return TRACKER_URL.test(src);
}

const BODY_RULE = /(?:^|[{};,]|\*\/)\s*body\s*(?:,[^{}]*)?\{([^{}]*)\}/gi;

/** Stare atrybuty koloru dopuszczają zapis bez `#`. */
const legacyColor = (property: string, value: string | null): string[] =>
  value && /^#?\w+$/.test(value) ? [`${property}:${/^[0-9a-f]{6}$/i.test(value) ? "#" : ""}${value}`] : [];

/**
 * Wygląd znacznika `<body>` jako zwykły styl, bo treść wkładamy do własnej strony, a w `<div>` atrybuty `bgcolor`
 * i `text` nic nie robią. Tło bywa też w arkuszu (`body{background:#111}`), a musimy je znać, żeby wiedzieć, na czym
 * leży reszta wiadomości.
 */
export function bodyStyle(body: {
  style: string | null;
  text: string | null;
  bgcolor: string | null;
  sheet: string;
}): string | null {
  const { style, text, bgcolor, sheet } = body;
  const backgrounds = [...sheet.matchAll(BODY_RULE)].flatMap(
    ([, rule]) => rule!.match(/(?<![\w-])background(?:-color|-image)?\s*:[^;]+/gi) ?? [],
  );
  return (
    [
      ...legacyColor("background-color", bgcolor),
      ...backgrounds,
      ...legacyColor("color", text),
      ...(style ? [style] : []),
    ].join(";") || null
  );
}

/** Klasa opisu w miejscu obrazu, którego nie pokazujemy (z internetu bez zgody albo z błędnym adresem). */
export const HIDDEN_IMAGE = "aven-image";

/** Klasa treści, która ma własne tło (np. ciemny newsletter), więc potrzebuje odstępu i zaokrąglenia. */
export const FILLED_BODY = "aven-filled";
