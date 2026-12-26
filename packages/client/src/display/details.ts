import type { AuthenticationCheck, MessageAuthentication } from "@aven/contracts";

export type SenderVerdictTone = "success" | "warning" | "neutral";

export interface SenderVerdict {
  tone: SenderVerdictTone;
  title: string;
  description: string;
}

/** Ile bajtów źródła wiadomości pokazujemy w oknie szczegółów; reszta jest w pobranym pliku `.eml`. */
export const SOURCE_PREVIEW_MAX_BYTES = 500 * 1024;

const UNKNOWN_VERDICT: SenderVerdict = {
  tone: "neutral",
  title: "Brak danych o nadawcy",
  description: "Serwer Twojej poczty nie podał wyniku sprawdzenia.",
};

const UNVERIFIED_VERDICT: SenderVerdict = {
  tone: "warning",
  title: "Nadawca niepotwierdzony",
  description: "Ktoś mógł podszyć się pod nadawcę. Zachowaj ostrożność przy linkach i załącznikach.",
};

function domainOf(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const at = trimmed.lastIndexOf("@");
  const domain = (at >= 0 ? trimmed.slice(at + 1) : trimmed).replace(/\.+$/, "").trim().toLowerCase();
  return domain || null;
}

/** Zamienia techniczne wyniki SPF, DKIM i DMARC na jeden prosty werdykt po polsku. */
export function senderVerdict(
  authentication: MessageAuthentication | null,
  fromAddress?: string | null,
): SenderVerdict {
  if (!authentication) return UNKNOWN_VERDICT;

  const { spf, dkim, dmarc, server, trusted } = authentication;
  const fromDomain = domainOf(fromAddress);
  // Domena z wyniku to domena nadawcy albo jej nadrzędna, np. acme.com dla faktury@biuro.acme.com
  const matchesFrom = (check: AuthenticationCheck | null): boolean => {
    const domain = domainOf(check?.domain);
    return Boolean(fromDomain && domain && (fromDomain === domain || fromDomain.endsWith(`.${domain}`)));
  };

  if (dmarc?.result === "fail") return UNVERIFIED_VERDICT;
  const checks = [spf, dkim, dmarc].filter((check) => check !== null && check.result !== "none");
  if (checks.length > 0 && checks.every((check) => check?.result === "fail" || check?.result === "softfail")) {
    return UNVERIFIED_VERDICT;
  }

  if (![dmarc, dkim, spf].some((check) => check?.result === "pass" && matchesFrom(check))) return UNKNOWN_VERDICT;
  if (!trusted) {
    return {
      tone: "neutral",
      title: "Nie wiadomo, kto wysłał",
      description: `Wynik sprawdzenia podał ${server ? `serwer ${server}` : "nieznany serwer"}, a nie serwer Twojej skrzynki, więc mógł go wpisać sam nadawca.`,
    };
  }
  return {
    tone: "success",
    title: "Nadawca potwierdzony",
    description: `Serwer Twojej poczty sprawdził, że wiadomość wysłano z domeny ${fromDomain}.`,
  };
}

export function formatAuthenticationCheck(check: AuthenticationCheck | null | undefined): string {
  if (!check) return "brak";
  return check.domain ? `${check.result} (${check.domain})` : check.result;
}

/** Dekoduje najwyżej pierwsze 500 KB surowego źródła jako UTF-8 z zamianą błędnych bajtów. */
export function decodeSourcePreview(buffer: ArrayBuffer): { text: string; truncated: boolean } {
  const truncated = buffer.byteLength > SOURCE_PREVIEW_MAX_BYTES;
  const slice = truncated ? buffer.slice(0, SOURCE_PREVIEW_MAX_BYTES) : buffer;
  const text = new TextDecoder("utf-8", { fatal: false }).decode(slice);
  return { text, truncated };
}

/** Nazwa pliku `.eml` z tematu wiadomości, bez znaków niebezpiecznych w nazwach plików. */
export function emlFileName(subject: string | null | undefined, uid: number): string {
  const cleaned = (subject ?? "")
    .normalize("NFC")
    // eslint-disable-next-line no-control-regex -- usuwamy znaki sterujące i zakazane w nazwach plików
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/, "");
  const base = [...cleaned].slice(0, 120).join("").trim();
  return `${base || `wiadomość-${uid}`}.eml`;
}
