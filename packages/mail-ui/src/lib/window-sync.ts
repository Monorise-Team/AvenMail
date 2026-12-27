"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { ALL_MAILBOXES } from "./all-mailboxes.js";
import { forgetFiles } from "./mailbox-files.js";

/** Wiadomość między oknami tej samej przeglądarki: tylko id skrzynki, nigdy treść poczty. */
type News = { type: "mail"; accountId: string } | { type: "signed-out" };

const CHANNEL = "avenmail";
const MAIL_QUERIES: ReadonlySet<unknown> = new Set(["folders", "messages", "message", "thread", "newsletters"]);

let channel: BroadcastChannel | null = null;

/** Mówi pozostałym oknom, że w tej skrzynce coś się zmieniło. */
export const announceMailChange = (accountId: string): void =>
  channel?.postMessage({ type: "mail", accountId } satisfies News);

/** Pozostałe okna sprawdzają sesję od razu, żeby poczta nie została na ekranie po wylogowaniu. */
export const announceSignOut = (): void => channel?.postMessage({ type: "signed-out" } satisfies News);

/** Odświeża pocztę po zmianie w innym oknie. Niewidoczne okno zrobi to dopiero, gdy osoba do niego wróci. */
export function useWindowSync(): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const own = new BroadcastChannel(CHANNEL);
    channel = own;
    own.onmessage = ({ data }: MessageEvent<News>) => {
      if (data.type === "signed-out") {
        void queryClient.invalidateQueries({ queryKey: ["me"] });
        return;
      }
      void queryClient.invalidateQueries({
        predicate: ({ queryKey: [kind, from] }) =>
          MAIL_QUERIES.has(kind) && (from === data.accountId || from === ALL_MAILBOXES),
        // Pobranie w trakcie działania z tego okna na chwilę cofnęłoby jego skutek; po nim i tak jest odświeżenie
        refetchType: document.visibilityState === "visible" && !queryClient.isMutating() ? "active" : "none",
      });
      forgetFiles(queryClient);
    };
    return () => {
      own.close();
      if (channel === own) channel = null;
    };
  }, [queryClient]);
}
