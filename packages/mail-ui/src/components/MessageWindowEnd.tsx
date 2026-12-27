"use client";

import { Button, Card, EmptyState } from "@monorise-team/ui";
import { Inbox, MailOpen, X } from "lucide-react";
import { openHash, VIEW_HASHES } from "../lib/views.js";

/** Osobne okno bez wiadomości: przeniesionej, usuniętej albo ze skrzynki, której ta osoba nie ma. */
export function MessageWindowEnd({ title, description }: { title: string; description: string }) {
  return (
    <Card surface="reading" className="flex flex-1 items-center justify-center">
      <EmptyState
        icon={<MailOpen />}
        title={title}
        description={description}
        action={
          // Strona może zamknąć tylko okno, które sama otworzyła
          window.opener ? (
            <Button variant="outline" icon={<X />} onClick={() => window.close()}>
              Zamknij okno
            </Button>
          ) : (
            <Button variant="outline" icon={<Inbox />} onClick={() => openHash(VIEW_HASHES.mail)}>
              Otwórz pocztę
            </Button>
          )
        }
      />
    </Card>
  );
}
