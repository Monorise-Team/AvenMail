"use client";

import type { MailAccount, Me, MessageRef } from "@aven/contracts";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { OutgoingMessage } from "../lib/outbox.js";
import type { useWriting, Writing, WritingHandle, WritingPlacement } from "../lib/writing.js";
import { Composer } from "./Composer.js";

/**
 * Wszystkie pisane wiadomości: jedna pod otwartą wiadomością (`inlineSlot` z czytnika), a pozostałe w rogu ekranu,
 * poza kartami, bo szkło więzi elementy o stałej pozycji.
 */
export function ComposerDock({
  person,
  writing,
  accounts,
  inlineSlot,
  onSend,
  onClose,
  onDraftRemoved,
}: {
  person: Pick<Me, "employee" | "organization">;
  writing: ReturnType<typeof useWriting>;
  accounts: readonly MailAccount[];
  inlineSlot: HTMLElement | null;
  onSend: (item: Writing, message: OutgoingMessage, archive?: boolean) => void;
  onClose: (item: Writing, saved: boolean) => void;
  onDraftRemoved: (accountId: string, ref: MessageRef) => void;
}) {
  const [dock, setDock] = useState<HTMLElement | null>(null);
  return (
    <>
      {createPortal(
        <div
          ref={setDock}
          // Od prawej do lewej, a w wąskim oknie jeden pasek nad drugim
          className="pointer-events-none fixed right-4 bottom-4 left-4 z-30 flex flex-row-reverse flex-wrap items-end gap-2"
        />,
        document.body,
      )}
      {writing.items.map((item) => {
        // Skrzynka mogła zostać w tym czasie odłączona
        const account = accounts.find(({ id }) => id === item.accountId);
        if (!account) return null;
        const placement = writing.placementOf(item.id, inlineSlot !== null);
        return (
          <ComposerFrame
            key={item.id}
            person={person}
            item={item}
            account={account}
            placement={placement}
            front={placement === "window" || (placement === "inline" && writing.expandedId === null)}
            container={placement === "inline" ? inlineSlot : dock}
            onRegister={(handle) => writing.register(item.id, handle)}
            senders={accounts}
            onSenderChange={(accountId) => writing.changeSender(item.id, accountId)}
            onExpand={() => writing.expand(item.id)}
            onCollapse={writing.collapse}
            onSend={(message, archive) => onSend(item, message, archive)}
            onClose={(saved) => onClose(item, saved)}
            onDraftRemoved={(ref) => onDraftRemoved(item.accountId, ref)}
          />
        );
      })}
    </>
  );
}

function ComposerFrame({
  person,
  item,
  account,
  senders,
  placement,
  front,
  container,
  onRegister,
  onSenderChange,
  onExpand,
  onCollapse,
  onSend,
  onClose,
  onDraftRemoved,
}: {
  person: Pick<Me, "employee" | "organization">;
  item: Writing;
  account: MailAccount;
  senders: readonly MailAccount[];
  placement: WritingPlacement;
  front: boolean;
  container: HTMLElement | null;
  onRegister: (handle: WritingHandle | null) => void;
  onSenderChange: (accountId: string) => void;
  onExpand: () => void;
  onCollapse: () => void;
  onSend: (message: OutgoingMessage, archive?: boolean) => void;
  onClose: (saved: boolean) => void;
  onDraftRemoved: (ref: MessageRef) => void;
}) {
  // Przenosimy gotowy element strony, a nie portal: portal w nowym miejscu zaczyna od nowa i gubi zaczętą treść
  const [host] = useState(() => {
    const element = document.createElement("div");
    element.style.display = "contents";
    return element;
  });
  useLayoutEffect(() => {
    container?.append(host);
    return () => host.remove();
  }, [container, host]);

  const handle = useRef<WritingHandle>(null);
  const shownAs = useRef(placement);
  useEffect(() => {
    // Odpowiedź, w której nic nie napisano, znika razem z wiadomością zamiast zostawiać pusty pasek
    if (shownAs.current === "inline" && placement === "bar" && handle.current?.isTouched() === false) onClose(false);
    shownAs.current = placement;
  }, [placement, onClose]);

  return createPortal(
    <Composer
      ref={(next) => {
        handle.current = next;
        onRegister(next);
      }}
      placement={placement}
      front={front}
      kind={item.origin?.kind}
      person={person}
      account={account}
      senders={senders}
      draft={item.draft}
      unsaved={item.unsaved}
      problem={item.problem}
      canArchive={Boolean(item.source)}
      onSend={onSend}
      onClose={(saved = false) => onClose(saved)}
      onSenderChange={onSenderChange}
      onExpand={onExpand}
      onCollapse={onCollapse}
      onDraftRemoved={onDraftRemoved}
    />,
    host,
  );
}
