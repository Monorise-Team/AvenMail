"use client";

import { errorMessage } from "@aven/client/display";
import { Button, ConfirmDialog, Dialog, SettingRow } from "@monorise-team/ui";
import { RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { useClearTrustedSenders, useRemoveTrustedSender, useTrustedSenders } from "../lib/trusted-senders.js";

const LABEL = "Zaufani nadawcy";

/** Wiersz ustawień z listą nadawców, od których obrazy z internetu widać od razu. */
export function TrustedSenders() {
  const { data: senders, error, refetch } = useTrustedSenders();
  const remove = useRemoveTrustedSender();
  const clear = useClearTrustedSenders();
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState(false);

  if (error && !senders) {
    return (
      <SettingRow
        label={LABEL}
        description={errorMessage(error)}
        control={
          <Button variant="outline" icon={<RefreshCw aria-hidden />} onClick={() => void refetch()}>
            Spróbuj ponownie
          </Button>
        }
      />
    );
  }

  return (
    <>
      <SettingRow
        label={LABEL}
        description="Obrazy z internetu od tych nadawców widać od razu, gdy serwer poczty potwierdzi, że to oni. Lista działa na wszystkich Twoich urządzeniach."
        control={
          <Button variant="outline" disabled={!senders?.length} onClick={() => setOpen(true)}>
            {senders?.length === 0 ? "Lista jest pusta" : `Pokaż listę${senders ? ` (${senders.length})` : ""}`}
          </Button>
        }
      />
      <Dialog
        // Na czas pytania lista znika, żeby dwa okna nie leżały jedno na drugim
        open={open && !asked}
        onOpenChange={setOpen}
        title={LABEL}
        description="Obrazy z internetu w ich wiadomościach widać od razu."
        footer={
          senders?.length ? (
            <Button variant="outline" disabled={clear.isPending} onClick={() => setAsked(true)}>
              Wyczyść listę
            </Button>
          ) : undefined
        }
      >
        {senders?.length ? (
          <ul className="flex max-h-[50vh] flex-col overflow-y-auto" aria-label={LABEL}>
            {senders.map(({ id, address }) => (
              <li key={id} className="flex items-center justify-between gap-3 py-1 text-sm">
                <span className="min-w-0 break-words text-text-primary">{address}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<Trash2 aria-hidden />}
                  aria-label={`Usuń ${address} z listy`}
                  disabled={remove.isPending && remove.variables === id}
                  onClick={() => remove.mutate(id)}
                >
                  Usuń
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-text-secondary">
            Lista jest pusta. Nadawcę dodasz przyciskiem „Zawsze od tego nadawcy” nad wiadomością.
          </p>
        )}
      </Dialog>
      <ConfirmDialog
        open={asked}
        onOpenChange={setAsked}
        title="Wyczyścić listę?"
        description="Obrazy od tych nadawców znowu będą ukryte."
        confirmLabel="Wyczyść"
        danger
        onConfirm={() => clear.mutate()}
      />
    </>
  );
}
