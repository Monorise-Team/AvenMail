"use client";

import {
  canHaveSubfolders,
  canMarkAllRead,
  emptyFolderLabel,
  flattenFolders,
  isOwnFolder,
  parentTargets,
  unreadCount,
  type FolderNode,
} from "@aven/client/display";
import type { Folder } from "@aven/contracts";
import {
  Button,
  cn,
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  Menu,
  MenuContent,
  MenuTrigger,
  SidebarItem,
  useSidebar,
} from "@monorise-team/ui";
import { CheckCheck, ChevronDown, CornerLeftUp, Ellipsis, FolderInput, FolderPlus, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { useCollapsedFolders } from "../lib/collapsed-folders.js";
import type { FolderActions } from "../lib/folder-actions.js";
import { carriesMessages, droppedMessages, type DraggedMessages } from "../lib/message-drag.js";
import { FOLDER_ICONS } from "./FolderIcon.js";
import { MENU_KITS, type MenuKind } from "./menu-kits.js";

/** Wcięcie podfolderu; tyle samo miejsca zajmuje przed ikoną strzałka zwijania. */
const INDENT = 14;

/** Co można zrobić z folderem; `null`, gdy nic, np. w pustych Wysłanych. */
function folderChoices(folders: readonly Folder[], folder: Folder) {
  const own = isOwnFolder(folders, folder);
  const subfolder = canHaveSubfolders(folder);
  const read = canMarkAllRead(folder);
  const empty = folder.total > 0 ? emptyFolderLabel(folder) : null;
  return own || subfolder || read || empty ? { own, subfolder, read, empty } : null;
}

interface FolderMenuItemsProps {
  kind: MenuKind;
  folder: Folder;
  folders: readonly Folder[];
  choices: NonNullable<ReturnType<typeof folderChoices>>;
  actions: FolderActions;
}

function FolderMenuItems({ kind, folder, folders, choices, actions }: FolderMenuItemsProps) {
  const { Item, Separator, Sub, SubTrigger, SubContent } = MENU_KITS[kind];
  const { own, subfolder, read, empty } = choices;
  const parents = own ? parentTargets(folders, folder) : [];
  return (
    <>
      {read ? (
        <Item icon={<CheckCheck />} onSelect={() => actions.markRead(folder)}>
          Oznacz wszystkie jako przeczytane
        </Item>
      ) : null}
      {subfolder ? (
        <Item icon={<FolderPlus />} onSelect={() => actions.ask({ kind: "create", parent: folder })}>
          Nowy podfolder
        </Item>
      ) : null}
      {own ? (
        <Item icon={<Pencil />} onSelect={() => actions.ask({ kind: "rename", folder })}>
          Zmień nazwę
        </Item>
      ) : null}
      {parents.length ? (
        <Sub>
          <SubTrigger icon={<FolderInput />}>Przenieś folder</SubTrigger>
          <SubContent className="max-h-80 overflow-y-auto">
            {parents.map((parent) =>
              parent ? (
                <Item
                  key={parent.folder.path}
                  icon={FOLDER_ICONS[parent.folder.role ?? "own"]}
                  onSelect={() => actions.moveTo(folder, parent.folder.path)}
                >
                  {parent.pathLabel}
                </Item>
              ) : (
                <Item key="" icon={<CornerLeftUp />} onSelect={() => actions.moveTo(folder, null)}>
                  Na najwyższy poziom
                </Item>
              ),
            )}
          </SubContent>
        </Sub>
      ) : null}
      {own ? (
        <>
          <Separator />
          <Item icon={<Trash2 />} danger onSelect={() => actions.ask({ kind: "remove", folder })}>
            Usuń folder
          </Item>
        </>
      ) : null}
      {empty ? (
        <>
          {read ? <Separator /> : null}
          <Item icon={<Trash2 />} danger onSelect={() => actions.ask({ kind: "empty", folder })}>
            {empty}
          </Item>
        </>
      ) : null}
    </>
  );
}

export interface FolderRowsProps {
  accountId: string;
  nodes: readonly FolderNode[];
  folders: readonly Folder[];
  /** Otwarty folder; `null`, gdy zamiast poczty widać „Ustawienia”. */
  open: string | null;
  /** Foldery, na które można upuścić przeciągane wiadomości. */
  dropTargets: ReadonlySet<string>;
  actions: FolderActions;
  onOpen: (path: string) => void;
  onDropMessages: (dragged: DraggedMessages, to: string) => void;
}

/** Foldery w pasku bocznym: drzewo ze zwijaniem, menu każdego folderu i upuszczanie na nie wiadomości. */
export function FolderRows({ accountId, nodes, ...row }: FolderRowsProps) {
  const { isCollapsed, toggle } = useCollapsedFolders(accountId);
  const isClosed = (node: FolderNode) => node.children.length > 0 && isCollapsed(node.folder.path);
  const hasTree = nodes.some(({ children }) => children.length > 0);
  return flattenFolders(nodes, isClosed).map((node) => (
    <FolderRow
      key={node.folder.path}
      {...row}
      node={node}
      hasTree={hasTree}
      closed={isClosed(node)}
      onToggle={() => toggle(node.folder.path)}
    />
  ));
}

interface FolderRowProps extends Omit<FolderRowsProps, "accountId" | "nodes"> {
  node: FolderNode;
  hasTree: boolean;
  closed: boolean;
  onToggle: () => void;
}

function FolderRow({
  node: { folder, label, depth, children },
  folders,
  hasTree,
  closed,
  open,
  dropTargets,
  actions,
  onToggle,
  onOpen,
  onDropMessages,
}: FolderRowProps) {
  const { collapsed: iconsOnly } = useSidebar();
  /** Osoba trzyma nad tym folderem przeciągane wiadomości. */
  const [dropping, setDropping] = useState(false);
  const { path, role } = folder;
  // Zwinięty folder liczy też nieprzeczytane z tych, których nie widać
  const unread = (closed ? flattenFolders(children) : []).reduce(
    (sum, node) => sum + unreadCount(node.folder),
    unreadCount(folder),
  );
  const choices = folderChoices(folders, folder);
  const menu = choices && { folder, folders, choices, actions };
  const canDrop = dropTargets.has(path);

  const row = (
    <div className="group/folder relative">
      <SidebarItem
        icon={FOLDER_ICONS[role ?? "own"]}
        label={label}
        count={unread || undefined}
        active={open === path}
        aria-label={unread ? `${label}, nieprzeczytane: ${unread}` : undefined}
        onClick={() => onOpen(path)}
        onKeyDown={(event) => {
          if (children.length && event.key === (closed ? "ArrowRight" : "ArrowLeft")) onToggle();
        }}
        style={iconsOnly || !hasTree ? undefined : { paddingLeft: 8 + INDENT * (depth + 1) }}
        className={cn(
          dropping && "bg-sidebar-hover ring-2 ring-accent",
          menu &&
            !iconsOnly &&
            "group-hover/folder:pr-8 group-has-[:focus-visible]/folder:pr-8 group-has-[[data-state=open]]/folder:pr-8 pointer-coarse:pr-8",
        )}
        onDragOver={(event) => {
          if (!canDrop || !carriesMessages(event)) return;
          event.preventDefault();
          setDropping(true);
        }}
        onDragLeave={() => setDropping(false)}
        onDrop={(event) => {
          setDropping(false);
          const dragged = droppedMessages(event);
          if (!dragged || !canDrop) return;
          event.preventDefault();
          onDropMessages(dragged, path);
        }}
      />
      {children.length && !iconsOnly ? (
        <button
          type="button"
          aria-expanded={!closed}
          aria-label={closed ? `Rozwiń folder ${label}` : `Zwiń folder ${label}`}
          onClick={onToggle}
          style={{ left: 4 + INDENT * depth }}
          className="mr-press absolute top-1.5 flex size-5 items-center justify-center rounded-control text-text-tertiary outline-none hover:text-text-primary focus-visible:ring-2 focus-visible:ring-accent"
        >
          <ChevronDown aria-hidden className={cn("size-3.5 transition-transform", closed && "-rotate-90")} />
        </button>
      ) : null}
      {menu && !iconsOnly ? (
        <Menu>
          <MenuTrigger asChild>
            <Button
              iconOnly
              size="xs"
              variant="ghost"
              aria-label={`Działania na folderze ${label}`}
              className="absolute top-1 right-1 opacity-0 group-hover/folder:opacity-100 group-has-[:focus-visible]/folder:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100"
            >
              <Ellipsis aria-hidden />
            </Button>
          </MenuTrigger>
          <MenuContent align="start">
            <FolderMenuItems kind="dropdown" {...menu} />
          </MenuContent>
        </Menu>
      ) : null}
    </div>
  );
  if (!menu) return row;
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{row}</ContextMenuTrigger>
      <ContextMenuContent>
        <FolderMenuItems kind="context" {...menu} />
      </ContextMenuContent>
    </ContextMenu>
  );
}
