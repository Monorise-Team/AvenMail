"use client";

import {
  ALL_MAILBOXES_LABEL,
  errorMessage,
  FILES_LABEL,
  folderTree,
  moveTargets,
  NEWSLETTERS_LABEL,
} from "@aven/client/display";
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
import { ChevronsUpDown, Mails, Newspaper, Paperclip, PenSquare, Plus } from "lucide-react";
import type { FolderActions } from "../lib/folder-actions.js";
import type { DraggedMessages } from "../lib/message-drag.js";
import { openHash, VIEW_HASHES, type AppView } from "../lib/views.js";
import { AppSidebarFooter, AppSidebarHeader } from "./AppSidebar.js";
import { FOLDER_ICONS } from "./FolderIcon.js";
import { FolderRows } from "./FolderRows.js";

export interface MailSidebarProps {
  me: Me;
  view: AppView;
  busy: boolean;
  accounts: MailAccount[];
  /** Otwarta skrzynka; bez niej pasek ma tylko nagłówek i stopkę. */
  account: MailAccount | undefined;
  /** Nieprzeczytane w Odebranych każdej skrzynki, gdy otwarte są „Wszystkie skrzynki”. */
  unread: ReadonlyMap<string, number> | null;
  folders: { data: Folder[] | undefined; error: unknown };
  /** Otwarty folder; w „Ustawieniach” żaden nie jest zaznaczony. */
  folder: string;
  allowRead: boolean;
  allowManageMailboxes: boolean;
  onOpenAccount: (id: string) => void;
  /** Wspólna lista wszystkich skrzynek; brak, gdy skrzynka jest jedna. */
  onOpenAll?: () => void;
  onOpenFolder: (path: string) => void;
  folderActions: FolderActions;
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
  unread,
  folders,
  folder,
  allowRead,
  allowManageMailboxes,
  onOpenAccount,
  onOpenAll,
  onOpenFolder,
  folderActions,
  onDropMessages,
  onAddAccount,
  onCompose,
}: MailSidebarProps & { account: MailAccount }) {
  const { collapsed } = useSidebar();
  const list = folders.data ?? [];
  const { system, own } = folderTree(list);
  const rows = {
    accountId: account.id,
    folders: list,
    open: view === "mail" ? folder : null,
    dropTargets: new Set(moveTargets(list, folder).map((target) => target.folder.path)),
    actions: folderActions,
    onOpen: onOpenFolder,
    onDropMessages,
  };
  const collections = (
    <>
      <SidebarItem
        icon={<Paperclip />}
        label={FILES_LABEL}
        active={view === "files"}
        onClick={() => openHash(VIEW_HASHES.files)}
      />
      <SidebarItem
        icon={<Newspaper />}
        label={NEWSLETTERS_LABEL}
        active={view === "newsletters"}
        onClick={() => openHash(VIEW_HASHES.newsletters)}
      />
    </>
  );

  return (
    <>
      <div className={cn("flex flex-col gap-2 pt-1 pb-2", collapsed ? "items-center px-2" : "px-3")}>
        <Menu>
          <MenuTrigger asChild>
            <button
              type="button"
              aria-label={unread ? ALL_MAILBOXES_LABEL : `Skrzynka ${account.email}`}
              title={unread ? ALL_MAILBOXES_LABEL : account.email}
              className={cn(
                "mr-row mr-press flex items-center gap-2.5 text-left outline-none hover:bg-sidebar-hover focus-visible:ring-2 focus-visible:ring-accent",
                collapsed ? "p-0.5" : "w-full px-1.5 py-1.5",
              )}
            >
              {unread ? (
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-bg-selected text-accent-strong [&_svg]:size-4">
                  <Mails aria-hidden />
                </span>
              ) : (
                <Avatar name={account.displayName ?? me.employee.fullName} seed={account.email} />
              )}
              {collapsed ? null : (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-text-primary">
                      {unread ? ALL_MAILBOXES_LABEL : account.email}
                    </span>
                    {unread ? (
                      <span className="block truncate text-xs text-text-tertiary">Skrzynki: {accounts.length}</span>
                    ) : account.displayName ? (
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
            {onOpenAll ? (
              <MenuCheckboxItem checked={unread !== null} onSelect={onOpenAll}>
                {ALL_MAILBOXES_LABEL}
              </MenuCheckboxItem>
            ) : null}
            {accounts.map(({ id, email }) => (
              <MenuCheckboxItem key={id} checked={!unread && id === account.id} onSelect={() => onOpenAccount(id)}>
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
      <SidebarNav aria-label={unread ? "Skrzynki" : "Foldery"}>
        {!allowRead ? (
          collapsed ? null : (
            <p className="px-2 text-xs text-text-tertiary">Brak uprawnienia do odczytu poczty.</p>
          )
        ) : unread ? (
          <>
            <SidebarSection>
              <SidebarItem
                icon={FOLDER_ICONS.inbox}
                label="Odebrane"
                count={[...unread.values()].reduce((sum, count) => sum + count, 0)}
                active={view === "mail"}
                onClick={onOpenAll}
              />
              {collections}
            </SidebarSection>
            <SidebarSection title="Skrzynki">
              {accounts.map(({ id, email, displayName }) => (
                <SidebarItem
                  key={id}
                  icon={
                    <Avatar
                      name={displayName ?? me.employee.fullName}
                      seed={email}
                      size="sm"
                      className="size-5 text-[9px]"
                    />
                  }
                  label={email}
                  title={email}
                  count={unread.get(id)}
                  onClick={() => onOpenAccount(id)}
                />
              ))}
            </SidebarSection>
          </>
        ) : folders.data ? (
          <>
            <SidebarSection>
              <FolderRows nodes={system} {...rows} />
              {collections}
            </SidebarSection>
            <SidebarSection
              title="Foldery"
              action={
                <Tooltip content="Nowy folder">
                  <Button
                    iconOnly
                    size="xs"
                    variant="ghost"
                    aria-label="Nowy folder"
                    onClick={() => folderActions.ask({ kind: "create", parent: null })}
                  >
                    <Plus aria-hidden />
                  </Button>
                </Tooltip>
              }
            >
              <FolderRows nodes={own} {...rows} />
            </SidebarSection>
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
