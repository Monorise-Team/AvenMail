"use client";

import { serverLabel } from "@aven/client/display";
import type { ServerSettings } from "@aven/contracts";
import { Avatar, Badge } from "@monorise-team/ui";
import type { ReactNode } from "react";

/** Ustawienia jednej skrzynki, bez hasła: w „Ustawieniach” osoby i na liście operatora w trybie wsparcia. */
export function MailboxCard({
  email,
  personName,
  subtitle,
  imap,
  smtp,
  action,
  children,
}: {
  email: string;
  /** Imię i nazwisko do inicjałów w awatarze. */
  personName: string | null;
  subtitle: ReactNode;
  imap: ServerSettings;
  smtp: ServerSettings;
  action?: ReactNode;
  /** Dalsze pozycje `MailboxDetail`. */
  children?: ReactNode;
}) {
  return (
    <li className="flex flex-col gap-4 rounded-card border border-border-secondary p-4">
      <div className="flex flex-wrap items-center gap-3">
        <Avatar name={personName ?? email} seed={email} />
        <div className="min-w-0 flex-1 basis-48">
          <h2 className="text-sm font-semibold wrap-anywhere text-text-primary">{email}</h2>
          <p className="text-xs wrap-anywhere text-text-secondary">{subtitle}</p>
        </div>
        {imap.security === "none" || smtp.security === "none" ? <Badge tone="warning">Bez szyfrowania</Badge> : null}
        {action}
      </div>
      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        <MailboxDetail label="Odbieranie (IMAP)">{serverLabel(imap)}</MailboxDetail>
        <MailboxDetail label="Wysyłanie (SMTP)">{serverLabel(smtp)}</MailboxDetail>
        {children}
      </dl>
    </li>
  );
}

export function MailboxDetail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-text-tertiary">{label}</dt>
      <dd className="wrap-anywhere text-text-primary">{children}</dd>
    </div>
  );
}
