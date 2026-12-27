"use client";

import {
  DISCONNECT_MAILBOX_DESCRIPTION_AFTER,
  DISCONNECT_MAILBOX_DESCRIPTION_BEFORE,
  DISCONNECT_MAILBOX_TITLE,
  editorText,
  errorMessage,
  readerDate,
} from "@aven/client/display";
import type { MailAccount, Me } from "@aven/contracts";
import {
  AppearanceControls,
  Banner,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  SettingsLayout,
  Skeleton,
} from "@monorise-team/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Inbox,
  Keyboard,
  LayoutTemplate,
  Mail,
  Palette,
  PencilLine,
  Plus,
  RefreshCw,
  ShieldAlert,
  Unplug,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { useAccounts } from "../lib/accounts.js";
import { ALL_MAILBOXES } from "../lib/all-mailboxes.js";
import { useMailClient } from "../lib/context.js";
import {
  APPEARANCE_SECTION,
  MAIL_SECTION,
  MAILBOXES_SECTION,
  openHash,
  parseSettingsSection,
  SHORTCUTS_SECTION,
  TEMPLATES_SECTION,
  type SettingsSection,
} from "../lib/views.js";
import { MailboxCard, MailboxDetail } from "./MailboxCard.js";
import { MailboxDialog } from "./MailboxDialog.js";

const SECTION_ICONS: Record<SettingsSection, ReactNode> = {
  appearance: <Palette aria-hidden />,
  mail: <Mail aria-hidden />,
  templates: <LayoutTemplate aria-hidden />,
  shortcuts: <Keyboard aria-hidden />,
  mailboxes: <Inbox aria-hidden />,
};

const SECTIONS = [APPEARANCE_SECTION, MAIL_SECTION, TEMPLATES_SECTION, SHORTCUTS_SECTION, MAILBOXES_SECTION];

/** „Ustawienia” jak w każdej aplikacji Monorise: „Wygląd”, a u osoby z firmy także jej poczta, szablony, skróty i skrzynki. */
export function SettingsView({
  hash,
  own,
}: {
  hash: string;
  /** Sekcje osoby z firmy, bez tych, których jej rola nie używa; operator w trybie wsparcia nie ma żadnej. */
  own?: Partial<Record<Exclude<SettingsSection, "appearance">, ReactNode>>;
}) {
  const sections = SECTIONS.filter(({ id }) => id === "appearance" || own?.[id]);
  const section = parseSettingsSection(hash, sections);
  return (
    <Card surface="reading" className="relative min-w-0 flex-1 overflow-y-auto">
      <main className="mx-auto flex max-w-4xl flex-col gap-6 p-6">
        <SettingsLayout
          surface="none"
          items={sections.map((item) => ({ ...item, icon: SECTION_ICONS[item.id] }))}
          activeId={section.id}
          onActiveChange={(id) => {
            const next = sections.find((item) => item.id === id);
            if (next) openHash(next.href);
          }}
        >
          {section.id === "appearance" ? <AppearanceControls /> : own?.[section.id]}
        </SettingsLayout>
      </main>
    </Card>
  );
}

/** Skrzynki osoby: ustawienia połączeń, podpis, dodawanie i odłączanie. Haseł serwer nigdy nie oddaje. */
export function MailboxSettings({
  person,
  userName,
  canManage,
  canSend,
  onAdd,
  onRemoved,
}: {
  person: Pick<Me, "employee" | "organization">;
  userName: string;
  canManage: boolean;
  /** Nazwę nadawcy i podpis zmienia każdy, kto może pisać wiadomości. */
  canSend: boolean;
  onAdd: () => void;
  onRemoved: (id: string) => void;
}) {
  const { client } = useMailClient();
  const queryClient = useQueryClient();
  const accounts = useAccounts();
  const [asked, setAsked] = useState<MailAccount | null>(null);
  const [edited, setEdited] = useState<MailAccount | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => client.accounts.remove(id),
    onSuccess: async (_, id) => {
      onRemoved(id);
      for (const key of ["folders", "messages", "message", "thread", "attachment", "contacts"])
        queryClient.removeQueries({ queryKey: [key, id] });
      queryClient.removeQueries({ queryKey: ["messages", ALL_MAILBOXES] });
      await queryClient.invalidateQueries({ queryKey: ["accounts"] });
    },
  });
  const add = canManage ? (
    <Button variant="primary" icon={<Plus aria-hidden />} onClick={onAdd}>
      Dodaj skrzynkę
    </Button>
  ) : null;

  if (accounts.isPending) return <Skeleton className="h-36 w-full" />;
  if (!accounts.data) {
    return (
      <EmptyState
        icon={<ShieldAlert />}
        title="Nie udało się pobrać skrzynek"
        description={errorMessage(accounts.error)}
        action={
          <Button variant="primary" icon={<RefreshCw />} onClick={() => void accounts.refetch()}>
            Spróbuj ponownie
          </Button>
        }
      />
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {remove.error ? (
        <Banner tone="danger" message={errorMessage(remove.error)} onDismiss={() => remove.reset()} />
      ) : null}
      {canManage ? null : (
        <p className="text-sm text-text-secondary">
          Twoja rola nie pozwala dodawać ani odłączać skrzynek. Poproś o to osobę, która nadaje role w firmie.
        </p>
      )}
      {accounts.data.length === 0 ? (
        <EmptyState
          icon={<Inbox />}
          title="Brak skrzynek"
          description={canManage ? "Wystarczy adres i hasło." : "Nie masz jeszcze podłączonej skrzynki."}
          action={add}
        />
      ) : (
        <>
          {add ? <div>{add}</div> : null}
          <ul className="flex flex-col gap-3" aria-label="Skrzynki">
            {accounts.data.map((account) => (
              <MailboxCard
                key={account.id}
                email={account.email}
                personName={account.displayName ?? userName}
                subtitle={account.displayName ?? "Bez nazwy nadawcy"}
                imap={account.imap}
                smtp={account.smtp}
                action={
                  <div className="flex flex-wrap gap-2">
                    {canSend ? (
                      <Button
                        variant="secondary"
                        icon={<PencilLine aria-hidden />}
                        aria-label={`Edytuj nazwę i podpis ${account.email}`}
                        onClick={() => setEdited(account)}
                      >
                        Edytuj
                      </Button>
                    ) : null}
                    {canManage ? (
                      <Button
                        variant="secondary"
                        icon={<Unplug aria-hidden />}
                        aria-label={`Odłącz ${account.email}`}
                        disabled={remove.isPending}
                        onClick={() => setAsked(account)}
                      >
                        {remove.isPending && remove.variables === account.id ? "Odłączanie…" : "Odłącz"}
                      </Button>
                    ) : null}
                  </div>
                }
              >
                {account.username ? <MailboxDetail label="Login">{account.username}</MailboxDetail> : null}
                <MailboxDetail label="Podłączona">{readerDate(account.createdAt)}</MailboxDetail>
                <MailboxDetail label="Podpis">
                  {account.signature ? (
                    <span className="line-clamp-3 whitespace-pre-line">{editorText(account.signature)}</span>
                  ) : (
                    "Brak"
                  )}
                </MailboxDetail>
              </MailboxCard>
            ))}
          </ul>
        </>
      )}
      {edited ? <MailboxDialog person={person} account={edited} onClose={() => setEdited(null)} /> : null}
      <ConfirmDialog
        open={asked !== null}
        onOpenChange={(open) => (open ? undefined : setAsked(null))}
        title={DISCONNECT_MAILBOX_TITLE}
        description={
          <>
            {DISCONNECT_MAILBOX_DESCRIPTION_BEFORE}
            <strong className="font-semibold wrap-anywhere text-text-primary">{asked?.email}</strong>
            {DISCONNECT_MAILBOX_DESCRIPTION_AFTER}
          </>
        }
        confirmLabel="Odłącz"
        danger
        onConfirm={() => asked && remove.mutate(asked.id)}
      />
    </div>
  );
}
