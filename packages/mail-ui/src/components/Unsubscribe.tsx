"use client";

import {
  errorMessage,
  isUnsubscribeRefused,
  UNSUBSCRIBED_MESSAGE,
  unsubscribeSteps,
  type UnsubscribeStep,
} from "@aven/client/display";
import type { Message } from "@aven/contracts";
import { Banner, Button, Dialog, useToast } from "@monorise-team/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useMailClient } from "../lib/context.js";

/** Przycisk przy nadawcy listy mailingowej. Nic nie wychodzi do nadawcy, zanim osoba nie potwierdzi. */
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
  const { client } = useMailClient();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const steps = unsubscribeSteps(message, canSend);
  const step = steps[index];

  const run = useMutation({
    mutationFn: async (chosen: Exclude<UnsubscribeStep, { type: "page" }>) => {
      if (chosen.type === "request") await client.mail.unsubscribe(accountId, folder, message.uid);
      else await client.mail.send(accountId, chosen.input);
    },
    onSuccess: (_, chosen) => {
      toast({ tone: "success", title: "Wypisano z listy", description: UNSUBSCRIBED_MESSAGE });
      setOpen(false);
      queryClient.setQueryData<Message>(
        ["message", accountId, folder, message.uid],
        (current) => current && { ...current, unsubscribe: undefined },
      );
      // Wysłana wiadomość jest w „Wysłanych”
      if (chosen.type === "mail") void queryClient.invalidateQueries({ queryKey: ["messages", accountId] });
    },
    onError: (error) => {
      if (isUnsubscribeRefused(error) && index + 1 < steps.length) setIndex(index + 1);
    },
  });

  if (!step) return null;
  return (
    <>
      <Button variant="outline" size="xs" onClick={() => setOpen(true)}>
        Wypisz się
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) run.reset();
        }}
        title="Wypisać się z tej listy?"
        description={step.question}
        className="max-w-sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Anuluj
            </Button>
            {step.type === "page" ? (
              <Button variant="primary" asChild>
                <a href={step.url} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}>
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
    </>
  );
}
