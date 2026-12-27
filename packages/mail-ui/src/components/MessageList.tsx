"use client";

import {
  canShowStarredFirst,
  errorMessage,
  groupingLabel,
  filterEmptyState,
  LIST_FILTER_LABELS,
  LIST_FILTERS,
  LIST_GROUPINGS,
  listDate,
  listPerson,
  moveTargets,
  SEARCH_EMPTY_DESCRIPTION,
  SEARCH_EMPTY_TITLE,
  searchCountLabel,
  STARRED_FIRST_LABEL,
  threadSenders,
  type ListFilter,
  type ListGrouping,
  type Thread,
  type ThreadGroup,
} from "@aven/client/display";
import type { Folder, FolderRole } from "@aven/contracts";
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
  MenuCheckboxItem,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuTrigger,
  ResizeHandle,
  Skeleton,
  Tooltip,
  useResizablePanel,
} from "@monorise-team/ui";
import {
  Archive,
  Check,
  CheckCheck,
  ChevronDown,
  FolderInput,
  Inbox,
  ListFilter as ListFilterIcon,
  MailOpen,
  MoreHorizontal,
  Paperclip,
  RefreshCw,
  Reply,
  SearchX,
  ShieldAlert,
  Star,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { useLayoutEffect, useRef, useState, type RefObject, type SyntheticEvent } from "react";
import type { MessageActions } from "../lib/message-actions.js";
import { startMessageDrag } from "../lib/message-drag.js";
import type { ReadingPane } from "../lib/preferences.js";
import { shortcutHint, type ShortcutKeys } from "../lib/shortcuts.js";
import { MessageMenuItems, MoveMenuItems, type WriteActions } from "./MessageMenu.js";
import { SearchHints } from "./SearchHints.js";

export interface MessageListProps {
  folder: string;
  folderName: string;
  folderRole: FolderRole | null | undefined;
  /** Foldery skrzynki tych wiadomości; puste, gdy są z kilku skrzynek. */
  foldersOf: (threads: readonly Thread[]) => readonly Folder[];
  /** Skrzynka wiersza; tylko na wspólnej liście kilku skrzynek. */
  mailboxOf?: (row: number) => { name: string; email: string } | undefined;
  /** Skrzynki, których wiadomości nie udało się pobrać. */
  failed: readonly { email: string; error: string }[];
  searchPlaceholder: string;
  allowRead: boolean;
  readingPane: ReadingPane;
  filter: ListFilter;
  grouping: ListGrouping;
  starredFirst: boolean;
  groups: readonly ThreadGroup[];
  collapsed: ReadonlySet<string>;
  activeSearch: string | null;
  searchInput: string;
  searchRef: RefObject<HTMLInputElement | null>;
  hidden: boolean;
  selectedUid: number | null;
  /** Zaznaczone wiadomości, na których można zrobić coś naraz. */
  checked: ReadonlySet<number>;
  threads: readonly Thread[];
  total: number | undefined;
  isPending: boolean;
  isFetching: boolean;
  error: unknown;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  onFilterChange: (filter: ListFilter) => void;
  onGroupingChange: (grouping: ListGrouping) => void;
  onStarredFirstChange: (starredFirst: boolean) => void;
  onToggleGroup: (id: string) => void;
  onSearchInputChange: (value: string) => void;
  onSearchSubmit: () => void;
  onSearchClear: () => void;
  actions: MessageActions;
  /** Brak, gdy rola nie pozwala wysyłać wiadomości. */
  write?: WriteActions;
  shortcuts: ShortcutKeys;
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
  threads,
  checkedCount,
  folder,
  folders,
  actions,
  write,
  shortcuts,
  moving,
  onMovingChange,
  onCheckAll,
  onUncheckAll,
}: Pick<
  MessageListProps,
  "threads" | "folder" | "actions" | "write" | "shortcuts" | "moving" | "onMovingChange" | "onCheckAll" | "onUncheckAll"
> & { checkedCount: number; folders: readonly Folder[] }) {
  const uids = threads.flatMap((thread) => thread.messages.map(({ uid }) => uid));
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
          Zaznaczone: {checkedCount}
        </span>
      </div>
      <div className="flex shrink-0 items-center" role="toolbar" aria-label="Działania na zaznaczonych">
        {archive ? (
          <Tooltip content="Archiwizuj" shortcut={shortcutHint(shortcuts.archive)}>
            <Button iconOnly variant="ghost" aria-label="Archiwizuj zaznaczone" onClick={() => archive(uids)}>
              <Archive />
            </Button>
          </Tooltip>
        ) : null}
        {moveTargets(folders, folder).length ? (
          <Menu open={moving} onOpenChange={onMovingChange}>
            <Tooltip content="Przenieś do folderu" shortcut={shortcutHint(shortcuts.move)}>
              <MenuTrigger asChild>
                <Button iconOnly variant="ghost" aria-label="Przenieś zaznaczone do folderu">
                  <FolderInput />
                </Button>
              </MenuTrigger>
            </Tooltip>
            <MenuContent align="end" className="max-h-80 overflow-y-auto">
              <MoveMenuItems
                kind="dropdown"
                folder={folder}
                folders={folders}
                onMove={(to) => actions.move(uids, to)}
              />
            </MenuContent>
          </Menu>
        ) : null}
        <Tooltip content="Usuń" shortcut={shortcutHint(shortcuts.remove)}>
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
              threads={threads}
              folder={folder}
              folders={folders}
              actions={actions}
              write={write}
              keys={shortcuts}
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
  folderRole,
  foldersOf,
  mailboxOf,
  failed,
  searchPlaceholder,
  allowRead,
  readingPane,
  filter,
  grouping,
  starredFirst,
  groups,
  collapsed,
  activeSearch,
  searchInput,
  searchRef,
  hidden,
  selectedUid,
  checked,
  threads,
  total,
  isPending,
  isFetching,
  error,
  hasNextPage,
  isFetchingNextPage,
  onFilterChange,
  onGroupingChange,
  onStarredFirstChange,
  onToggleGroup,
  onSearchInputChange,
  onSearchSubmit,
  onSearchClear,
  actions,
  write,
  shortcuts,
  moving,
  onMovingChange,
  onSelect,
  onCheck,
  onCheckAll,
  onUncheckAll,
  onRefresh,
  onLoadMore,
}: MessageListProps) {
  const checkedThreads = threads.filter((thread) => thread.messages.some(({ uid }) => checked.has(uid)));
  const checkedCount = threads.reduce(
    (sum, thread) => sum + thread.messages.filter(({ uid }) => checked.has(uid)).length,
    0,
  );
  /** Wiersz, na którym otwarto menu. Zaznaczony oznacza wszystkie zaznaczone, a inny tylko siebie. */
  const [menuUid, setMenuUid] = useState<number | null>(null);
  const menuTarget = threads.find((thread) => thread.latest.uid === menuUid);
  const menuThreads =
    menuTarget && menuTarget.messages.some(({ uid }) => checked.has(uid))
      ? checkedThreads
      : menuTarget
        ? [menuTarget]
        : [];
  const pointAt = (event: SyntheticEvent) => setMenuUid(messageAt(event.target));
  const horizontal = useResizablePanel({
    defaultSize: 384,
    minSize: 260,
    maxSize: 720,
    storageKey: "avenmail.list-width",
  });
  const vertical = useResizablePanel({
    orientation: "vertical",
    defaultSize: 320,
    minSize: 180,
    maxSize: 640,
    storageKey: "avenmail.list-height",
  });
  const panel = readingPane === "bottom" ? vertical : readingPane === "right" ? horizontal : null;
  const listRef = useRef<HTMLDivElement>(null);
  const savedScroll = useRef({ folder, top: 0 });
  const wasHidden = useRef(hidden);
  // W trybie bez okienka czytania lista chowa się przez display: none, więc po powrocie odtwarzamy miejsce przewinięcia
  useLayoutEffect(() => {
    if (wasHidden.current && !hidden && listRef.current && readingPane === "hidden") {
      listRef.current.scrollTop = savedScroll.current.folder === folder ? savedScroll.current.top : 0;
    }
    wasHidden.current = hidden;
  }, [folder, hidden, readingPane]);

  const viewLabel = filter === "all" ? "Widok listy" : `Widok listy: ${LIST_FILTER_LABELS[filter]}`;
  const hasGroupHeaders = allowRead && !isPending && !error && groups.some((group) => group.title !== "");
  const filterEmpty = filter === "all" ? null : filterEmptyState(filter);
  const filterEmptyIcon = filter === "starred" ? <Star /> : filter === "attachments" ? <Paperclip /> : <MailOpen />;

  const renderRow = (thread: Thread) => {
    const item = thread.latest;
    const count = thread.messages.length;
    const person = listPerson(item, folderRole);
    const mailbox = mailboxOf?.(item.uid);
    const isChecked = thread.messages.every(({ uid }) => checked.has(uid));
    const anyCheckedInRow = thread.messages.some(({ uid }) => checked.has(uid));
    const hasUnread = thread.messages.some((entry) => !entry.seen);
    const hasFiles = thread.messages.some((entry) => entry.hasAttachments);
    const hasStar = thread.messages.some((entry) => entry.flagged);
    const dragUids = anyCheckedInRow
      ? checkedThreads.flatMap((entry) => entry.messages.map(({ uid }) => uid))
      : thread.messages.map(({ uid }) => uid);
    return (
      <div
        role="listitem"
        key={item.uid}
        data-uid={item.uid}
        className="group relative"
        // Foldery, na które można upuścić wiadomość, widać tylko przy jednej skrzynce
        draggable={!mailboxOf}
        onDragStart={(event) => startMessageDrag(event, { folder, uids: dragUids })}
      >
        <ListItem
          leading={
            <Avatar
              name={person.name}
              seed={person.address}
              className={cn("transition-opacity", checkedThreads.length ? "opacity-0" : "group-hover:opacity-0")}
            />
          }
          title={threadSenders(thread, folderRole)}
          meta={
            <span className="flex items-baseline gap-1 [&_svg]:size-3.5 [&_svg]:self-center">
              {count > 1 ? (
                <span
                  className="rounded-row border border-border-primary bg-bg-secondary px-1.5 text-[11px] font-semibold text-text-primary"
                  aria-label={searchCountLabel(count)}
                >
                  {count}
                </span>
              ) : null}
              {item.answered ? <Reply aria-label="Odpowiedziano" /> : null}
              {hasFiles ? <Paperclip aria-label="Ma załączniki" /> : null}
              {hasStar ? <Star aria-label="Z gwiazdką" className="fill-warning text-warning" /> : null}
              {listDate(item.date)}
            </span>
          }
          subtitle={
            mailbox ? (
              <span className="flex items-baseline gap-2">
                <span className="min-w-0 flex-1 truncate">{item.subject || "(bez tematu)"}</span>
                <span
                  title={mailbox.email}
                  className="max-w-2/5 shrink-0 truncate text-[11px] font-normal text-text-tertiary"
                >
                  <span className="sr-only">Skrzynka: </span>
                  {mailbox.name}
                </span>
              </span>
            ) : (
              item.subject || "(bez tematu)"
            )
          }
          preview={item.preview}
          unread={hasUnread}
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
            !isChecked && checkedThreads.length === 0 && "opacity-0 group-hover:opacity-100",
          )}
          onClick={(event) => onCheck(item.uid, event.shiftKey)}
        >
          <Check className="size-4" aria-hidden />
        </button>
      </div>
    );
  };

  return (
    <>
      <Card
        ref={panel?.panelRef}
        surface="middle"
        style={panel?.panelStyle}
        className={cn(
          "flex flex-col max-[900px]:h-auto max-[900px]:w-auto max-[900px]:min-h-0 max-[900px]:min-w-0 max-[900px]:flex-1",
          // Zwęża się albo obniża, gdy w oknie brakuje miejsca na czytelną kartę z treścią
          readingPane === "right" && "w-(--mr-panel-size) min-w-40",
          readingPane === "bottom" && "h-(--mr-panel-size) min-h-40 min-w-0 shrink",
          readingPane === "hidden" && "min-w-0 flex-1",
          hidden && (readingPane === "hidden" ? "hidden" : "max-[900px]:hidden"),
        )}
      >
        {checkedThreads.length ? (
          <CheckedBar
            threads={checkedThreads}
            checkedCount={checkedCount}
            folder={folder}
            folders={foldersOf(checkedThreads)}
            actions={actions}
            write={write}
            shortcuts={shortcuts}
            moving={moving}
            onMovingChange={onMovingChange}
            onCheckAll={onCheckAll}
            onUncheckAll={onUncheckAll}
          />
        ) : (
          <CardHeader className="justify-between">
            <span className="truncate text-sm font-semibold">{folderName}</span>
            {allowRead ? (
              <div className="flex shrink-0 items-center gap-0.5">
                <Menu>
                  <Tooltip content={viewLabel}>
                    <MenuTrigger asChild>
                      <Button
                        iconOnly
                        variant="ghost"
                        aria-label={viewLabel}
                        className={
                          filter !== "all"
                            ? "bg-bg-selected text-accent-strong hover:bg-bg-selected hover:text-accent-strong"
                            : undefined
                        }
                      >
                        <ListFilterIcon />
                      </Button>
                    </MenuTrigger>
                  </Tooltip>
                  <MenuContent align="end" className="w-52">
                    <MenuLabel>Pokaż</MenuLabel>
                    {LIST_FILTERS.map((item) => (
                      <MenuCheckboxItem key={item} checked={filter === item} onSelect={() => onFilterChange(item)}>
                        {LIST_FILTER_LABELS[item]}
                      </MenuCheckboxItem>
                    ))}
                    <MenuSeparator />
                    <MenuLabel>Grupuj</MenuLabel>
                    {LIST_GROUPINGS.map((item) => (
                      <MenuCheckboxItem key={item} checked={grouping === item} onSelect={() => onGroupingChange(item)}>
                        {groupingLabel(item, folderRole)}
                      </MenuCheckboxItem>
                    ))}
                    {canShowStarredFirst(folderRole) ? (
                      <>
                        <MenuSeparator />
                        <MenuCheckboxItem checked={starredFirst} onSelect={() => onStarredFirstChange(!starredFirst)}>
                          {STARRED_FIRST_LABEL}
                        </MenuCheckboxItem>
                      </>
                    ) : null}
                  </MenuContent>
                </Menu>
                <Button iconOnly variant="ghost" aria-label="Odśwież" onClick={onRefresh} disabled={isFetching}>
                  <RefreshCw className={isFetching ? "animate-spin" : undefined} />
                </Button>
              </div>
            ) : null}
          </CardHeader>
        )}
        {allowRead ? (
          <div className="border-b border-border-secondary px-3 py-2">
            <SearchHints
              inputRef={searchRef}
              value={searchInput}
              placeholder={searchPlaceholder}
              shortcut={shortcutHint(shortcuts.search)}
              onChange={(next) => {
                onSearchInputChange(next);
                if (next.trim() === "") onSearchClear();
              }}
              onSubmit={onSearchSubmit}
              onClear={onSearchClear}
            />
          </div>
        ) : null}
        {failed.map(({ email, error: reason }) => (
          <p key={email} role="status" className="flex items-start gap-2 px-4 pt-2 text-xs text-text-secondary">
            <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0 text-warning" />
            <span className="min-w-0">{`Bez wiadomości ze skrzynki ${email}. ${reason}`}</span>
          </p>
        ))}
        {!isPending && !error && (filter !== "all" || activeSearch) ? (
          filter !== "all" ? (
            <div className="flex items-center justify-between gap-2 px-4 pt-2 pb-1 text-xs text-text-secondary">
              <span role="status" className="truncate">
                {`${LIST_FILTER_LABELS[filter]}: ${searchCountLabel(total ?? 0)}`}
              </span>
              <Button
                variant="ghost"
                size="xs"
                className="shrink-0 text-accent-strong hover:text-accent-strong"
                onClick={() => onFilterChange("all")}
              >
                Pokaż wszystkie
              </Button>
            </div>
          ) : (
            <p role="status" className={threads.length > 0 ? "px-4 pt-2 text-xs text-text-secondary" : "sr-only"}>
              {searchCountLabel(total ?? 0)}
            </p>
          )
        ) : null}
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <div
              ref={listRef}
              className={cn(
                "flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-2",
                !hasGroupHeaders && "pt-2",
              )}
              role="list"
              aria-label="Wiadomości"
              onScroll={(event) => {
                if (event.currentTarget.scrollTop > 0 || !hidden) {
                  savedScroll.current = { folder, top: event.currentTarget.scrollTop };
                }
              }}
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
              ) : threads.length === 0 ? (
                activeSearch ? (
                  <EmptyState icon={<SearchX />} title={SEARCH_EMPTY_TITLE} description={SEARCH_EMPTY_DESCRIPTION} />
                ) : filterEmpty ? (
                  <EmptyState icon={filterEmptyIcon} title={filterEmpty.title} description={filterEmpty.description} />
                ) : (
                  <EmptyState icon={<Inbox />} title="Pusto" description="W tym folderze nie ma wiadomości." />
                )
              ) : (
                <>
                  {groups.map((group) => {
                    if (group.title === "") return group.threads.map(renderRow);
                    const isCollapsed = collapsed.has(group.id);
                    const first = group.threads[0];
                    const person =
                      grouping === "sender" && group.id.startsWith("sender:") && first
                        ? listPerson(first.latest, folderRole)
                        : null;
                    return (
                      <div key={group.id} role="group" aria-label={group.title} className="flex flex-col gap-0.5">
                        <button
                          type="button"
                          aria-expanded={!isCollapsed}
                          onClick={() => onToggleGroup(group.id)}
                          // Bez przyklejania: przyklejony nagłówek potrzebuje tła, a to daje jasny pas na szklanej karcie
                          className="-mx-2 flex items-center gap-2 px-4 py-1.5 text-left text-xs font-semibold text-text-secondary outline-none hover:text-text-primary focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset"
                        >
                          <ChevronDown
                            aria-hidden
                            className={cn(
                              "size-3.5 shrink-0 text-text-tertiary transition-transform",
                              isCollapsed && "-rotate-90",
                            )}
                          />
                          {person ? (
                            <span aria-hidden className="inline-flex shrink-0">
                              <Avatar
                                name={person.name}
                                seed={person.address}
                                size="sm"
                                className="size-5 text-[9px]"
                              />
                            </span>
                          ) : null}
                          <span className="min-w-0 flex-1 truncate">{group.title}</span>
                          {group.unread > 0 ? (
                            <span
                              aria-label={`nieprzeczytane: ${group.unread}`}
                              className="shrink-0 tabular-nums text-[11px] font-medium text-text-tertiary"
                            >
                              {group.unread}
                            </span>
                          ) : null}
                        </button>
                        {isCollapsed ? null : group.threads.map(renderRow)}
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
          {menuThreads.length ? (
            <ContextMenuContent>
              <MessageMenuItems
                kind="context"
                threads={menuThreads}
                folder={folder}
                folders={foldersOf(menuThreads)}
                actions={actions}
                write={write}
                keys={shortcuts}
              />
            </ContextMenuContent>
          ) : null}
        </ContextMenu>
      </Card>
      {panel ? (
        <ResizeHandle
          key={readingPane}
          {...panel.handleProps}
          label={readingPane === "bottom" ? "Wysokość listy wiadomości" : "Szerokość listy wiadomości"}
          className="max-[900px]:hidden"
        />
      ) : null}
    </>
  );
}
