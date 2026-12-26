"use client";

import {
  errorMessage,
  listDate,
  listPerson,
  SEARCH_EMPTY_DESCRIPTION,
  SEARCH_EMPTY_TITLE,
  SEARCH_MAX_LENGTH,
  searchCountLabel,
  searchPlaceholder,
} from "@aven/client/display";
import type { Folder, MessageSummary } from "@aven/contracts";
import {
  Avatar,
  Button,
  Card,
  CardHeader,
  cn,
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  EmptyState,
  ListItem,
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  ResizeHandle,
  SearchField,
  Skeleton,
  Tooltip,
  useResizablePanel,
} from "@monorise-team/ui";
import {
  Archive,
  Check,
  CheckCheck,
  FolderInput,
  Inbox,
  MoreHorizontal,
  Paperclip,
  RefreshCw,
  Reply,
  SearchX,
  ShieldAlert,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { useState, type RefObject, type SyntheticEvent } from "react";
import type { MessageActions } from "../lib/message-actions.js";
import { startMessageDrag } from "../lib/message-drag.js";
import { MessageMenuItems, MoveMenuItems, type WriteActions } from "./MessageMenu.js";

export interface MessageListProps {
  folder: string;
  folderName: string;
  folders: readonly Folder[];
  allowRead: boolean;
  activeSearch: string | null;
  searchInput: string;
  searchRef: RefObject<HTMLInputElement | null>;
  hidden: boolean;
  selectedUid: number | null;
  /** Zaznaczone wiadomości, na których można zrobić coś naraz. */
  checked: ReadonlySet<number>;
  messages: MessageSummary[];
  total: number | undefined;
  isPending: boolean;
  isFetching: boolean;
  error: unknown;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  onSearchInputChange: (value: string) => void;
  onSearchSubmit: () => void;
  onSearchClear: () => void;
  actions: MessageActions;
  /** Brak, gdy rola nie pozwala wysyłać wiadomości. */
  write?: WriteActions;
  /** Otwarte menu z folderami dla zaznaczonych wiadomości. */
  moving: boolean;
  onMovingChange: (open: boolean) => void;
  onSelect: (uid: number) => void;
  /** Zaznacza albo odznacza jedną wiadomość, a z `range` wszystkie od ostatnio wybranej do tej. */
  onCheck: (uid: number, range?: boolean) => void;
  onCheckAll: () => void;
  onUncheckAll: () => void;
  onRefresh: () => void;
  onLoadMore: () => void;
}

/** Numer wiadomości, której wiersza dotyczy zdarzenie. */
export function messageAt(target: EventTarget | null): number | null {
  const row = target instanceof Element ? target.closest<HTMLElement>("[data-uid]") : null;
  return row ? Number(row.dataset.uid) : null;
}

/** Pasek nad listą, gdy coś jest zaznaczone: liczba, archiwum, kosz i menu z resztą działań. */
function CheckedBar({
  messages,
  folder,
  folders,
  actions,
  write,
  moving,
  onMovingChange,
  onCheckAll,
  onUncheckAll,
}: Pick<
  MessageListProps,
  "messages" | "folder" | "folders" | "actions" | "write" | "moving" | "onMovingChange" | "onCheckAll" | "onUncheckAll"
>) {
  const uids = messages.map(({ uid }) => uid);
  const { archive } = actions;
  return (
    <CardHeader className="justify-between gap-1">
      <div className="flex min-w-0 items-center gap-1">
        <Tooltip content="Odznacz wszystkie" shortcut="Esc">
          <Button iconOnly variant="ghost" aria-label="Odznacz wszystkie" onClick={onUncheckAll}>
            <X />
          </Button>
        </Tooltip>
        <span role="status" className="truncate text-sm font-semibold">
          Zaznaczone: {messages.length}
        </span>
      </div>
      <div className="flex shrink-0 items-center" role="toolbar" aria-label="Działania na zaznaczonych">
        {archive ? (
          <Tooltip content="Archiwizuj" shortcut="E">
            <Button iconOnly variant="ghost" aria-label="Archiwizuj zaznaczone" onClick={() => archive(uids)}>
              <Archive />
            </Button>
          </Tooltip>
        ) : null}
        <Menu open={moving} onOpenChange={onMovingChange}>
          <Tooltip content="Przenieś do folderu" shortcut="V">
            <MenuTrigger asChild>
              <Button iconOnly variant="ghost" aria-label="Przenieś zaznaczone do folderu">
                <FolderInput />
              </Button>
            </MenuTrigger>
          </Tooltip>
          <MenuContent align="end" className="max-h-80 overflow-y-auto">
            <MoveMenuItems kind="dropdown" folder={folder} folders={folders} onMove={(to) => actions.move(uids, to)} />
          </MenuContent>
        </Menu>
        <Tooltip content="Usuń" shortcut="#">
          <Button iconOnly variant="ghost" aria-label="Usuń zaznaczone" onClick={() => actions.remove(uids)}>
            <Trash2 />
          </Button>
        </Tooltip>
        <Menu>
          <MenuTrigger asChild>
            <Button iconOnly variant="ghost" aria-label="Więcej działań">
              <MoreHorizontal />
            </Button>
          </MenuTrigger>
          <MenuContent align="end">
            <MenuItem icon={<CheckCheck />} onSelect={onCheckAll}>
              Zaznacz wszystkie na liście
            </MenuItem>
            <MenuSeparator />
            <MessageMenuItems
              kind="dropdown"
              messages={messages}
              folder={folder}
              folders={folders}
              actions={actions}
              write={write}
            />
          </MenuContent>
        </Menu>
      </div>
    </CardHeader>
  );
}

/** Lista wiadomości folderu albo wyników wyszukiwania w jednej karcie. */
export function MessageList({
  folder,
  folderName,
  folders,
  allowRead,
  activeSearch,
  searchInput,
  searchRef,
  hidden,
  selectedUid,
  checked,
  messages,
  total,
  isPending,
  isFetching,
  error,
  hasNextPage,
  isFetchingNextPage,
  onSearchInputChange,
  onSearchSubmit,
  onSearchClear,
  actions,
  write,
  moving,
  onMovingChange,
  onSelect,
  onCheck,
  onCheckAll,
  onUncheckAll,
  onRefresh,
  onLoadMore,
}: MessageListProps) {
  const folderRole = folders.find(({ path }) => path === folder)?.role;
  const checkedMessages = messages.filter(({ uid }) => checked.has(uid));
  /** Wiersz, na którym otwarto menu. Zaznaczony oznacza wszystkie zaznaczone, a inny tylko siebie. */
  const [menuUid, setMenuUid] = useState<number | null>(null);
  const menuMessages =
    menuUid !== null && checked.has(menuUid) ? checkedMessages : messages.filter(({ uid }) => uid === menuUid);
  const pointAt = (event: SyntheticEvent) => setMenuUid(messageAt(event.target));
  const placeholder = searchPlaceholder(folderName);
  const { panelRef, panelStyle, handleProps } = useResizablePanel({
    defaultSize: 384,
    minSize: 260,
    maxSize: 720,
    storageKey: "avenmail.list-width",
  });
  return (
    <>
      <Card
        ref={panelRef}
        surface="middle"
        style={panelStyle}
        className={cn(
          // Zwęża się, gdy w oknie brakuje miejsca na czytelną kartę z treścią
          "flex w-(--mr-panel-size) min-w-40 flex-col max-[900px]:w-auto max-[900px]:min-w-0 max-[900px]:flex-1",
          hidden && "max-[900px]:hidden",
        )}
      >
        {checkedMessages.length ? (
          <CheckedBar
            messages={checkedMessages}
            folder={folder}
            folders={folders}
            actions={actions}
            write={write}
            moving={moving}
            onMovingChange={onMovingChange}
            onCheckAll={onCheckAll}
            onUncheckAll={onUncheckAll}
          />
        ) : (
          <CardHeader className="justify-between">
            <span className="truncate text-sm font-semibold">{folderName}</span>
            {allowRead ? (
              <Button iconOnly variant="ghost" aria-label="Odśwież" onClick={onRefresh} disabled={isFetching}>
                <RefreshCw className={isFetching ? "animate-spin" : undefined} />
              </Button>
            ) : null}
          </CardHeader>
        )}
        {allowRead ? (
          <div className="border-b border-border-secondary px-3 py-2">
            <SearchField
              ref={searchRef}
              value={searchInput}
              placeholder={placeholder}
              aria-label={placeholder}
              maxLength={SEARCH_MAX_LENGTH}
              shortcut="/"
              onChange={(event) => {
                const next = event.target.value;
                onSearchInputChange(next);
                if (next.trim() === "") onSearchClear();
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  onSearchSubmit();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  onSearchClear();
                }
              }}
            />
          </div>
        ) : null}
        {activeSearch && !isPending && !error ? (
          <p role="status" className={messages.length > 0 ? "px-4 pt-2 text-xs text-text-secondary" : "sr-only"}>
            {searchCountLabel(total ?? 0)}
          </p>
        ) : null}
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <div
              className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-2"
              role="list"
              aria-label="Wiadomości"
              // Na ekranie dotykowym menu otwiera przytrzymanie, bez zdarzenia `contextmenu`
              onPointerDown={pointAt}
              onContextMenu={(event) => {
                pointAt(event);
                if (messageAt(event.target) === null) event.preventDefault();
              }}
            >
              {!allowRead ? (
                <EmptyState
                  icon={<ShieldAlert />}
                  title="Brak uprawnienia do odczytu"
                  description="Twoja rola nie pozwala na przeglądanie wiadomości."
                />
              ) : isPending ? (
                Array.from({ length: 8 }, (_, i) => (
                  <div key={i} className="flex gap-3 px-3 py-2.5">
                    <Skeleton className="size-8 rounded-full" />
                    <div className="flex flex-1 flex-col gap-2">
                      <Skeleton className="h-3.5 w-1/2" />
                      <Skeleton className="h-3.5 w-5/6" />
                    </div>
                  </div>
                ))
              ) : error ? (
                <EmptyState
                  icon={<ShieldAlert />}
                  title="Nie udało się pobrać wiadomości"
                  description={errorMessage(error)}
                />
              ) : messages.length === 0 ? (
                activeSearch ? (
                  <EmptyState icon={<SearchX />} title={SEARCH_EMPTY_TITLE} description={SEARCH_EMPTY_DESCRIPTION} />
                ) : (
                  <EmptyState icon={<Inbox />} title="Pusto" description="W tym folderze nie ma wiadomości." />
                )
              ) : (
                <>
                  {messages.map((item) => {
                    const person = listPerson(item, folderRole);
                    const isChecked = checked.has(item.uid);
                    return (
                      <div
                        role="listitem"
                        key={item.uid}
                        data-uid={item.uid}
                        className="group relative"
                        draggable
                        onDragStart={(event) =>
                          startMessageDrag(event, {
                            folder,
                            uids: isChecked ? checkedMessages.map(({ uid }) => uid) : [item.uid],
                          })
                        }
                      >
                        <ListItem
                          leading={
                            <Avatar
                              name={person.name}
                              seed={person.address}
                              className={cn(
                                "transition-opacity",
                                checkedMessages.length ? "opacity-0" : "group-hover:opacity-0",
                              )}
                            />
                          }
                          title={person.title}
                          meta={
                            <span className="flex items-baseline gap-1 [&_svg]:size-3.5 [&_svg]:self-center">
                              {item.answered ? <Reply aria-label="Odpowiedziano" /> : null}
                              {item.hasAttachments ? <Paperclip aria-label="Ma załączniki" /> : null}
                              {item.flagged ? (
                                <Star aria-label="Z gwiazdką" className="fill-warning text-warning" />
                              ) : null}
                              {listDate(item.date)}
                            </span>
                          }
                          subtitle={item.subject || "(bez tematu)"}
                          preview={item.preview}
                          unread={!item.seen}
                          selected={selectedUid === item.uid}
                          className={isChecked ? "bg-bg-selected hover:bg-bg-selected" : undefined}
                          onClick={(event) => {
                            if (event.shiftKey) onCheck(item.uid, true);
                            else if (event.metaKey || event.ctrlKey) onCheck(item.uid);
                            else onSelect(item.uid);
                          }}
                        />
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={isChecked}
                          aria-label={`Zaznacz: ${item.subject || "(bez tematu)"}`}
                          // Z klawiatury zaznacza `X`; osobny przystanek Tab przy każdym wierszu tylko by przeszkadzał
                          tabIndex={-1}
                          className={cn(
                            "absolute top-[calc(var(--mr-row-py)+0.125rem)] left-[var(--mr-row-px)] flex size-8 items-center justify-center rounded-full border transition-opacity outline-none focus-visible:ring-2 focus-visible:ring-accent",
                            isChecked
                              ? "border-transparent bg-accent text-accent-fg"
                              : "border-border-primary bg-bg-tertiary text-transparent hover:text-text-secondary",
                            !isChecked && checkedMessages.length === 0 && "opacity-0 group-hover:opacity-100",
                          )}
                          onClick={(event) => onCheck(item.uid, event.shiftKey)}
                        >
                          <Check className="size-4" aria-hidden />
                        </button>
                      </div>
                    );
                  })}
                  {hasNextPage ? (
                    <Button variant="ghost" className="mx-auto my-2" onClick={onLoadMore} disabled={isFetchingNextPage}>
                      {isFetchingNextPage ? "Ładowanie…" : "Pokaż starsze"}
                    </Button>
                  ) : null}
                </>
              )}
            </div>
          </ContextMenuTrigger>
          {menuMessages.length ? (
            <ContextMenuContent>
              <MessageMenuItems
                kind="context"
                messages={menuMessages}
                folder={folder}
                folders={folders}
                actions={actions}
                write={write}
              />
            </ContextMenuContent>
          ) : null}
        </ContextMenu>
      </Card>
      <ResizeHandle {...handleProps} label="Szerokość listy wiadomości" className="max-[900px]:hidden" />
    </>
  );
}
