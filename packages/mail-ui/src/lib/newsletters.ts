import type { AvenClient } from "@aven/client";
import { periodStart, withoutMessages, type AutomaticStep } from "@aven/client/display";
import type { MessageRef, NewsletterList } from "@aven/contracts";
import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { assertNotRefused } from "./all-mailboxes.js";

const NEWSLETTERS = "newsletters";

/** Nadawcy newsletterów z ostatniego roku. Kto przestał pisać dawniej, od tego nie trzeba się wypisywać. */
export const newslettersQuery = (client: AvenClient, queryClient: QueryClient, accountId: string, folder: string) =>
  queryOptions({
    queryKey: [NEWSLETTERS, accountId, folder],
    queryFn: () => {
      assertNotRefused(queryClient, accountId);
      return client.mail.newsletters(accountId, { folder, since: periodStart("year") });
    },
    staleTime: 5 * 60_000,
    // Błąd widać od razu, bo druga próba to znowu przeszukanie całego folderu
    retry: false,
    // Spis to nagłówki tysięcy wiadomości, więc nie pobieramy go przy każdym powrocie do okna
    refetchOnWindowFocus: false,
  });

export async function refreshNewsletters(queryClient: QueryClient): Promise<void> {
  // Najpierw foldery: po nich widać, czy skrzynka z odrzuconym hasłem już działa
  await queryClient.invalidateQueries({ queryKey: ["folders"] });
  await queryClient.invalidateQueries({ queryKey: [NEWSLETTERS] });
}

/** Zabiera ze spisu wiadomości przenoszone do innego folderu, zanim odpowie serwer poczty. */
export const takeNewsletters = (
  queryClient: QueryClient,
  accountId: string,
  folder: string,
  uids: readonly number[],
): void =>
  void queryClient.setQueryData<NewsletterList>(
    [NEWSLETTERS, accountId, folder],
    (list) => list && withoutMessages(list, uids),
  );

/** Wysyła prośbę albo wiadomość na adres listy; do nadawcy nie trafia nic poza tym, co opisuje pytanie kroku. */
export async function performUnsubscribe(
  client: AvenClient,
  accountId: string,
  { folder, uid }: MessageRef,
  step: AutomaticStep,
): Promise<void> {
  if (step.type === "request") await client.mail.unsubscribe(accountId, folder, uid);
  else await client.mail.send(accountId, step.input);
}
