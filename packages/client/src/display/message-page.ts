import { FILLED_BODY, HIDDEN_IMAGE } from "./message-clean.js";
import type { MessageMode } from "./message-colors.js";
import { HISTORY_CLASS } from "./quotes.js";

/** Kolory karty, na której leży treść: z motywu aplikacji. */
export interface PageColors {
  mode: MessageMode;
  text: string;
  link: string;
  border: string;
}

export interface MessagePageOptions {
  /** Osoba zgodziła się na obrazy z internetu (często są to piksele śledzące). */
  remoteImages: boolean;
  /** `frame`: ramka bez skryptów w przeglądarce i na komputerze; `phone`: widok strony na całą szerokość telefonu. */
  target: "frame" | "phone";
  /** Kolory karty albo `null` dla oryginalnych kolorów nadawcy na białej kartce. */
  colors: PageColors | null;
  /** Wielkość zwykłego tekstu w pikselach. */
  fontSize?: number;
}

/** Biała kartka, na którą nadawcy projektują wiadomości HTML. */
export const PAPER = {
  mode: "light",
  background: "#ffffff",
  text: "#1f2937",
  link: "#0e7490",
  border: "#cbd5da",
} as const satisfies PageColors & { background: string };

/**
 * Newslettery mają zwykle stałą szerokość około 600 px. Na telefonie układ zwęża się do ekranu, a tekst zostaje
 * czytelny; na komputerze zmniejsza je `MessageBody`. Systemowe powiększanie tekstu jest wyłączone, bo rozjeżdżałoby
 * kolumny. Za szeroką tabelę można przesunąć palcem.
 */
const NARROW_STYLES = `
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
table,tbody,tr,td,th,div,section,center{max-width:100%!important;min-width:0!important}
`;

/** Logo z przezroczystym tłem bywa czarne, więc w trybie ciemnym dostaje cienką jasną obwódkę. */
const DARK_IMAGES = ":where(img){filter:drop-shadow(0 0 1px rgba(255,255,255,.55))}";

/** Przycisk nad zwiniętą historią. Bez JavaScriptu, bo `<details>` rozwija się sam, a kolor ma z tekstu wiadomości. */
const historyStyles = ({ link, border }: PageColors, phone: boolean) => `
.${HISTORY_CLASS}{margin:12px 0 0}
.${HISTORY_CLASS}>summary{display:inline-flex;align-items:center;gap:8px;box-sizing:border-box;padding:${phone ? "10px 16px" : "3px 12px"};border:1px solid ${border};border-radius:999px;color:inherit;font:500 ${phone ? 14 : 12}px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;cursor:pointer;list-style:none;-webkit-user-select:none;user-select:none}
.${HISTORY_CLASS}>summary::-webkit-details-marker{display:none}
.${HISTORY_CLASS}>summary::before{content:"";width:5px;height:5px;border:solid;border-width:0 1.5px 1.5px 0;transform:rotate(-45deg)}
.${HISTORY_CLASS}[open]>summary{margin-bottom:12px}
.${HISTORY_CLASS}[open]>summary::before{transform:rotate(45deg)}
.${HISTORY_CLASS}>summary:focus-visible{outline:2px solid ${link};outline-offset:2px}`;

/**
 * Strona z treścią wiadomości. `cleanHtml` musi być już oczyszczony i dopasowany do `colors.mode`; polityka CSP
 * dodatkowo blokuje skrypty, formularze i zewnętrzne zasoby. Bez `colors` to biała kartka z kolorami nadawcy.
 * Nasze kolory są w `:where`, żeby ustępowały stylom nadawcy, a `!important` pilnuje tylko rozmiaru strony.
 */
export function messagePage(cleanHtml: string, { remoteImages, target, colors, fontSize }: MessagePageOptions): string {
  const phone = target === "phone";
  const card = colors ?? PAPER;
  const { mode, text, link, border } = card;
  // Telefon pobiera obrazy tylko szyfrowanym połączeniem, tak jak wymagają tego iOS i Android
  const images = remoteImages ? `img-src data: https:${phone ? "" : " http:"};` : "img-src data:;";
  const csp = `default-src 'none'; ${images} style-src 'unsafe-inline'; font-src data:; form-action 'none'; base-uri 'none';`;
  const head = phone ? '<meta name="viewport" content="width=device-width,initial-scale=1">' : '<base target="_blank">';
  // W ramce białą kartkę wypełnia treść, bo może mieć własne tło
  const padding = phone ? "#aven-page{padding:16px}" : colors ? "" : ":where(#aven-page>div){padding:20px 24px}";
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}">${head}<style>
:root{color-scheme:${mode};background:${colors ? "transparent" : PAPER.background}}
html,body{height:auto!important;min-height:0!important;min-width:0!important;margin:0!important;padding:0!important}
body{background:none!important}
body{font:${fontSize ?? (phone ? 16 : 14)}px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;color:${text};overflow-wrap:break-word}
#aven-page{display:flow-root}${padding}
:where(img,table){max-width:100%}:where(img:not([height])){height:auto}:where(img){object-fit:contain}
${phone ? "" : "html{overflow-y:hidden}"}
:where(a[href]){color:${link}}:where(blockquote){margin:0 0 0 8px;padding-left:12px;border-left:2px solid ${border}}
.${HIDDEN_IMAGE}{display:inline-block;padding:2px 10px;border:1px dashed ${border};border-radius:6px;font-size:12px}
:where(.${FILLED_BODY}){padding:16px;border-radius:10px}
:where(hr){border:0;border-top:1px solid ${border}}:where(pre){white-space:pre-wrap}
${colors?.mode === "dark" ? DARK_IMAGES : ""}${phone ? NARROW_STYLES : ""}${cleanHtml.includes(HISTORY_CLASS) ? historyStyles(card, phone) : ""}
</style></head><body><div id="aven-page">${cleanHtml}</div></body></html>`;
}
