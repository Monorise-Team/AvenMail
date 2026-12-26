import { ApiError } from "../index.js";

export const NO_CONNECTION_MESSAGE = "Brak połączenia z AvenMail. Sprawdź internet i spróbuj ponownie.";

/** Komunikaty błędów API po polsku, dla użytkownika (kod błędu jest stały, ADR-0044). */
const MESSAGES: Record<string, string> = {
  UNAUTHENTICATED: "Sesja wygasła. Zaloguj się ponownie.",
  PERMISSION_DENIED: "Nie masz do tego dostępu.",
  PRODUCT_ACCESS_REQUIRED: "AvenMail nie jest włączony dla Twojego konta. Poproś Ownera firmy o dostęp.",
  NOT_FOUND: "Nie znaleziono. Mogło zostać usunięte na innym urządzeniu.",
  VALIDATION_FAILED: "Sprawdź wpisane dane.",
  CONFLICT: "Operacja jest w konflikcie z bieżącym stanem danych.",
  PAYLOAD_TOO_LARGE: "Załączniki są za duże. Razem mogą mieć najwyżej 25 MB.",
  RATE_LIMITED: "Za dużo prób. Spróbuj ponownie za kilka minut.",
  CLIENT_VERSION_UNSUPPORTED: "Ta wersja aplikacji jest za stara. Zaktualizuj AvenMail, aby dalej korzystać.",
  MAIL_AUTH_FAILED:
    "Serwer poczty odrzucił login albo hasło. Sprawdź hasło (u części dostawców potrzebne jest hasło aplikacji).",
  MAIL_CONNECTION_FAILED: "Nie udało się połączyć z serwerem poczty. Sprawdź adres serwera i port.",
  MAIL_HOST_NOT_ALLOWED:
    "Ten serwer albo port nie jest dozwolony. Użyj publicznego serwera poczty i portów 993 (IMAP) oraz 465 albo 587 (SMTP).",
  MAIL_TIMEOUT: "Serwer poczty nie odpowiedział na czas. Spróbuj ponownie.",
  MAIL_REJECTED: "Serwer poczty odrzucił wiadomość.",
  UNSUBSCRIBE_FAILED: "Nadawca nie przyjął prośby o wypisanie.",
  INTERNAL_ERROR: "Coś poszło nie tak po naszej stronie. Spróbuj ponownie.",
};

/** Komunikat dla osoby; klient API zgłasza brak sieci jako błąd ze statusem 0. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0) return NO_CONNECTION_MESSAGE;
    const field = error.details[0];
    if (error.code === "VALIDATION_FAILED" && field) return `${MESSAGES.VALIDATION_FAILED} ${field.message}`;
    return MESSAGES[error.code] ?? error.message;
  }
  return MESSAGES.INTERNAL_ERROR!;
}
