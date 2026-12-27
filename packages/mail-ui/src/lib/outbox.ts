"use client";

import { draftToSend, errorMessage, type Draft } from "@aven/client/display";
import type { MessageRef } from "@aven/contracts";
import { useToast } from "@monorise-team/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useMailClient } from "./context.js";
import { invalidateDraftQueries } from "./draft-saving.js";
import type { ArchiveTarget } from "./message-actions.js";
import { usePreferences } from "./preferences.js";
import { announceMailChange } from "./window-sync.js";

export type { ArchiveTarget as ArchiveSource };

/** Napis „Wysyłanie…” tylko przy wolnym wysyłaniu, np. z dużymi plikami. */
const SLOW_SENDING_MS = 800;

/** Na co odpowiada pisana wiadomość. */
export interface ReplyOrigin extends MessageRef {
  kind: "reply" | "replyAll" | "forward";
  /** Otwarta w czytniku wiadomość, pod którą stoi odpowiedź. */
  opened?: MessageRef;
}

/** Wiadomość po zapisaniu wersji roboczej. */
export interface PreparedDraft {
  draft: Draft;
  /** Ostatnich zmian nie ma w wersjach roboczych, np. przez brak połączenia. */
  unsaved: boolean;
}

export interface OutgoingMessage {
  accountId: string;
  subject: string;
  /** Okno pisania zamyka się od razu, a wersja robocza zapisuje się jeszcze w tle. */
  prepared: Promise<PreparedDraft>;
  /** Oryginalna wiadomość/rozmowa do zarchiwizowania po udanym wysłaniu. */
  source?: ArchiveTarget;
  origin?: ReplyOrigin;
  /** Zastępuje domyślny komunikat „Wysłano”, gdy po wysłaniu ma się wykonać np. archiwizacja. */
  onSent?: () => Promise<void> | void;
}

export interface ReturnedMessage extends PreparedDraft {
  accountId: string;
  source?: ArchiveTarget;
  origin?: ReplyOrigin;
  /** Powód, dla którego wiadomość nie wyszła; brak po „Cofnij”. */
  problem?: string;
}

export interface Outbox {
  send: (message: OutgoingMessage) => void;
  /** Wysyła od razu wszystko, co czeka, np. przed wylogowaniem. `false`, gdy coś nie wyszło. */
  flush: () => Promise<boolean>;
}

/**
 * Wiadomości po „Wyślij”: czekają kilka sekund na „Cofnij” i dopiero wtedy wychodzą. Cofnięta albo niewysłana
 * wraca przez `onReturned` do okna pisania, więc nic nie ginie. Do końca czekania leży też w wersjach roboczych.
 */
export function useOutbox({
  onReturned,
  onDraftRemoved,
}: {
  onReturned: (message: ReturnedMessage) => void;
  onDraftRemoved: (accountId: string, ref: MessageRef) => void;
}): Outbox {
  const { client } = useMailClient();
  const { toast, dismiss } = useToast();
  const queryClient = useQueryClient();
  const { undoSeconds } = usePreferences();
  const waiting = useRef(new Map<string, { message: OutgoingMessage; timer: ReturnType<typeof setTimeout> }>());
  const sending = useRef(new Set<Promise<boolean>>());

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (waiting.current.size || sending.current.size) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const deliver = async (message: OutgoingMessage): Promise<boolean> => {
    const { accountId, subject, prepared, source, origin, onSent } = message;
    let slowToast: string | undefined;
    const slow = setTimeout(() => {
      slowToast = toast({ title: "Wysyłanie…", description: subject || undefined, duration: Infinity });
    }, SLOW_SENDING_MS);
    const { draft, unsaved } = await prepared;
    try {
      const ready = draftToSend(draft);
      if ("problem" in ready) {
        onReturned({ accountId, draft, unsaved, source, origin, problem: ready.problem });
        return false;
      }
      await client.mail.send(accountId, ready.input, ready.files);
    } catch (error) {
      onReturned({ accountId, draft, unsaved, source, origin, problem: errorMessage(error) });
      return false;
    } finally {
      clearTimeout(slow);
      if (slowToast) dismiss(slowToast);
    }
    if (draft.saved) onDraftRemoved(accountId, draft.saved);
    void invalidateDraftQueries(queryClient, accountId, draft.saved?.folder);
    void queryClient.invalidateQueries({ queryKey: ["thread", accountId] });
    // Nowa osoba ma się podpowiadać już w następnej wiadomości
    void queryClient.invalidateQueries({ queryKey: ["contacts", accountId] });
    announceMailChange(accountId);
    if (onSent) {
      await onSent();
    } else {
      toast({ tone: "success", title: "Wysłano", description: subject || undefined });
    }
    return true;
  };

  const start = (message: OutgoingMessage): Promise<boolean> => {
    const task = deliver(message);
    sending.current.add(task);
    void task.finally(() => sending.current.delete(task));
    return task;
  };

  /** Zabiera wiadomość z kolejki; `undefined`, gdy już wyszła. */
  const take = (id: string): OutgoingMessage | undefined => {
    const entry = waiting.current.get(id);
    if (!entry) return undefined;
    clearTimeout(entry.timer);
    waiting.current.delete(id);
    dismiss(id);
    return entry.message;
  };

  return {
    send: (message) => {
      if (undoSeconds === 0) {
        void start(message);
        return;
      }
      const delay = undoSeconds * 1000;
      const id: string = toast({
        title: "Wysyłanie…",
        description: message.subject || undefined,
        duration: delay,
        progress: true,
        action: {
          label: "Cofnij",
          onClick: () => {
            const undone = take(id);
            void undone?.prepared.then((prepared) =>
              onReturned({
                accountId: undone.accountId,
                source: undone.source,
                origin: undone.origin,
                ...prepared,
              }),
            );
          },
        },
      });
      const timer = setTimeout(() => {
        const due = take(id);
        if (due) void start(due);
      }, delay);
      waiting.current.set(id, { message, timer });
    },
    flush: async () => {
      for (const id of [...waiting.current.keys()]) {
        const message = take(id);
        if (message) void start(message);
      }
      return (await Promise.all(sending.current)).every(Boolean);
    },
  };
}
