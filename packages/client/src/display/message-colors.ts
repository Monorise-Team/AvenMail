/**
 * Kolory wiadomości HTML dopasowane do karty aplikacji. Nadawca projektuje na białą kartkę, a my pokazujemy treść
 * wprost na szkle w trybie jasnym albo ciemnym:
 *
 * - białe tła znikają, a jasnoszare zostają lekkim przyciemnieniem albo rozjaśnieniem,
 * - w trybie ciemnym ciemny tekst się rozjaśnia, a jasne kolorowe tła ciemnieją z tym samym odcieniem,
 * - kolorowe i ciemne tła (nagłówek marki, przycisk) zostają razem z tym, co jest w środku.
 *
 * Wspólne dla przeglądarki, komputera i telefonu. Bez DOM, bo telefon czyści wiadomość tekstowo i nie uruchamia
 * w niej skryptów, więc nie da się tam policzyć gotowych stylów.
 */
export type MessageMode = "light" | "dark";

/**
 * Na czym leży element: `page` na karcie aplikacji, `tinted` na przyciemnionym kolorze nadawcy, a `island`
 * na jego niezmienionym tle, gdzie kolorów już nie ruszamy.
 */
export type ColorScope = "page" | "tinted" | "island";

interface Color {
  r: number;
  g: number;
  b: number;
  a: number;
}

interface Oklch {
  l: number;
  c: number;
  h: number;
}

const NAMED: ReadonlyMap<string, string> = new Map(
  (
    "aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 " +
    "black 000000 blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 " +
    "chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff " +
    "darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 " +
    "darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 " +
    "darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkslategrey 2f4f4f " +
    "darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969 dimgrey 696969 " +
    "dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc " +
    "ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 green 008000 greenyellow adff2f grey 808080 " +
    "honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa " +
    "lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff " +
    "lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 " +
    "lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightslategrey 778899 " +
    "lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 " +
    "mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 " +
    "mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 " +
    "mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 " +
    "olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 " +
    "paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd " +
    "powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f royalblue 4169e1 " +
    "saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 " +
    "skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 " +
    // Kolory systemowe z Worda i Outlooka
    "tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff " +
    "whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32 window ffffff windowtext 000000"
  )
    .split(" ")
    .reduce<[string, string][]>((pairs, word, index, words) => {
      if (index % 2 === 0) pairs.push([word, words[index + 1]!]);
      return pairs;
    }, []),
);

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

function hexColor(hex: string): Color | null {
  const digits = hex.length <= 4 ? [...hex].map((digit) => digit + digit).join("") : hex;
  if (!/^([0-9a-f]{6}|[0-9a-f]{8})$/i.test(digits)) return null;
  const channel = (index: number) => parseInt(digits.slice(index * 2, index * 2 + 2), 16);
  return { r: channel(0), g: channel(1), b: channel(2), a: digits.length === 8 ? channel(3) / 255 : 1 };
}

function hslColor(h: number, s: number, l: number, a: number): Color {
  const channel = (offset: number) => {
    const k = (((offset + h / 30) % 12) + 12) % 12;
    return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return { r: channel(0), g: channel(8), b: channel(4), a };
}

/** Kolor CSS: szesnastkowo, `rgb()`, `hsl()` albo z nazwy; `null` dla `inherit`, zmiennych i reszty. */
export function parseColor(token: string): Color | null {
  const value = token.trim().toLowerCase();
  if (value.startsWith("#")) return hexColor(value.slice(1));
  const named = NAMED.get(value);
  if (named) return hexColor(named);
  const call = /^(rgb|hsl)a?\(([^)]*)\)$/.exec(value);
  if (!call) return null;
  const parts = call[2]!.split(/[\s,/]+/).filter(Boolean);
  const numbers = parts.map((part) => parseFloat(part));
  if (parts.length < 3 || numbers.slice(0, 4).some((number) => !Number.isFinite(number))) return null;
  const alpha = parts[3] === undefined ? 1 : clamp(parts[3].endsWith("%") ? numbers[3]! / 100 : numbers[3]!, 0, 1);
  if (call[1] === "hsl") {
    return hslColor(numbers[0]!, clamp(numbers[1]! / 100, 0, 1), clamp(numbers[2]! / 100, 0, 1), alpha);
  }
  const channel = (index: number) =>
    clamp(parts[index]!.endsWith("%") ? numbers[index]! * 2.55 : numbers[index]!, 0, 255);
  return { r: channel(0), g: channel(1), b: channel(2), a: alpha };
}

function formatColor({ r, g, b, a }: Color): string {
  const [red, green, blue] = [r, g, b].map((channel) => Math.round(clamp(channel, 0, 255)));
  if (a >= 0.995) return `#${[red, green, blue].map((channel) => channel!.toString(16).padStart(2, "0")).join("")}`;
  return `rgba(${red}, ${green}, ${blue}, ${Math.round(a * 1000) / 1000})`;
}

const toLinear = (channel: number): number => {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};
const fromLinear = (value: number): number =>
  255 * (value <= 0.0031308 ? value * 12.92 : 1.055 * Math.max(value, 0) ** (1 / 2.4) - 0.055);

/** OKLCH: jasność odpowiada temu, co widzi oko, więc żółty i niebieski rozjaśniają się tak samo. */
function toOklch({ r, g, b }: Color): Oklch {
  const [red, green, blue] = [toLinear(r), toLinear(g), toLinear(b)];
  const l = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
  const m = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
  const s = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, c: Math.hypot(a, bb), h: Math.atan2(bb, a) };
}

function linearChannels({ l, c, h }: Oklch): [number, number, number] {
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const long = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const medium = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const short = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short,
    -1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short,
    -0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short,
  ];
}

/** Kolor o podanej jasności i odcieniu; nasycenie maleje, dopóki ekran nie potrafi go pokazać. */
function fromOklch(color: Oklch, alpha: number): Color {
  let { c } = color;
  let channels = linearChannels({ ...color, c });
  while (c > 0.002 && channels.some((channel) => channel < -0.0005 || channel > 1.0005)) {
    c *= 0.92;
    channels = linearChannels({ ...color, c });
  }
  const [r, g, b] = channels.map(fromLinear);
  return { r: r!, g: g!, b: b!, a: alpha };
}

/** Szarości i kolory, których odcienia prawie nie widać. */
const NEUTRAL = 0.04;
const WHITE = 0.985;
/** Do tej jasności kolor udźwignie jasny napis, więc zostaje bez zmian. */
const MID = 0.6;

const black = (alpha: number): string => formatColor({ r: 0, g: 0, b: 0, a: alpha });
const white = (alpha: number): string => formatColor({ r: 255, g: 255, b: 255, a: alpha });

interface AdaptedBackground {
  value?: string;
  scope: ColorScope;
}

function adaptBackground(color: Color, scope: ColorScope, mode: MessageMode, backdrop: boolean): AdaptedBackground {
  if (color.a < 0.02 || scope === "island") return { scope };
  const { l, c, h } = toOklch(color);
  const neutral = c < NEUTRAL;
  if (color.a < 0.5) {
    // Lekkie przyciemnienie w trybie ciemnym byłoby niewidoczne
    return mode === "dark" && neutral && l < MID ? { value: white(color.a), scope } : { scope };
  }
  // Szare tło dookoła białej kartki nadawcy; kartki już nie ma, więc i ono jest niepotrzebne
  if (backdrop && neutral && l > MID && (mode === "dark" || l >= 0.93)) return { value: "transparent", scope: "page" };
  const overlay = Math.min(0.2, 0.03 + (WHITE - l) * 0.6);
  if (mode === "light") {
    if (neutral && l >= WHITE) return { value: "transparent", scope: "page" };
    if (neutral && l >= 0.93) return { value: black(overlay), scope };
    return { scope: "island" };
  }
  if (neutral && l >= WHITE) return { value: scope === "tinted" ? black(0.35) : "transparent", scope: "page" };
  if (neutral && l > MID) return { value: white(overlay), scope };
  if (l > MID) return { value: formatColor(fromOklch({ l: 1.05 - 0.75 * l, c, h }, color.a)), scope: "tinted" };
  return { scope: "island" };
}

function adaptText(color: Color): string | null {
  const { l, c, h } = toOklch(color);
  return color.a < 0.02 || l >= 0.75 ? null : formatColor(fromOklch({ l: 0.95 - 0.27 * l, c, h }, color.a));
}

function adaptBorder(color: Color): string | null {
  if (color.a < 0.02) return null;
  const { l, c, h } = toOklch(color);
  if (c >= NEUTRAL) return l < MID ? formatColor(fromOklch({ l: 0.9 - 0.4 * l, c, h }, color.a)) : null;
  return white(Math.min(0.55, 0.1 + (1 - l) * 0.9) * color.a);
}

// ── Arkusze i atrybuty `style` ──────────────────────────────────────────────

/** Adresy obrazów, kolory i słowa w wartości; adresy łapiemy pierwsze, żeby nie zmieniać ich środka. */
const VALUE_TOKENS =
  /url\((?:"[^"]*"|'[^']*'|[^)"'])*\)|#[0-9a-f]{3,8}\b|(?:rgb|hsl)a?\([^)]*\)|(?<![\w-])[a-z]+(?![\w-])/gi;

const mapColors = (value: string, change: (color: Color) => string | null | undefined): string =>
  value.replace(VALUE_TOKENS, (token) => {
    if (/^url\(/i.test(token)) return token;
    const color = parseColor(token);
    return (color && change(color)) ?? token;
  });

interface Declaration {
  name: string;
  value: string;
}

/** Dzieli deklaracje po średnikach poza cudzysłowami i nawiasami (`url(data:image/png;base64,…)`). */
function splitDeclarations(css: string): Declaration[] {
  const declarations: Declaration[] = [];
  let quote = "";
  let depth = 0;
  let from = 0;
  const push = (to: number) => {
    const part = css.slice(from, to);
    const colon = part.indexOf(":");
    if (colon > 0) declarations.push({ name: part.slice(0, colon).trim(), value: part.slice(colon + 1).trim() });
  };
  for (let index = 0; index < css.length; index += 1) {
    const char = css[index]!;
    if (char === "\\") index += 1;
    else if (quote) quote = char === quote ? "" : quote;
    else if (char === '"' || char === "'") quote = char;
    else if (char === "(") depth += 1;
    else if (char === ")") depth = Math.max(0, depth - 1);
    else if (char === ";" && depth === 0) {
      push(index);
      from = index + 1;
    }
  }
  push(css.length);
  return declarations;
}

const BACKGROUND = /^background(-color|-image)?$/i;
const TEXT = /^(color|-webkit-text-fill-color|text-decoration(-color)?|caret-color)$/i;
const BORDER = /^(border|outline|column-rule)(-(top|right|bottom|left|block|inline)(-(start|end))?)?(-color)?$/i;

export interface ColorOptions {
  mode: MessageMode;
  /** Obrazy z internetu są włączone, więc widać też tła z adresem `https:`. */
  remoteImages: boolean;
}

function hasVisibleImage(value: string, remoteImages: boolean): boolean {
  const url = /url\(\s*["']?\s*([a-z]+):/i.exec(value)?.[1]?.toLowerCase();
  return url === "data" || (remoteImages && (url === "https" || url === "http"));
}

/** Biały przycisk z kolorowym napisem: przezroczysty mógłby zniknąć na tle w kolorze napisu. */
function isWhiteButton(declarations: readonly Declaration[]): boolean {
  let white = false;
  let colorful = false;
  let shaped = false;
  for (const { name, value } of declarations) {
    if (/^background(-color)?$/i.test(name)) {
      const color = parseColor(value.replace(/!important/i, ""));
      white = color !== null && color.a > 0.5 && toOklch(color).l >= WHITE;
    } else if (/^color$/i.test(name)) {
      const color = parseColor(value.replace(/!important/i, ""));
      const look = color && toOklch(color);
      colorful = look !== null && look.c >= NEUTRAL && look.l < 0.75;
    } else if (/^border-radius$/i.test(name) || (/^display$/i.test(name) && /inline-block/i.test(value))) {
      shaped = true;
    }
  }
  return white && colorful && shaped;
}

export interface ElementOptions extends ColorOptions {
  /** Na czym leży ten element. */
  scope: ColorScope;
  /** Element jest tłem całej wiadomości, a nie jej częścią (`isBackdrop`). */
  backdrop?: boolean;
}

/** Deklaracje z kolorami dopasowanymi do karty i to, na czym leżą dzieci tego elementu. */
export function adaptDeclarations(
  css: string,
  { mode, remoteImages, scope, backdrop = false }: ElementOptions,
): { css: string; scope: ColorScope } {
  if (!css.includes(":")) return { css, scope };
  const declarations = splitDeclarations(css.replace(/\/\*[\s\S]*?\*\//g, ""))
    // Wiadomość nie wybiera trybu ramki, bo przy innym niż w aplikacji przeglądarka zamalowuje ją na biało
    .filter(({ name }) => !/^(supported-)?color-schemes?$/i.test(name));
  let next: ColorScope = scope !== "island" && isWhiteButton(declarations) ? "island" : scope;

  if (next !== "island") {
    for (const declaration of declarations) {
      if (!BACKGROUND.test(declaration.name)) continue;
      if (hasVisibleImage(declaration.value, remoteImages)) {
        next = "island";
        continue;
      }
      declaration.value = mapColors(declaration.value, (color) => {
        const adapted = adaptBackground(color, scope, mode, backdrop);
        next = adapted.scope;
        return adapted.value;
      });
    }
  }
  if (mode === "dark" && next !== "island") {
    for (const declaration of declarations) {
      if (TEXT.test(declaration.name)) declaration.value = mapColors(declaration.value, adaptText);
      else if (BORDER.test(declaration.name)) declaration.value = mapColors(declaration.value, adaptBorder);
    }
  }
  return { css: declarations.map(({ name, value }) => `${name}:${value}`).join(";"), scope: next };
}

/** Arkusz `<style>` z dopasowanymi kolorami; każda reguła osobno, bo nie wiemy, na czym leży jej element. */
export function adaptStyleSheet(css: string, options: ColorOptions): string {
  let out = "";
  let from = 0;
  let quote = "";
  for (let index = 0; index < css.length; index += 1) {
    const char = css[index]!;
    if (char === "\\") index += 1;
    else if (quote) quote = char === quote ? "" : quote;
    else if (char === '"' || char === "'") quote = char;
    else if (char === "{" || char === "}") {
      const part = css.slice(from, index);
      // Tekst przed `}` to deklaracje, a przed `{` selektor albo warunek `@media`
      out += (char === "}" ? adaptDeclarations(part, { ...options, scope: "page" }).css : part) + char;
      from = index + 1;
    }
  }
  return out + css.slice(from);
}

/** Wygląd jednego elementu: `style` i stare atrybuty `bgcolor`, `background` i `color` (`<font>`). */
export interface ElementLook {
  style: string | null;
  bgcolor: string | null;
  color: string | null;
  /** Element ma widoczny obraz w atrybucie `background`. */
  image: boolean;
}

/** Znacznik `<body>` i tabela na całą szerokość, w której newslettery trzymają swoją białą kartkę. */
export const isBackdrop = (tag: string, width: string | null, style: string | null): boolean =>
  /^(body|center)$/i.test(tag) ||
  (/^table$/i.test(tag) && (width?.trim() === "100%" || /(?:^|;)\s*width\s*:\s*100%/i.test(style ?? "")));

/** Stare atrybuty przyjmują też zapis bez `#`, np. `bgcolor="ffffff"`. */
const parseLegacyColor = (value: string): Color | null =>
  parseColor(/^\s*[0-9a-f]{6}\s*$/i.test(value) ? `#${value.trim()}` : value);

/** Dopasowuje element i mówi, na czym leżą jego dzieci. Stary kolor tła może wrócić jako `style`. */
export function adaptElement(
  look: ElementLook,
  options: ElementOptions,
): Omit<ElementLook, "image"> & { scope: ColorScope } {
  let { scope } = options;
  let { bgcolor, color } = look;
  let added = "";
  if (look.image) scope = "island";
  const background = bgcolor === null ? null : parseLegacyColor(bgcolor);
  if (background && scope !== "island") {
    const adapted = adaptBackground(background, scope, options.mode, options.backdrop ?? false);
    scope = adapted.scope;
    if (adapted.value) {
      bgcolor = null;
      // Atrybut nie zna przezroczystości; `transparent` to po prostu brak tła
      if (adapted.value !== "transparent") added = `background-color:${adapted.value};`;
    }
  }
  const styled = look.style === null ? null : adaptDeclarations(look.style, { ...options, scope });
  if (styled) scope = styled.scope;
  if (color !== null && options.mode === "dark" && scope !== "island") {
    const parsed = parseLegacyColor(color);
    color = (parsed && adaptText({ ...parsed, a: 1 })) ?? color;
  }
  const style = added + (styled?.css ?? "");
  return { style: style || null, bgcolor, color, scope };
}
