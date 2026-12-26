"use client";

import { ApiError } from "@aven/client";
import { errorMessage, readerDate } from "@aven/client/display";
import type { Me } from "@aven/contracts";
import {
  AppShell,
  Button,
  Card,
  EmptyState,
  SearchField,
  SidebarLink,
  SidebarNav,
  SidebarShell,
  Skeleton,
  SupportBanner,
} from "@monorise-team/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Inbox, RefreshCw, SearchX, ShieldAlert } from "lucide-react";
import { useDeferredValue, useMemo, useState, type ReactNode } from "react";
import { useMailClient } from "../lib/context.js";
import { matchesMailbox } from "../lib/support.js";
import { parseView, useHash } from "../lib/views.js";
import { AppSidebarFooter, AppSidebarHeader, useSettingsHotkeys } from "./AppSidebar.js";
import { MailboxCard, MailboxDetail } from "./MailboxCard.js";
import { SettingsView } from "./SettingsView.js";

/**
 * AvenMail dla operatora Monorise w trybie wsparcia (ADR-0119): lista skrzynek firmy z ustawieniami połączeń. Bez
 * folderów, wiadomości i haseł, bo serwer ich tu nie poda. Pasek z terminem jest zawsze widoczny, a w „Ustawieniach”
 * jest tylko „Wygląd”.
 */
export function SupportView({
  me,
  support,
  busy,
  onSignOut,
}: {
  me: Me;
  support: NonNullable<Me["support"]>;
  busy: boolean;
  onSignOut: () => void;
}) {
  const hash = useHash();
  const view = parseView(hash);
  useSettingsHotkeys();
  return (
    <AppShell titleBar={<SupportBanner expiresAt={support.expiresAt} />}>
      <SidebarShell
        resizable
        aria-label="Nawigacja AvenMail"
        footer={<AppSidebarFooter me={me} view={view} busy={busy} onSignOut={onSignOut} />}
      >
        <AppSidebarHeader me={me} />
        <SidebarNav>
          <SidebarLink
            href="#skrzynki"
            icon={<Inbox aria-hidden />}
            label="Podłączone skrzynki"
            active={view === "mail"}
          />
        </SidebarNav>
      </SidebarShell>
      {view === "settings" ? (
        <SettingsView hash={hash} />
      ) : (
        <Card surface="reading" className="relative min-w-0 flex-1 overflow-y-auto">
          <main className="mx-auto flex max-w-4xl flex-col gap-6 p-6">
            <CompanyMailboxes organizationName={me.organization.name} />
          </main>
        </Card>
      )}
    </AppShell>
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
          <MailboxCard
            key={mailbox.id}
            email={mailbox.email}
            personName={mailbox.ownerName}
            subtitle={mailbox.ownerName ?? "Osoba, której nie ma już w katalogu firmy"}
            imap={mailbox.imap}
            smtp={mailbox.smtp}
          >
            <MailboxDetail label="Login">{mailbox.username ?? "Taki jak adres"}</MailboxDetail>
            <MailboxDetail label="Nazwa nadawcy">{mailbox.displayName ?? "Nie podano"}</MailboxDetail>
            <MailboxDetail label="Podłączona">{readerDate(mailbox.createdAt)}</MailboxDetail>
            <MailboxDetail label="Ostatnia zmiana">{readerDate(mailbox.updatedAt)}</MailboxDetail>
          </MailboxCard>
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
