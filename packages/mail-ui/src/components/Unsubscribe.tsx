"use client";

import {
  errorMessage,
  isUnsubscribeRefused,
  UNSUBSCRIBED_MESSAGE,
  unsubscribeSteps,
  type AutomaticStep,
} from "@aven/client/display";
import type { Message, MessageRef } from "@aven/contracts";
import { Banner, Button, Dialog, useToast } from "@monorise-team/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useMailClient } from "../lib/context.js";
import { performUnsubscribe } from "../lib/newsletters.js";

/** Przycisk przy nadawcy listy mailingowej. */
export function Unsubscribe({
  accountId,
  folder,
  message,
  canSend,
}: {
  accountId: string;
  folder: string;
  message: Message;
  canSend: boolean;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  if (!unsubscribeSteps(message, canSend).length) return null;
  return (
    <>
      <Button variant="outline" size="xs" onClick={() => setOpen(true)}>
        Wypisz się
      </Button>
      <UnsubscribeDialog
        accountId={accountId}
        message={{ folder, uid: message.uid }}
        options={message.unsubscribe}
        canSend={canSend}
        open={open}
        onOpenChange={setOpen}
        onDone={() =>
          queryClient.setQueryData<Message>(
            ["message", accountId, folder, message.uid],
            (current) => current && { ...current, unsubscribe: undefined },
          )
        }
      />
    </>
  );
}

/** Pytanie o wypisanie się z jednej listy. Nic nie wychodzi do nadawcy, zanim osoba nie potwierdzi. */
export function UnsubscribeDialog({
  name,
  accountId,
  message,
  options,
  canSend,
  open,
  onOpenChange,
  onDone,
}: {
  /** Nazwa nadawcy, gdy okno otwiera się spoza jego wiadomości. */
  name?: string;
  accountId: string;
  message: MessageRef;
  options: Message["unsubscribe"];
  canSend: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const { client } = useMailClient();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [index, setIndex] = useState(0);
  const steps = unsubscribeSteps({ unsubscribe: options }, canSend);
  const step = steps[index];

  const run = useMutation({
    mutationFn: (chosen: AutomaticStep) => performUnsubscribe(client, accountId, message, chosen),
    onSuccess: (_, chosen) => {
      toast({ tone: "success", title: "Wypisano z listy", description: UNSUBSCRIBED_MESSAGE });
      onOpenChange(false);
      onDone();
      // Wysłana wiadomość jest w „Wysłanych”
      if (chosen.type === "mail") void queryClient.invalidateQueries({ queryKey: ["messages", accountId] });
    },
    onError: (error) => {
      if (isUnsubscribeRefused(error) && index + 1 < steps.length) setIndex(index + 1);
    },
  });

  const change = (next: boolean) => {
    // Wysłanej prośby nie da się cofnąć, a jej wynik musi być widać
    if (run.isPending) return;
    onOpenChange(next);
    if (!next) run.reset();
  };

  if (!step) return null;
  return (
    <Dialog
      open={open}
      onOpenChange={change}
      title={name ? `Wypisać się z listy „${name}”?` : "Wypisać się z tej listy?"}
      description={step.question}
      className="max-w-sm"
      footer={
        <>
          <Button variant="secondary" disabled={run.isPending} onClick={() => change(false)}>
            Anuluj
          </Button>
          {step.type === "page" ? (
            <Button variant="primary" asChild>
              <a href={step.url} target="_blank" rel="noopener noreferrer" onClick={() => change(false)}>
                {step.confirmLabel}
              </a>
            </Button>
          ) : (
            <Button variant="primary" disabled={run.isPending} onClick={() => run.mutate(step)}>
              {run.isPending ? "Wysyłanie…" : step.confirmLabel}
            </Button>
          )}
        </>
      }
    >
      {run.error ? <Banner tone="danger" message={errorMessage(run.error)} /> : null}
    </Dialog>
  );
}
