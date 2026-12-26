"use client";

import { ApiError, type SupportMailbox } from "@aven/client";
import { errorMessage, readerDate, serverLabel } from "@aven/client/display";
import type { Me } from "@aven/contracts";
import {
  AppShell,
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  SearchField,
  SidebarCollapseButton,
  SidebarItem,
  SidebarNav,
  SidebarShell,
  Skeleton,
  SupportBanner,
  ThemedProductIcon,
  cn,
  useSidebar,
} from "@monorise-team/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Inbox, LogOut, RefreshCw, SearchX, ShieldAlert } from "lucide-react";
import { useDeferredValue, useMemo, useState, type ReactNode } from "react";
import { useMailClient } from "../lib/context.js";
import { matchesMailbox } from "../lib/support.js";

/**
 * AvenMail dla operatora Monorise w trybie wsparcia (ADR-0119): lista skrzynek firmy z ustawieniami połączeń. Bez
 * folderów, wiadomości i haseł, bo serwer ich tu nie poda. Pasek z terminem jest zawsze widoczny.
 */
export function SupportView({
  organizationName,
  support,
  busy,
  onSignOut,
}: {
  organizationName: string;
  support: NonNullable<Me["support"]>;
  busy: boolean;
  onSignOut: () => void;
}) {
  return (
    <AppShell titleBar={<SupportBanner expiresAt={support.expiresAt} />}>
      <SidebarShell aria-label="Nawigacja AvenMail" footer={<SupportFooter busy={busy} onSignOut={onSignOut} />}>
        <SupportHeader organizationName={organizationName} />
        <SidebarNav>
          <SidebarItem icon={<Inbox aria-hidden />} label="Podłączone skrzynki" active />
        </SidebarNav>
      </SidebarShell>
      <Card surface="reading" className="min-w-0 flex-1 overflow-y-auto">
        <main className="mx-auto flex max-w-4xl flex-col gap-6 p-6">
          <CompanyMailboxes organizationName={organizationName} />
        </main>
      </Card>
    </AppShell>
  );
}

function SupportHeader({ organizationName }: { organizationName: string }) {
  const { collapsed } = useSidebar();
  if (collapsed) {
    return (
      <div className="flex justify-center pt-3 pb-2" title={`AvenMail · ${organizationName}`}>
        <ThemedProductIcon product="avenmail" size={32} alt="" />
      </div>
    );
  }
  return (
    <div className="flex items-start gap-2.5 px-3 pt-3 pb-2">
      <ThemedProductIcon product="avenmail" size={32} alt="" className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium tracking-wide text-text-tertiary uppercase">AvenMail</p>
        <p className="truncate text-sm font-semibold text-text-primary">{organizationName}</p>
        <p className="truncate text-xs text-text-secondary">Zespół Monorise</p>
      </div>
    </div>
  );
}

function SupportFooter({ busy, onSignOut }: { busy: boolean; onSignOut: () => void }) {
  const { collapsed } = useSidebar();
  return (
    <div className={cn("flex w-full flex-col gap-1", collapsed && "items-center")}>
      <SidebarItem icon={<LogOut aria-hidden />} label="Wyloguj" onClick={onSignOut} disabled={busy} />
      <SidebarCollapseButton />
    </div>
  );
}

function CompanyMailboxes({ organizationName }: { organizationName: string }) {
  const { client } = useMailClient();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const query = useDeferredValue(search.trim());
  const mailboxes = useQuery({
    queryKey: ["support", "mailboxes"],
    queryFn: async () => {
      try {
        return await client.support.mailboxes();
      } catch (error) {
        // Zgoda mogła się skończyć między sprawdzeniami sesji
        if (error instanceof ApiError && error.status === 401) {
          void queryClient.invalidateQueries({ queryKey: ["me"] });
        }
        throw error;
      }
    },
  });
  const found = useMemo(
    () => (mailboxes.data ?? []).filter((mailbox) => matchesMailbox(mailbox, query)),
    [mailboxes.data, query],
  );

  let content: ReactNode;
  if (mailboxes.isPending) {
    content = (
      <div className="flex flex-col gap-3" aria-busy="true" aria-label="Wczytywanie skrzynek">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-36 w-full" />
        ))}
      </div>
    );
  } else if (mailboxes.error) {
    content = (
      <EmptyState
        icon={<ShieldAlert />}
        title="Nie udało się pobrać skrzynek"
        description={errorMessage(mailboxes.error)}
      />
    );
  } else if (mailboxes.data.length === 0) {
    content = (
      <EmptyState
        icon={<Inbox />}
        title="Brak skrzynek"
        description="Nikt w tej firmie nie podłączył jeszcze poczty."
      />
    );
  } else if (found.length === 0) {
    content = <EmptyState icon={<SearchX />} title="Nic nie pasuje" description="Zmień szukany tekst." />;
  } else {
    content = (
      <ul className="flex flex-col gap-3" aria-label="Skrzynki">
        {found.map((mailbox) => (
          <MailboxItem key={mailbox.id} mailbox={mailbox} />
        ))}
      </ul>
    );
  }

  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="font-display text-2xl font-semibold">Podłączone skrzynki</h1>
          <p className="text-sm text-text-secondary">
            Ustawienia poczty w firmie {organizationName}. Haseł, folderów i wiadomości tu nie ma.
          </p>
        </div>
        <Button
          variant="secondary"
          icon={<RefreshCw aria-hidden className={mailboxes.isFetching ? "animate-spin" : undefined} />}
          disabled={mailboxes.isFetching}
          onClick={() => void mailboxes.refetch()}
        >
          Odśwież
        </Button>
      </header>
      {mailboxes.data?.length ? (
        <SearchField
          aria-label="Szukaj skrzynki"
          placeholder="Szukaj po osobie, adresie albo serwerze"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      ) : null}
      {content}
    </>
  );
}

function MailboxItem({ mailbox }: { mailbox: SupportMailbox }) {
  const unencrypted = mailbox.imap.security === "none" || mailbox.smtp.security === "none";
  return (
    <li className="flex flex-col gap-4 rounded-card border border-border-secondary p-4">
      <div className="flex flex-wrap items-center gap-3">
        <Avatar name={mailbox.ownerName ?? mailbox.email} seed={mailbox.email} />
        <div className="min-w-0 flex-1 basis-48">
          <h2 className="text-sm font-semibold wrap-anywhere text-text-primary">{mailbox.email}</h2>
          <p className="text-xs wrap-anywhere text-text-secondary">
            {mailbox.ownerName ?? "Osoba, której nie ma już w katalogu firmy"}
          </p>
        </div>
        {unencrypted ? <Badge tone="warning">Bez szyfrowania</Badge> : null}
      </div>
      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        <Detail label="Odbieranie (IMAP)">{serverLabel(mailbox.imap)}</Detail>
        <Detail label="Wysyłanie (SMTP)">{serverLabel(mailbox.smtp)}</Detail>
        <Detail label="Login">{mailbox.username ?? "Taki jak adres"}</Detail>
        <Detail label="Nazwa nadawcy">{mailbox.displayName ?? "Nie podano"}</Detail>
        <Detail label="Podłączona">{readerDate(mailbox.createdAt)}</Detail>
        <Detail label="Ostatnia zmiana">{readerDate(mailbox.updatedAt)}</Detail>
      </dl>
    </li>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-text-tertiary">{label}</dt>
      <dd className="wrap-anywhere text-text-primary">{children}</dd>
    </div>
  );
}
