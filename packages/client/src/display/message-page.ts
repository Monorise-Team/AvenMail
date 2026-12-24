export interface MessagePageOptions {
  /** Osoba zgodziła się na obrazy z internetu (często są to piksele śledzące). */
  remoteImages: boolean;
  /** `frame`: ramka bez skryptów w przeglądarce i na komputerze; `phone`: widok strony na całą szerokość telefonu. */
  target: "frame" | "phone";
}

/**
 * Newslettery mają zwykle stałą szerokość około 600 px. Na telefonie układ zwęża się do ekranu, a tekst zostaje
 * czytelny. Systemowe powiększanie tekstu jest wyłączone, bo rozjeżdżałoby kolumny, a `break-word` zamiast
 * `anywhere` nie łamie liczb w wąskich tabelach (za szeroką tabelę można przesunąć palcem).
 */
const NARROW_STYLES = `
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
table,tbody,tr,td,th,div,section,center{max-width:100%!important;min-width:0!important}
`;

/**
 * Strona z treścią wiadomości. `cleanHtml` musi być już oczyszczony; polityka CSP dodatkowo blokuje skrypty,
 * formularze i zewnętrzne zasoby. Wiadomości HTML są projektowane na jasne tło, więc „kartka” jest zawsze jasna.
 * Kolor linku jest w `:where`, żeby ustępował stylom nadawcy (biały napis na kolorowym przycisku).
 */
export function messagePage(cleanHtml: string, { remoteImages, target }: MessagePageOptions): string {
  const phone = target === "phone";
  // Telefon pobiera obrazy tylko szyfrowanym połączeniem, tak jak wymagają tego iOS i Android
  const images = remoteImages ? `img-src data: https:${phone ? "" : " http:"};` : "img-src data:;";
  const csp = `default-src 'none'; ${images} style-src 'unsafe-inline'; font-src data:; form-action 'none'; base-uri 'none';`;
  const head = phone ? '<meta name="viewport" content="width=device-width,initial-scale=1">' : '<base target="_blank">';
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}">${head}<style>
:root{color-scheme:light}
body{margin:0;padding:${phone ? "16px" : "20px 24px"};font:${phone ? 16 : 14}px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;color:#0a1c26;background:#ffffff;overflow-wrap:${phone ? "break-word" : "anywhere"}}
img{max-width:100%;height:auto}:where(a[href]){color:#0e7490}blockquote{margin:0 0 0 8px;padding-left:12px;border-left:2px solid #cbd5da}
table{max-width:100%}pre{white-space:pre-wrap}${phone ? NARROW_STYLES : ""}
</style></head><body>${cleanHtml}</body></html>`;
}
