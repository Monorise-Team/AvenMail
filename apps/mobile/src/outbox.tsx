import { afterSave, draftToSave, draftToSend, type Draft } from "@aven/client/display";
import type { DraftRequest, SendRequest } from "@aven/contracts";
import { useToast } from "@monorise-team/mobile/ui";
import type { NavigationContainerRefWithCurrent } from "@react-navigation/native";
import { useMutation } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState as PhoneState } from "react-native";
import { client, describeError } from "./api";
import { useAppState } from "./app-state";
import type { RootStackParams } from "./navigation";
import { useRefreshContacts, useRefreshLists } from "./queries";
import { createSendQueue } from "./send-queue";

/** Napis tylko przy wolnym wysyłaniu albo przywracaniu, np. z dużymi zdjęciami. */
const SLOW_MS = 800;

/** Ekrany z niezapisanym tekstem; wiadomość, która wróciła, poczeka na ich zamknięcie. */
const BUSY_SCREENS: readonly (keyof RootStackParams)[] = ["Compose", "AddAccount"];

interface OutgoingMessage {
  accountId: string;
  draft: Draft;
  /** Ta treść jest już w wersjach roboczych na serwerze poczty. */
  saved: boolean;
  /** Odpowiedź albo przekazanie dalej zawsze wraca z zablokowanym polem „Od”. */
  reply?: boolean;
}

interface PreparedDraft {
  draft: Draft;
  /** Treści nie ma w wersjach roboczych, np. przez brak połączenia. */
  unsaved: boolean;
}

export interface Outbox {
  send: (message: OutgoingMessage) => void;
  /** Wysyła od razu wszystko, co czeka, np. przed wylogowaniem. `false`, gdy coś nie wyszło. */
  flush: () => Promise<boolean>;
}

const OutboxContext = createContext<Outbox | null>(null);

let lastId = 0;

/**
 * Wiadomości po „Wyślij”. Na czas czekania na „Cofnij” leżą w wersjach roboczych na serwerze poczty, nigdy w pamięci
 * telefonu (ADR-0124). Cofnięta albo niewysłana wraca do okna pisania, a wyjście z aplikacji wysyła od razu, bo
 * system może ją zatrzymać i wiadomość nigdy by nie wyszła.
 */
export function OutboxProvider({
  navigation,
  children,
}: {
  navigation: NavigationContainerRefWithCurrent<RootStackParams>;
  children: ReactNode;
}) {
  const { toast, dismiss } = useToast();
  const { undoSeconds } = useAppState().preferences;
  const refreshLists = useRefreshLists();
  const refreshContacts = useRefreshContacts();
  const [queue] = useState(createSendQueue);
  const returned = useRef<RootStackParams["Compose"][]>([]);
  const { mutateAsync: deliverDraft } = useMutation({
    mutationFn: ({ accountId, input, files }: { accountId: string; input: SendRequest; files: Blob[] }) =>
      client.mail.send(accountId, input, files),
  });
  const { mutateAsync: storeDraft } = useMutation({
    mutationFn: ({ accountId, input, files }: { accountId: string; input: DraftRequest; files: Blob[] }) =>
      client.mail.saveDraft(accountId, input, files),
  });

  const openReturned = useCallback(() => {
    const screen = navigation.isReady() ? navigation.getCurrentRoute()?.name : undefined;
    if (screen === undefined || BUSY_SCREENS.includes(screen)) return;
    const next = returned.current.shift();
    if (next) navigation.navigate("Compose", next);
  }, [navigation]);
  useEffect(() => navigation.addListener("state", openReturned), [navigation, openReturned]);

  useEffect(() => {
    const subscription = PhoneState.addEventListener("change", (state) => {
      if (state === "background") void queue.flush();
    });
    return () => {
      subscription.remove();
      queue.stop();
    };
  }, [queue]);

  const prepare = async ({ accountId, draft, saved }: OutgoingMessage): Promise<PreparedDraft> => {
    if (saved || undoSeconds === 0) return { draft, unsaved: !saved };
    const ready = draftToSave(draft);
    if ("problem" in ready) return { draft, unsaved: true };
    try {
      return { draft: afterSave(draft, draft, await storeDraft({ accountId, ...ready })), unsaved: false };
    } catch {
      return { draft, unsaved: true };
    }
  };

  const send = (message: OutgoingMessage) => {
    const { accountId, draft, reply } = message;
    const id = `send-${++lastId}`;
    const description = draft.subject || undefined;
    const prepared = prepare(message);
    const showWhenSlow = (title: string) => {
      const timer = setTimeout(() => toast({ id, title, description, duration: Infinity }), SLOW_MS);
      return () => clearTimeout(timer);
    };
    const giveBack = (result: PreparedDraft, reason: { undone: true } | { problem: string }) => {
      dismiss(id);
      returned.current.push({ accountId, reply, ...result, ...reason });
      openReturned();
    };

    const deliver = async (): Promise<boolean> => {
      const stopNotice = showWhenSlow("Wysyłanie…");
      const result = await prepared;
      try {
        const ready = draftToSend(result.draft);
        if ("problem" in ready) {
          giveBack(result, ready);
          return false;
        }
        await deliverDraft({ accountId, ...ready });
      } catch (error) {
        giveBack(result, { problem: describeError(error) });
        return false;
      } finally {
        stopNotice();
      }
      toast({ id, tone: "success", title: "Wysłano", description });
      void refreshLists(accountId);
      // Nowa osoba ma się podpowiadać już w następnej wiadomości
      void refreshContacts(accountId);
      return true;
    };
    const undo = async () => {
      if (!queue.cancel(id)) return;
      const stopNotice = showWhenSlow("Przywracanie wiadomości…");
      const result = await prepared;
      stopNotice();
      giveBack(result, { undone: true });
      void refreshLists(accountId);
    };

    const delay = undoSeconds * 1000;
    if (delay > 0) {
      toast({
        id,
        title: "Wysyłanie…",
        description,
        duration: delay,
        action: { label: "Cofnij", onPress: () => void undo() },
      });
    }
    queue.add(id, delay, deliver);
  };

  return <OutboxContext value={{ send, flush: queue.flush }}>{children}</OutboxContext>;
}

/** Wysyłanie wiadomości z czasem na „Cofnij”. */
export function useOutbox(): Outbox {
  const outbox = useContext(OutboxContext);
  if (!outbox) throw new Error("Brak <OutboxProvider> nad tym ekranem.");
  return outbox;
}
