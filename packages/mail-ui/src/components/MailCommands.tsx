"use client";

import {
  ALL_MAILBOXES_LABEL,
  ALL_MAILBOXES_SEARCH,
  FILES_LABEL,
  folderLabel,
  folderNodes,
  moveTargets,
  NEWSLETTERS_LABEL,
  normalizeSearch,
  type Thread,
} from "@aven/client/display";
import type { Folder, FolderRole, MailAccount } from "@aven/contracts";
import { CommandPalette, type CommandPaletteGroup, type CommandPaletteItem } from "@monorise-team/ui";
import {
  FolderInput,
  FolderPlus,
  Inbox,
  Keyboard,
  Mails,
  Newspaper,
  Palette,
  Paperclip,
  PenSquare,
  Printer,
  RefreshCw,
  Search,
  Settings,
  Users,
} from "lucide-react";
import type { MessageActions } from "../lib/message-actions.js";
import { FIXED_SHORTCUTS, type ShortcutActionId, type ShortcutKeys } from "../lib/shortcuts.js";
import {
  APPEARANCE_SECTION,
  MAIL_SECTION,
  MAILBOXES_SECTION,
  openHash,
  SHORTCUTS_SECTION,
  VIEW_HASHES,
} from "../lib/views.js";
import { FOLDER_ICONS } from "./FolderIcon.js";
import { messageEntries, type WriteActions } from "./MessageMenu.js";

export interface MailCommandsProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accounts: readonly MailAccount[];
  accountId: string | null;
  /** Otwarte są „Wszystkie skrzynki”: bez folderów, a szukanie obejmuje każdą skrzynkę. */
  all: boolean;
  folder: string;
  folders: readonly Folder[];
  /** Foldery skrzynki, z której są `threads`; puste, gdy są z kilku skrzynek. */
  threadFolders: readonly Folder[];
  /** Zaznaczone albo otwarta rozmowa; puste w „Ustawieniach”, gdzie poczty nie widać. */
  threads: readonly Thread[];
  hasChecked?: boolean;
  actions: MessageActions;
  write?: WriteActions;
  shortcuts: ShortcutKeys;
  /** Drukowanie otwartej wiadomości (brak w aplikacji na komputer i gdy nie ma otwartej wiadomości). */
  onPrint?: () => void;
  /** Brak, gdy rola nie pozwala wysyłać wiadomości. */
  onCompose?: () => void;
  onSearch: (query?: string) => void;
  onRefresh: () => void;
  onNewFolder: () => void;
  onOpenFolder: (path: string) => void;
  onOpenAccount: (id: string) => void;
  /** Brak, gdy skrzynka jest jedna. */
  onOpenAll?: () => void;
  onShowShortcuts: () => void;
}

/** Tekst bez wielkości liter i polskich znaków, tak samo jak porównuje go paleta. */
const fold = (text: string): string =>
  text
    .replace(/[łŁ]/g, "l")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

const matches = ({ label, keywords = [] }: CommandPaletteItem, text: string): boolean =>
  fold([label, ...keywords].join(" ")).includes(fold(text.trim()));

/** Paleta pod Ctrl albo ⌘ i K: te same działania co w menu, foldery, skrzynki i ustawienia w jednym miejscu. */
export function MailCommands({ open, onOpenChange, ...props }: MailCommandsProps) {
  const { all, folder, folders, onSearch } = props;
  const current = all ? undefined : folders.find(({ path }) => path === folder);
  const groups = open ? commandGroups(props) : [];
  return (
    <CommandPalette
      open={open}
      onOpenChange={onOpenChange}
      groups={groups}
      placeholder="Wpisz polecenie, folder albo szukany tekst…"
      onSearch={
        current || all
          ? (text) => {
              const query = normalizeSearch(text);
              // Wyniki szukania są w palecie pierwsze, więc Enter wybierałby je zamiast pasującego polecenia
              if (!query || groups.some(({ items }) => items.some((item) => matches(item, text)))) {
                return Promise.resolve([]);
              }
              return Promise.resolve([
                {
                  id: "search-text",
                  label: `Szukaj „${query}”`,
                  description: current ? `W folderze ${folderLabel(current)}` : "We wszystkich skrzynkach",
                  icon: <Search aria-hidden />,
                  onSelect: () => onSearch(query),
                },
              ]);
            }
          : undefined
      }
      searchResultsLabel="Wiadomości"
    />
  );
}

const FOLDER_ROLE_SHORTCUT: Partial<Record<FolderRole, ShortcutActionId>> = {
  inbox: "goInbox",
  sent: "goSent",
  drafts: "goDrafts",
  archive: "goArchive",
};

function commandGroups({
  accounts,
  accountId,
  all,
  folder,
  folders,
  threadFolders,
  threads,
  hasChecked,
  actions,
  write,
  shortcuts,
  onPrint,
  onCompose,
  onSearch,
  onRefresh,
  onNewFolder,
  onOpenFolder,
  onOpenAccount,
  onOpenAll,
  onShowShortcuts,
}: Omit<MailCommandsProps, "open" | "onOpenChange">): CommandPaletteGroup[] {
  const groups: CommandPaletteGroup[] = [];
  const add = (id: string, label: string, items: CommandPaletteItem[]) => {
    if (items.length) groups.push({ id, label, items });
  };

  const messages = threads.flatMap((thread) => thread.messages);
  if (messages.length) {
    const { opening, writing, marking, taking, removing } = messageEntries({
      threads,
      folder,
      folders: threadFolders,
      actions,
      write,
      keys: shortcuts,
    });
    const heading =
      messages.length === 1
        ? "Ta wiadomość"
        : !hasChecked && threads.length === 1
          ? "Ta rozmowa"
          : `Zaznaczone wiadomości: ${messages.length}`;
    const items: CommandPaletteItem[] = [...writing, ...marking, ...taking, ...opening, removing].map(
      ({ label, icon, shortcut, onSelect }) => ({
        id: `message-${label}`,
        label,
        icon,
        shortcut,
        onSelect,
      }),
    );
    if (!hasChecked && onPrint) {
      items.push({
        id: "message-Drukuj",
        label: "Drukuj",
        icon: <Printer aria-hidden />,
        shortcut: "mod+p",
        onSelect: onPrint,
      });
    }
    add("messages", heading, items);
  }

  const mail: CommandPaletteItem[] = [];
  if (onCompose) {
    mail.push({
      id: "compose",
      label: "Nowa wiadomość",
      icon: <PenSquare aria-hidden />,
      shortcut: shortcuts.compose || undefined,
      keywords: ["napisz", "mail"],
      onSelect: onCompose,
    });
  }
  if (all || folders.length) {
    mail.push(
      {
        id: "search",
        label: all ? ALL_MAILBOXES_SEARCH : "Szukaj w folderze",
        icon: <Search aria-hidden />,
        shortcut: shortcuts.search || undefined,
        onSelect: () => onSearch(),
      },
      {
        id: "refresh",
        label: "Sprawdź nową pocztę",
        icon: <RefreshCw aria-hidden />,
        keywords: ["odśwież"],
        onSelect: onRefresh,
      },
      {
        id: "files",
        label: FILES_LABEL,
        icon: <Paperclip aria-hidden />,
        shortcut: shortcuts.goFiles || undefined,
        keywords: ["pliki", "zdjęcia", "dokumenty"],
        onSelect: () => openHash(VIEW_HASHES.files),
      },
      {
        id: "newsletters",
        label: NEWSLETTERS_LABEL,
        icon: <Newspaper aria-hidden />,
        shortcut: shortcuts.goNewsletters || undefined,
        keywords: ["wypisz się", "subskrypcje", "reklamy"],
        onSelect: () => openHash(VIEW_HASHES.newsletters),
      },
    );
  }
  if (!all && folders.length) {
    mail.push({
      id: "new-folder",
      label: "Nowy folder",
      icon: <FolderPlus aria-hidden />,
      keywords: ["utwórz", "dodaj"],
      onSelect: onNewFolder,
    });
  }
  add("mail", "Poczta", mail);

  add(
    "folders",
    "Przejdź do folderu",
    folderNodes(all ? [] : folders).map(({ folder: { path, role }, pathLabel }) => {
      const actionId = role ? FOLDER_ROLE_SHORTCUT[role] : undefined;
      return {
        id: `folder-${path}`,
        label: pathLabel,
        icon: FOLDER_ICONS[role ?? "own"],
        shortcut: actionId ? shortcuts[actionId] || undefined : undefined,
        onSelect: () => onOpenFolder(path),
      };
    }),
  );
  if (messages.length) {
    const uids = messages.map(({ uid }) => uid);
    add(
      "move",
      "Przenieś do folderu",
      moveTargets(threadFolders, folder).map(({ folder: { path }, pathLabel }) => ({
        id: `move-${path}`,
        label: `Przenieś do: ${pathLabel}`,
        icon: <FolderInput aria-hidden />,
        onSelect: () => actions.move(uids, path),
      })),
    );
  }
  const mailboxes: CommandPaletteItem[] = accounts
    .filter(({ id }) => all || id !== accountId)
    .map(({ id, email }) => ({
      id: `account-${id}`,
      label: email,
      icon: <Users aria-hidden />,
      keywords: ["skrzynka", "konto"],
      onSelect: () => onOpenAccount(id),
    }));
  if (onOpenAll && !all) {
    mailboxes.unshift({
      id: "account-all",
      label: ALL_MAILBOXES_LABEL,
      icon: <Mails aria-hidden />,
      keywords: ["konto", "razem"],
      onSelect: onOpenAll,
    });
  }
  add("accounts", "Skrzynki", mailboxes);
  add("app", "Aplikacja", [
    {
      id: "appearance",
      label: "Wygląd",
      icon: <Palette aria-hidden />,
      shortcut: FIXED_SHORTCUTS.appearance,
      keywords: ["ustawienia", "motyw", "ciemny", "jasny"],
      onSelect: () => openHash(APPEARANCE_SECTION.href),
    },
    {
      id: "mail-settings",
      label: "Ustawienia poczty",
      icon: <Settings aria-hidden />,
      keywords: ["powiadomienia", "cofanie wysyłki"],
      onSelect: () => openHash(MAIL_SECTION.href),
    },
    {
      id: "shortcuts-settings",
      label: "Ustawienia skrótów",
      icon: <Keyboard aria-hidden />,
      keywords: ["klawisze", "ustawienia"],
      onSelect: () => openHash(SHORTCUTS_SECTION.href),
    },
    {
      id: "mailbox-settings",
      label: "Ustawienia skrzynek",
      icon: <Inbox aria-hidden />,
      onSelect: () => openHash(MAILBOXES_SECTION.href),
    },
    {
      id: "shortcuts",
      label: "Skróty klawiszowe",
      icon: <Keyboard aria-hidden />,
      shortcut: "?",
      onSelect: onShowShortcuts,
    },
  ]);
  return groups;
}
