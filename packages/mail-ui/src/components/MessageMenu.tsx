"use client";

import { folderLabel, moveTargets } from "@aven/client/display";
import type { Folder, MessageSummary } from "@aven/contracts";
import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
} from "@monorise-team/ui";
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
  Star,
  StarOff,
  Trash2,
} from "lucide-react";
import { Fragment, type ReactNode } from "react";
import type { MessageActions } from "../lib/message-actions.js";
import { FOLDER_ICONS } from "./FolderIcon.js";

/** Te same działania w menu pod prawym przyciskiem i w menu rozwijanym. */
const KITS = {
  context: {
    Item: ContextMenuItem,
    Separator: ContextMenuSeparator,
    Sub: ContextMenuSub,
    SubTrigger: ContextMenuSubTrigger,
    SubContent: ContextMenuSubContent,
  },
  dropdown: {
    Item: MenuItem,
    Separator: MenuSeparator,
    Sub: MenuSub,
    SubTrigger: MenuSubTrigger,
    SubContent: MenuSubContent,
  },
};

interface Entry {
  label: string;
  icon: ReactNode;
  shortcut?: string;
  danger?: boolean;
  onSelect: () => void;
}

/** Działania, które otwierają okno pisania; tylko dla jednej wiadomości. */
export interface WriteActions {
  onReply: (uid: number) => void;
  onReplyAll: (uid: number) => void;
  onForward: (uid: number) => void;
  onContinueDraft: (uid: number) => void;
}

export interface MessageMenuItemsProps {
  kind: "context" | "dropdown";
  /** Wiadomości, których dotyczy menu. */
  messages: readonly MessageSummary[];
  folder: string;
  folders: readonly Folder[];
  actions: MessageActions;
  /** Brak, gdy rola nie pozwala wysyłać wiadomości. */
  write?: WriteActions;
}

/** Foldery, do których można przenieść wiadomości, jako pozycje menu. */
export function MoveMenuItems({
  kind,
  folder,
  folders,
  onMove,
}: Pick<MessageMenuItemsProps, "kind" | "folder" | "folders"> & { onMove: (to: string) => void }) {
  const { Item } = KITS[kind];
  return moveTargets(folders, folder).map((target) => (
    <Item key={target.path} icon={FOLDER_ICONS[target.role ?? "own"]} onSelect={() => onMove(target.path)}>
      {folderLabel(target)}
    </Item>
  ));
}

export function MessageMenuItems({ kind, messages, folder, folders, actions, write }: MessageMenuItemsProps) {
  const { Item, Separator, Sub, SubTrigger, SubContent } = KITS[kind];
  const uids = messages.map(({ uid }) => uid);
  const role = folders.find(({ path }) => path === folder)?.role;
  const junk = folders.find((target) => target.role === "junk");
  const only = messages.length === 1 ? messages[0] : undefined;
  const { archive } = actions;

  const writing: Entry[] = [];
  if (only && write) {
    const { uid, draft } = only;
    if (draft) {
      writing.push({ label: "Pisz dalej", icon: <Pencil />, onSelect: () => write.onContinueDraft(uid) });
    } else {
      writing.push(
        { label: "Odpowiedz", icon: <Reply />, shortcut: "R", onSelect: () => write.onReply(uid) },
        { label: "Odpowiedz wszystkim", icon: <ReplyAll />, shortcut: "A", onSelect: () => write.onReplyAll(uid) },
        { label: "Przekaż dalej", icon: <Forward />, shortcut: "F", onSelect: () => write.onForward(uid) },
      );
    }
  }

  const marking: Entry[] = [];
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
      shortcut: "U",
      onSelect: () => actions.setFlags(uids, { seen: false }),
    });
  }
  marking.push(
    messages.every(({ flagged }) => flagged)
      ? {
          label: "Usuń gwiazdkę",
          icon: <StarOff />,
          shortcut: "S",
          onSelect: () => actions.setFlags(uids, { flagged: false }),
        }
      : {
          label: "Oznacz gwiazdką",
          icon: <Star />,
          shortcut: "S",
          onSelect: () => actions.setFlags(uids, { flagged: true }),
        },
  );

  const taking: Entry[] = [];
  if (archive) {
    taking.push({ label: "Archiwizuj", icon: <Archive />, shortcut: "E", onSelect: () => archive(uids) });
  }
  if (role === "junk") {
    taking.push({ label: "To nie spam", icon: <ShieldCheck />, onSelect: () => actions.move(uids, "INBOX") });
  } else if (junk && role !== "drafts" && role !== "sent") {
    taking.push({
      label: "Oznacz jako spam",
      icon: <ShieldAlert />,
      shortcut: "!",
      onSelect: () => actions.move(uids, junk.path),
    });
  }
  const removing: Entry = {
    label: role === "trash" ? "Usuń na stałe" : "Usuń",
    icon: <Trash2 />,
    shortcut: "#",
    danger: true,
    onSelect: () => actions.remove(uids),
  };

  const item = ({ label, ...entry }: Entry) => (
    <Item key={label} {...entry}>
      {label}
    </Item>
  );
  const targets = (
    <MoveMenuItems kind={kind} folder={folder} folders={folders} onMove={(to) => actions.move(uids, to)} />
  );
  return (
    <>
      {[writing, marking].map((entries, index) =>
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
