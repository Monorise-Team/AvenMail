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
import type { FolderRole, MessageSummary } from "@aven/contracts";
import {
  Avatar,
  Button,
  Card,
  CardHeader,
  cn,
  EmptyState,
  ListItem,
  ResizeHandle,
  SearchField,
  Skeleton,
  useResizablePanel,
} from "@monorise-team/ui";
import { Inbox, RefreshCw, SearchX, ShieldAlert } from "lucide-react";
import type { RefObject } from "react";

export interface MessageListProps {
  folderName: string;
  folderRole: FolderRole | null;
  allowRead: boolean;
  activeSearch: string | null;
  searchInput: string;
  searchRef: RefObject<HTMLInputElement | null>;
  hidden: boolean;
  selectedUid: number | null;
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
  onSelect: (uid: number) => void;
  onRefresh: () => void;
  onLoadMore: () => void;
}

/** Lista wiadomości folderu albo wyników wyszukiwania w jednej karcie. */
export function MessageList({
  folderName,
  folderRole,
  allowRead,
  activeSearch,
  searchInput,
  searchRef,
  hidden,
  selectedUid,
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
  onSelect,
  onRefresh,
  onLoadMore,
}: MessageListProps) {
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
        <CardHeader className="justify-between">
          <span className="truncate text-sm font-semibold">{folderName}</span>
          {allowRead ? (
            <Button iconOnly variant="ghost" aria-label="Odśwież" onClick={onRefresh} disabled={isFetching}>
              <RefreshCw className={isFetching ? "animate-spin" : undefined} />
            </Button>
          ) : null}
        </CardHeader>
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
        <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-2" role="list" aria-label="Wiadomości">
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
                return (
                  <div role="listitem" key={item.uid}>
                    <ListItem
                      leading={<Avatar name={person.name} seed={person.address} />}
                      title={person.title}
                      meta={listDate(item.date)}
                      subtitle={item.subject || "(bez tematu)"}
                      preview={item.preview}
                      unread={!item.seen}
                      selected={selectedUid === item.uid}
                      onClick={() => onSelect(item.uid)}
                    />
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
      </Card>
      <ResizeHandle {...handleProps} label="Szerokość listy wiadomości" className="max-[900px]:hidden" />
    </>
  );
}
