"use client";

import { errorMessage, folderLabel, moveTargets } from "@aven/client/display";
import type { Folder, MailAccount, Me } from "@aven/contracts";
import {
  Avatar,
  Button,
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuTrigger,
  SidebarItem,
  SidebarNav,
  SidebarSection,
  SidebarShell,
  Skeleton,
  Tooltip,
  cn,
  useSidebar,
} from "@monorise-team/ui";
import { ChevronsUpDown, PenSquare, Plus } from "lucide-react";
import { useState } from "react";
import { carriesMessages, droppedMessages, type DraggedMessages } from "../lib/message-drag.js";
import type { AppView } from "../lib/views.js";
import { AppSidebarFooter, AppSidebarHeader } from "./AppSidebar.js";
import { FOLDER_ICONS } from "./FolderIcon.js";

export interface MailSidebarProps {
  me: Me;
  view: AppView;
  busy: boolean;
  accounts: MailAccount[];
  /** Otwarta skrzynka; bez niej pasek ma tylko nagłówek i stopkę. */
  account: MailAccount | undefined;
  folders: { data: Folder[] | undefined; error: unknown };
  /** Otwarty folder; w „Ustawieniach” żaden nie jest zaznaczony. */
  folder: string;
  allowRead: boolean;
  allowManageMailboxes: boolean;
  onOpenAccount: (id: string) => void;
  onOpenFolder: (path: string) => void;
  /** Wiadomości przeciągnięte z listy na folder. */
  onDropMessages: (dragged: DraggedMessages, to: string) => void;
  onAddAccount: () => void;
  /** Brak, gdy rola nie pozwala wysyłać wiadomości. */
  onCompose?: () => void;
  onSignOut: () => void;
}

/** Pasek boczny poczty: nagłówek i stopka jak w każdej aplikacji Monorise, a między nimi skrzynka i foldery. */
export function MailSidebar(props: MailSidebarProps) {
  const { me, view, busy, account, onSignOut } = props;
  return (
    <SidebarShell
      resizable
      aria-label="Nawigacja AvenMail"
      footer={<AppSidebarFooter me={me} view={view} busy={busy} onSignOut={onSignOut} />}
    >
      <AppSidebarHeader me={me} />
      {account ? <MailNavigation {...props} account={account} /> : null}
    </SidebarShell>
  );
}

function MailNavigation({
  me,
  view,
  accounts,
  account,
  folders,
  folder,
  allowRead,
  allowManageMailboxes,
  onOpenAccount,
  onOpenFolder,
  onDropMessages,
  onAddAccount,
  onCompose,
}: MailSidebarProps & { account: MailAccount }) {
  const { collapsed } = useSidebar();
  /** Folder, nad którym osoba trzyma przeciągane wiadomości. */
  const [dropFolder, setDropFolder] = useState<string | null>(null);
  const targets = new Set(moveTargets(folders.data ?? [], folder).map(({ path }) => path));
  const item = (entry: Folder) => {
    const { path, role } = entry;
    const label = folderLabel(entry);
    const unread = !role || role === "inbox" || role === "drafts" ? entry.unread : 0;
    return (
      <SidebarItem
        key={path}
        icon={FOLDER_ICONS[role ?? "own"]}
        label={label}
        count={unread || undefined}
        active={view === "mail" && folder === path}
        aria-label={unread ? `${label}, nieprzeczytane: ${unread}` : undefined}
        onClick={() => onOpenFolder(path)}
        className={dropFolder === path ? "bg-sidebar-hover ring-2 ring-accent" : undefined}
        onDragOver={(event) => {
          if (!targets.has(path) || !carriesMessages(event)) return;
          event.preventDefault();
          setDropFolder(path);
        }}
        onDragLeave={() => setDropFolder((current) => (current === path ? null : current))}
        onDrop={(event) => {
          setDropFolder(null);
          const dragged = droppedMessages(event);
          if (!dragged || !targets.has(path)) return;
          event.preventDefault();
          onDropMessages(dragged, path);
        }}
      />
    );
  };
  const system = folders.data?.filter(({ role }) => role) ?? [];
  const own = folders.data?.filter(({ role }) => !role) ?? [];

  return (
    <>
      <div className={cn("flex flex-col gap-2 pt-1 pb-2", collapsed ? "items-center px-2" : "px-3")}>
        <Menu>
          <MenuTrigger asChild>
            <button
              type="button"
              aria-label={`Skrzynka ${account.email}`}
              title={account.email}
              className={cn(
                "mr-row mr-press flex items-center gap-2.5 text-left outline-none hover:bg-sidebar-hover focus-visible:ring-2 focus-visible:ring-accent",
                collapsed ? "p-0.5" : "w-full px-1.5 py-1.5",
              )}
            >
              <Avatar name={account.displayName ?? me.employee.fullName} seed={account.email} />
              {collapsed ? null : (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-text-primary">{account.email}</span>
                    {account.displayName ? (
                      <span className="block truncate text-xs text-text-tertiary">{account.displayName}</span>
                    ) : null}
                  </span>
                  <ChevronsUpDown className="size-4 shrink-0 text-text-tertiary" aria-hidden />
                </>
              )}
            </button>
          </MenuTrigger>
          <MenuContent align="start" className="w-60">
            <MenuLabel>Skrzynki</MenuLabel>
            {accounts.map(({ id, email }) => (
              <MenuCheckboxItem key={id} checked={id === account.id} onSelect={() => onOpenAccount(id)}>
                {email}
              </MenuCheckboxItem>
            ))}
            {allowManageMailboxes ? (
              <>
                <MenuSeparator />
                <MenuItem icon={<Plus />} onSelect={onAddAccount}>
                  Dodaj skrzynkę
                </MenuItem>
              </>
            ) : null}
          </MenuContent>
        </Menu>
        {onCompose ? (
          collapsed ? (
            <Tooltip content="Napisz" side="right">
              <Button iconOnly variant="primary" aria-label="Napisz" className="rounded-full" onClick={onCompose}>
                <PenSquare aria-hidden />
              </Button>
            </Tooltip>
          ) : (
            <Button
              variant="primary"
              size="lg"
              icon={<PenSquare aria-hidden />}
              className="w-full rounded-full"
              onClick={onCompose}
            >
              Napisz
            </Button>
          )
        ) : null}
      </div>
      <SidebarNav aria-label="Foldery">
        {!allowRead ? (
          collapsed ? null : (
            <p className="px-2 text-xs text-text-tertiary">Brak uprawnienia do odczytu poczty.</p>
          )
        ) : folders.data ? (
          <>
            <SidebarSection>{system.map(item)}</SidebarSection>
            {own.length > 0 ? <SidebarSection title="Foldery">{own.map(item)}</SidebarSection> : null}
          </>
        ) : folders.error ? (
          collapsed ? null : (
            <p className="px-2 text-sm text-danger">{errorMessage(folders.error)}</p>
          )
        ) : (
          <div className="flex flex-col gap-2 px-2">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-6 w-full" />
            ))}
          </div>
        )}
      </SidebarNav>
    </>
  );
}
