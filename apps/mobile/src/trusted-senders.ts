import type { Message, TrustedSender } from "@aven/client";
import { senderImages } from "@aven/client/display";
import { useToast } from "@monorise-team/mobile/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { client, describeError } from "./api";

/*
 * Nadawcy, od których osoba zawsze chce widzieć obrazy (ADR-0129). Lista jest na serwerze i w pamięci aplikacji,
 * nigdy w pamięci telefonu (ADR-0124); klucz i czas są takie jak w przeglądarce.
 */
const TRUSTED_SENDERS = ["trusted-senders"];
const STALE_MS = 5 * 60_000;
const TOAST_ID = "trusted-senders";
const UNDO_MS = 8000;
const NOBODY: readonly TrustedSender[] = [];

const byAddress = (senders: TrustedSender[]): TrustedSender[] =>
  [...senders].sort((a, b) => a.address.localeCompare(b.address, "pl"));

export function useTrustedSenders(enabled = true) {
  return useQuery({
    queryKey: TRUSTED_SENDERS,
    queryFn: () => client.trustedSenders.list(),
    staleTime: STALE_MS,
    select: byAddress,
    enabled,
  });
}

export function useRemoveTrustedSender() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => client.trustedSenders.remove(id),
    onSuccess: (_, removed) =>
      queryClient.setQueryData<TrustedSender[]>(TRUSTED_SENDERS, (senders) =>
        senders?.filter(({ id }) => id !== removed),
      ),
    onError: (error) =>
      toast({
        id: TOAST_ID,
        tone: "danger",
        title: "Nie udało się usunąć nadawcy z listy",
        description: describeError(error),
      }),
  });
}

export function useClearTrustedSenders() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => client.trustedSenders.clear(),
    onSuccess: () => queryClient.setQueryData<TrustedSender[]>(TRUSTED_SENDERS, []),
    onError: (error) =>
      toast({
        id: TOAST_ID,
        tone: "danger",
        title: "Nie udało się wyczyścić listy",
        description: describeError(error),
      }),
  });
}

function useTrustSender() {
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
        id: TOAST_ID,
        tone: "success",
        title: "Obrazy od tego nadawcy będą widoczne od razu",
        description: added.address,
        duration: UNDO_MS,
        action: { label: "Cofnij", onPress: () => remove.mutate(added.id) },
      });
    },
    onError: (error) =>
      toast({
        id: TOAST_ID,
        tone: "danger",
        title: "Nie udało się zapamiętać nadawcy",
        description: describeError(error),
      }),
  });
}

/** Czy obrazy od tego nadawcy widać bez pytania i czy można go dodać do zaufanych. */
export function useSenderImages(message: Pick<Message, "from" | "authentication">) {
  const { data: trusted = NOBODY } = useTrustedSenders();
  const trust = useTrustSender();
  const decision = senderImages(message, trusted);
  const address = message.from?.address;
  return {
    visible: decision === "show",
    /** Adres jest na liście zaufanych, ale serwer poczty nie potwierdził nadawcy. */
    unconfirmed: decision === "unconfirmed",
    onTrust: decision === "offer" && address ? () => trust.mutate(address) : undefined,
    trusting: trust.isPending,
  };
}
