import type { Message, TrustedSender } from "@aven/contracts";
import { senderVerdict } from "./details.js";

/**
 * Co zrobić z obrazami z internetu w wiadomości (ADR-0129):
 * - `show`: nadawca jest na liście zaufanych, a serwer poczty go potwierdził, więc pokazujemy je od razu,
 * - `unconfirmed`: adres jest na liście, ale serwer go nie potwierdził; ktoś mógł go wpisać, żeby się podszyć,
 * - `offer`: potwierdzony nadawca spoza listy, więc można go do niej dodać,
 * - `ask`: zwykłe pytanie o obrazy w tej jednej wiadomości.
 */
export type SenderImages = "show" | "unconfirmed" | "offer" | "ask";

export const UNCONFIRMED_SENDER_MESSAGE =
  "Ten adres jest na liście zaufanych, ale serwer poczty nie potwierdził nadawcy. Ktoś mógł się pod niego podszyć.";

export function senderImages(
  { from, authentication }: Pick<Message, "from" | "authentication">,
  trusted: readonly Pick<TrustedSender, "address">[],
): SenderImages {
  if (!from) return "ask";
  const address = from.address.toLowerCase();
  const listed = trusted.some((sender) => sender.address === address);
  const confirmed = senderVerdict(authentication ?? null, address).tone === "success";
  if (listed) return confirmed ? "show" : "unconfirmed";
  return confirmed ? "offer" : "ask";
}
