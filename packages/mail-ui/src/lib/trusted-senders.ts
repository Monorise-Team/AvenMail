import { errorMessage, senderImages } from "@aven/client/display";
import type { Message, TrustedSender } from "@aven/contracts";
import { useToast } from "@monorise-team/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMailClient } from "./context.js";

const TRUSTED_SENDERS = ["trusted-senders"];
const STALE_MS = 5 * 60_000;
const NOBODY: readonly TrustedSender[] = [];

const byAddress = (senders: TrustedSender[]): TrustedSender[] =>
  senders.toSorted((a, b) => a.address.localeCompare(b.address, "pl"));

/** Nadawcy, od których osoba zawsze chce widzieć obrazy; pyta o nich tylko ktoś, kto może czytać pocztę. */
export function useTrustedSenders(enabled = true) {
  const { client } = useMailClient();
  return useQuery({
    queryKey: TRUSTED_SENDERS,
    queryFn: () => client.trustedSenders.list(),
    staleTime: STALE_MS,
    select: byAddress,
    enabled,
  });
}

export function useRemoveTrustedSender() {
  const { client } = useMailClient();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => client.trustedSenders.remove(id),
    onSuccess: (_, removed) =>
      queryClient.setQueryData<TrustedSender[]>(TRUSTED_SENDERS, (senders) =>
        senders?.filter(({ id }) => id !== removed),
      ),
    onError: (error) =>
      toast({ tone: "danger", title: "Nie udało się usunąć nadawcy z listy", description: errorMessage(error) }),
  });
}

export function useClearTrustedSenders() {
  const { client } = useMailClient();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => client.trustedSenders.clear(),
    onSuccess: () => queryClient.setQueryData<TrustedSender[]>(TRUSTED_SENDERS, []),
    onError: (error) =>
      toast({ tone: "danger", title: "Nie udało się wyczyścić listy", description: errorMessage(error) }),
  });
}

function useTrustSender() {
  const { client } = useMailClient();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const remove = useRemoveTrustedSender();
  return useMutation({
    mutationFn: (address: string) => client.trustedSenders.add(address),
    onSuccess: (added) => {
      queryClient.setQueryData<TrustedSender[]>(TRUSTED_SENDERS, (senders) =>
        senders ? [...senders.filter(({ id }) => id !== added.id), added] : undefined,
      );
      // Lista, która się nie wczytała, nie może udawać, że ma tylko tę osobę
      if (!queryClient.getQueryData(TRUSTED_SENDERS)) {
        void queryClient.invalidateQueries({ queryKey: TRUSTED_SENDERS });
      }
      toast({
        tone: "success",
        title: "Obrazy od tego nadawcy będą widoczne od razu",
        description: added.address,
        duration: 8000,
        progress: true,
        action: { label: "Cofnij", onClick: () => remove.mutate(added.id) },
      });
    },
    onError: (error) =>
      toast({ tone: "danger", title: "Nie udało się zapamiętać nadawcy", description: errorMessage(error) }),
  });
}

/** Obrazy z internetu w jednej wiadomości: czy je widać i co można z nimi zrobić. */
export interface MessageImages {
  visible: boolean;
  /** Adres jest na liście zaufanych, ale serwer poczty nie potwierdził nadawcy. */
  unconfirmed: boolean;
  /** Pokazuje je tylko w tej wiadomości. */
  onShow: () => void;
  /** Pokazuje je zawsze od tego nadawcy; brak, gdy serwer poczty go nie potwierdził. */
  onTrust?: () => void;
  trusting: boolean;
}

/**
 * Jedyne miejsce, które decyduje, czy obrazy z internetu widać: osoba kliknęła „Pokaż obrazy” w tej wiadomości
 * (`shown`) albo nadawca jest zaufany i potwierdzony. Tak samo działają czytanie, rozmowa i drukowanie.
 */
export function useMessageImages(
  message: Message | undefined,
  { shown, onShow, enabled }: { shown: boolean; onShow: () => void; enabled?: boolean },
): MessageImages {
  const { data: trusted = NOBODY } = useTrustedSenders(enabled);
  const trust = useTrustSender();
  const decision = message ? senderImages(message, trusted) : "ask";
  const address = message?.from?.address;
  return {
    visible: shown || decision === "show",
    unconfirmed: decision === "unconfirmed",
    onShow,
    onTrust: decision === "offer" && address ? () => trust.mutate(address) : undefined,
    trusting: trust.isPending,
  };
}
