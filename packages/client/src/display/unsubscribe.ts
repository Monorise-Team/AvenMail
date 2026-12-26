import type { Message, SendRequest } from "@aven/contracts";
import { ApiError } from "../index.js";
import { parseAddresses } from "./format.js";
import { draftFromMailto } from "./mailto.js";

/** Jeden sposób wypisania się z pytaniem do osoby. */
export type UnsubscribeStep = { question: string; confirmLabel: string } & (
  { type: "request" } | { type: "mail"; input: SendRequest } | { type: "page"; url: string }
);

export const UNSUBSCRIBED_MESSAGE = "Prośba o wypisanie wysłana. Nadawca może potrzebować na to kilku dni.";

/** Nadawca nie obsługuje tego sposobu: ponowna próba nic nie da, ale następny sposób może zadziałać. */
export const isUnsubscribeRefused = (error: unknown): boolean =>
  error instanceof ApiError && error.code === "UNSUBSCRIBE_FAILED";

/** Sposoby wypisania się po kolei; gdy pierwszy zawiedzie, zostaje następny. */
export function unsubscribeSteps(message: Pick<Message, "unsubscribe">, canSend: boolean): UnsubscribeStep[] {
  return (message.unsubscribe ?? []).flatMap((option): UnsubscribeStep[] => {
    switch (option.type) {
      case "request":
        return [
          {
            type: "request",
            question: `AvenMail wyśle prośbę o wypisanie do ${option.host}.`,
            confirmLabel: "Wypisz się",
          },
        ];
      case "mail": {
        const draft = draftFromMailto(option.url);
        // Tylko pierwszy adres: list ma trafić do nadawcy, a nie do osób, które dopisał w linku
        const to = parseAddresses(draft.to).addresses[0];
        if (!to || !canSend) return [];
        const subject = draft.subject || "unsubscribe";
        return [
          {
            type: "mail",
            input: { to: [to], subject, text: draft.text || subject },
            question: `AvenMail wyśle z tej skrzynki wiadomość „${subject}” na adres ${to.address}.`,
            confirmLabel: "Wyślij",
          },
        ];
      }
      case "page":
        return [
          {
            type: "page",
            url: option.url,
            question: `Wypisanie dokończysz na stronie nadawcy: ${option.host}.`,
            confirmLabel: "Otwórz stronę",
          },
        ];
    }
  });
}
