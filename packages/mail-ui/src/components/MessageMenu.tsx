"use client";

import { moveTargets, type Thread } from "@aven/client/display";
import type { Folder } from "@aven/contracts";
import {
  Archive,
  FolderInput,
  Forward,
  Mail,
  MailOpen,
  Pencil,
  Reply,
  ReplyAll,
  ShieldAlert,
  ShieldCheck,
  SquareArrowOutUpRight,
  Star,
  StarOff,
  Trash2,
} from "lucide-react";
import { Fragment, type ReactNode } from "react";
import type { MessageActions } from "../lib/message-actions.js";
import { shortcutHint, type ShortcutKeys } from "../lib/shortcuts.js";
import { FOLDER_ICONS } from "./FolderIcon.js";
import { MENU_KITS, type MenuKind } from "./menu-kits.js";

export const OPEN_WINDOW_LABEL = "Otwórz w osobnym oknie";

/** Jedno działanie: pozycja menu albo polecenie w palecie. */
export interface MessageEntry {
  label: string;
  icon: ReactNode;
  shortcut?: string;
  danger?: boolean;
  onSelect: () => void;
}

/** Działania z listy, które otwierają okno pisania; dla rozmowy dotyczą najnowszej wiadomości. */
export interface WriteActions {
  onReply: (row: number) => void;
  onReplyAll: (row: number) => void;
  onForward: (row: number) => void;
  onContinueDraft: (row: number) => void;
}

interface MessageEntriesProps {
  /** Wiersze listy (rozmowy albo pojedyncze wiadomości), których dotyczą działania. */
  threads: readonly Thread[];
  folder: string;
  /** Foldery skrzynki tych wiadomości; puste, gdy są z kilku skrzynek. */
  folders: readonly Folder[];
  actions: MessageActions;
  /** Brak, gdy rola nie pozwala wysyłać wiadomości. */
  write?: WriteActions;
  keys: ShortcutKeys;
}

export interface MessageMenuItemsProps extends MessageEntriesProps {
  kind: MenuKind;
}

/** Foldery, do których można przenieść wiadomości, jako pozycje menu. */
export function MoveMenuItems({
  kind,
  folder,
  folders,
  onMove,
}: Pick<MessageMenuItemsProps, "kind" | "folder" | "folders"> & { onMove: (to: string) => void }) {
  const { Item } = MENU_KITS[kind];
  return moveTargets(folders, folder).map(({ folder: { path, role }, pathLabel }) => (
    <Item key={path} icon={FOLDER_ICONS[role ?? "own"]} onSelect={() => onMove(path)}>
      {pathLabel}
    </Item>
  ));
}

/** Działania możliwe na tych wiadomościach, takie same w menu i w palecie poleceń. */
export function messageEntries({ threads, folder, folders, actions, write, keys }: MessageEntriesProps) {
  const messages = threads.flatMap((thread) => thread.messages);
  const uids = messages.map(({ uid }) => uid);
  const role = folders.find(({ path }) => path === folder)?.role;
  const junk = folders.find((target) => target.role === "junk");
  const only = threads.length === 1 ? threads[0]!.latest : undefined;
  const { archive, openWindow } = actions;

  const opening: MessageEntry[] = [];
  // Wersja robocza po każdym zapisie ma nowy numer, więc okno szybko by ją zgubiło
  if (only && !only.draft && openWindow) {
    opening.push({
      label: OPEN_WINDOW_LABEL,
      icon: <SquareArrowOutUpRight />,
      onSelect: () => openWindow(only.uid),
    });
  }

  const writing: MessageEntry[] = [];
  if (only && write) {
    const { uid, draft } = only;
    if (draft) {
      writing.push({ label: "Pisz dalej", icon: <Pencil />, onSelect: () => write.onContinueDraft(uid) });
    } else {
      writing.push(
        { label: "Odpowiedz", icon: <Reply />, shortcut: keys.reply || undefined, onSelect: () => write.onReply(uid) },
        {
          label: "Odpowiedz wszystkim",
          icon: <ReplyAll />,
          shortcut: keys.replyAll || undefined,
          onSelect: () => write.onReplyAll(uid),
        },
        {
          label: "Przekaż dalej",
          icon: <Forward />,
          shortcut: keys.forward || undefined,
          onSelect: () => write.onForward(uid),
        },
      );
    }
  }

  const marking: MessageEntry[] = [];
  if (messages.some(({ seen }) => !seen)) {
    marking.push({
      label: "Oznacz jako przeczytane",
      icon: <MailOpen />,
      onSelect: () => actions.setFlags(uids, { seen: true }),
    });
  }
  if (messages.some(({ seen }) => seen)) {
    marking.push({
      label: "Oznacz jako nieprzeczytane",
      icon: <Mail />,
      shortcut: keys.seen || undefined,
      onSelect: () => actions.setFlags(uids, { seen: false }),
    });
  }
  // Gwiazdkę dodajemy do najnowszej wiadomości rozmowy, a usuwamy ze wszystkich w tym folderze
  marking.push(
    threads.every((thread) => thread.messages.some(({ flagged }) => flagged))
      ? {
          label: "Usuń gwiazdkę",
          icon: <StarOff />,
          shortcut: keys.star || undefined,
          onSelect: () => actions.setFlags(uids, { flagged: false }),
        }
      : {
          label: "Oznacz gwiazdką",
          icon: <Star />,
          shortcut: keys.star || undefined,
          onSelect: () =>
            actions.setFlags(
              threads.map(({ latest }) => latest.uid),
              { flagged: true },
            ),
        },
  );

  const taking: MessageEntry[] = [];
  if (archive) {
    taking.push({
      label: "Archiwizuj",
      icon: <Archive />,
      shortcut: keys.archive || undefined,
      onSelect: () => archive(uids),
    });
  }
  if (role === "junk") {
    taking.push({ label: "To nie spam", icon: <ShieldCheck />, onSelect: () => actions.move(uids, "INBOX") });
  } else if (junk && role !== "drafts" && role !== "sent") {
    taking.push({
      label: "Oznacz jako spam",
      icon: <ShieldAlert />,
      shortcut: keys.junk || undefined,
      onSelect: () => actions.move(uids, junk.path),
    });
  }
  const removing: MessageEntry = {
    label: role === "trash" ? "Usuń na stałe" : "Usuń",
    icon: <Trash2 />,
    shortcut: keys.remove || undefined,
    danger: true,
    onSelect: () => actions.remove(uids),
  };
  return { opening, writing, marking, taking, removing };
}

export function MessageMenuItems({ kind, ...props }: MessageMenuItemsProps) {
  const { Item, Separator, Sub, SubTrigger, SubContent } = MENU_KITS[kind];
  const { threads, folder, folders, actions } = props;
  const uids = threads.flatMap((thread) => thread.messages.map(({ uid }) => uid));
  const { opening, writing, marking, taking, removing } = messageEntries(props);

  const item = ({ label, shortcut, ...entry }: MessageEntry) => (
    <Item key={label} {...entry} shortcut={shortcut ? shortcutHint(shortcut) : undefined}>
      {label}
    </Item>
  );
  const targets = (
    <MoveMenuItems kind={kind} folder={folder} folders={folders} onMove={(to) => actions.move(uids, to)} />
  );
  return (
    <>
      {[opening, writing, marking].map((entries, index) =>
        entries.length ? (
          <Fragment key={index}>
            {entries.map(item)}
            <Separator />
          </Fragment>
        ) : null,
      )}
      {taking.map(item)}
      {moveTargets(folders, folder).length ? (
        <Sub>
          <SubTrigger icon={<FolderInput />}>Przenieś do folderu</SubTrigger>
          <SubContent className="max-h-80 overflow-y-auto">{targets}</SubContent>
        </Sub>
      ) : null}
      <Separator />
      {item(removing)}
    </>
  );
}
