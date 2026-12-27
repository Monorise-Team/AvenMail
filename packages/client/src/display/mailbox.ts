/** Teksty i zasady ustawień skrzynki wspólne dla przeglądarki, komputera i telefonu. */

import { MAX_SIGNATURE_LENGTH } from "@aven/contracts";
import { missingFields, missingFieldsProblem } from "./templates.js";

export const MAILBOX_SENDER_NAME_HINT = "Odbiorcy widzą ją obok adresu.";
export const MAILBOX_SENDER_NAME_PLACEHOLDER = "Np. Anna Nowak, Acme";

export const MAILBOX_SIGNATURE_HINT =
  "Pojawi się pod treścią nowych wiadomości, odpowiedzi i przekazanych dalej. W każdej możesz go zmienić.";
export const MAILBOX_SIGNATURE_PLACEHOLDER = "Np. imię i nazwisko, stanowisko, telefon";

export const MAILBOX_SAVED_TOAST = "Zapisano ustawienia skrzynki";
export const MAILBOX_DISCONNECTED_TOAST = "Odłączono skrzynkę";

export const DISCONNECT_MAILBOX_TITLE = "Odłączyć skrzynkę?";
export const DISCONNECT_MAILBOX_DESCRIPTION_BEFORE = "AvenMail usunie hasło i ustawienia skrzynki ";
export const DISCONNECT_MAILBOX_DESCRIPTION_AFTER =
  ". Wiadomości zostaną u dostawcy poczty, a skrzynkę możesz dodać ponownie.";

export const disconnectMailboxDescription = (email: string): string =>
  `${DISCONNECT_MAILBOX_DESCRIPTION_BEFORE}${email}${DISCONNECT_MAILBOX_DESCRIPTION_AFTER}`;

/** Powód, dla którego podpisu nie da się zapisać, albo `null`. */
export function signatureProblem(html: string): string | null {
  if (html.length > MAX_SIGNATURE_LENGTH) return "Podpis jest za długi. Skróć go.";
  const missing = missingFields({ text: "", html });
  return missing.length ? missingFieldsProblem(missing, "zapisaniem") : null;
}
