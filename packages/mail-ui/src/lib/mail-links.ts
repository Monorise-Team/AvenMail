import { isMailto } from "@aven/client/display";
import type { Platform } from "./context.js";
import { VIEW_HASHES } from "./views.js";

/** Adres e-mail kliknięty na obcej stronie. Jest we fragmencie adresu, bo fragment nie trafia na serwer ani do logów. */
const LINK_HASH = "#napisz=";
/** Link czeka tu na koniec logowania, tylko w tej karcie. */
const WAITING_KEY = "avenmail.mail-link";
const MAX_LENGTH = 20_000;

/** Safari nie pozwala stronom otwierać adresów e-mail, a aplikacja na komputer potrzebuje do tego systemu. */
export const canOpenMailLinks = (platform: Platform): boolean =>
  platform === "web" && typeof navigator !== "undefined" && "registerProtocolHandler" in navigator;

/** Pyta w przeglądarce o zgodę na otwieranie adresów e-mail ze stron. O decyzji osoby przeglądarka nie mówi. */
export function registerMailLinks(): void {
  navigator.registerProtocolHandler("mailto", `${window.location.origin}/${LINK_HASH}%s`);
}

function linkFromHash(hash: string): string | null {
  if (!hash.startsWith(LINK_HASH) || hash.length > MAX_LENGTH) return null;
  try {
    const href = decodeURIComponent(hash.slice(LINK_HASH.length));
    return isMailto(href) ? href : null;
  } catch {
    return null;
  }
}

/** Zachowuje link na czas logowania, bo powrót z Monorise nie ma fragmentu adresu. */
export function keepMailLink(): void {
  const href = linkFromHash(window.location.hash);
  if (!href) return;
  try {
    window.sessionStorage.setItem(WAITING_KEY, href);
  } catch {
    // Bez pamięci strony osoba kliknie adres jeszcze raz
  }
}

/** Link do otwarcia w oknie pisania. Każdy wraca tylko raz, żeby odświeżenie strony nie zaczynało nowej wiadomości. */
export function takeMailLink(): string | null {
  const { hash } = window.location;
  if (hash.startsWith(LINK_HASH)) {
    window.history.replaceState(window.history.state, "", VIEW_HASHES.mail);
    return linkFromHash(hash);
  }
  try {
    const waiting = window.sessionStorage.getItem(WAITING_KEY);
    window.sessionStorage.removeItem(WAITING_KEY);
    return waiting;
  } catch {
    return null;
  }
}
