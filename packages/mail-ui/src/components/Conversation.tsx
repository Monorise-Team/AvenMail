"use client";

import { ApiError } from "@aven/client";
import { displayName, errorMessage, folderLabel, listDate } from "@aven/client/display";
import type { Folder, Message, ThreadMessage } from "@aven/contracts";
import { Avatar, Button, cn, Menu, MenuContent, MenuItem, MenuTrigger, Skeleton } from "@monorise-team/ui";
import { useQuery } from "@tanstack/react-query";
import { Forward, Info, MoreHorizontal, Palette, Printer, RefreshCw, Reply, ReplyAll } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useMailClient } from "../lib/context.js";
import { printMessage } from "../lib/print.js";
import { threadQuery } from "../lib/thread-query.js";
import { useMessageImages, type MessageImages } from "../lib/trusted-senders.js";
import { MessageContent } from "./MessageContent.js";
import { MessageDetailsDialog } from "./MessageDetailsDialog.js";

/** Gdy zwiniętych wiadomości obok siebie jest więcej, środkowe chowamy pod przyciskiem. */
const FOLD_AFTER = 6;

export interface ConversationWriteActions {
  onReply: (uid: number, folder: string) => void;
  onReplyAll: (uid: number, folder: string) => void;
  onForward: (uid: number, folder: string) => void;
}

/** Odpowiedź bez przewijania z powrotem do paska na górze. */
function ReplyButtons({ write, uid, folder }: { write: ConversationWriteActions; uid: number; folder: string }) {
  return (
    <div className="flex flex-wrap gap-1 pt-1">
      <Button variant="ghost" size="xs" icon={<Reply />} onClick={() => write.onReply(uid, folder)}>
        Odpowiedz
      </Button>
      <Button variant="ghost" size="xs" icon={<ReplyAll />} onClick={() => write.onReplyAll(uid, folder)}>
        Odpowiedz wszystkim
      </Button>
      <Button variant="ghost" size="xs" icon={<Forward />} onClick={() => write.onForward(uid, folder)}>
        Przekaż dalej
      </Button>
    </div>
  );
}

const itemKey = (folder: string, uid: number) => `${folder}\0${uid}`;

function folderHint(folders: readonly Folder[], path: string, openedFolder: string): string | null {
  if (path === openedFolder) return null;
  const match = folders.find((item) => item.path === path);
  return match ? folderLabel(match) : path;
}

function FolderBadge({ label }: { label: string }) {
  return (
    <span className="shrink-0 rounded-row bg-bg-hover px-1.5 py-0.5 text-[11px] font-medium text-text-secondary">
      {label}
    </span>
  );
}

function CollapsedThreadRow({
  item,
  badge,
  unread,
  onExpand,
}: {
  item: ThreadMessage;
  badge: string | null;
  unread: boolean;
  onExpand: () => void;
}) {
  const sender = displayName(item.from);
  return (
    <button
      type="button"
      aria-expanded={false}
      data-thread-collapsed
      onClick={onExpand}
      className="flex w-full items-center gap-3 rounded-row border border-border-secondary bg-bg-secondary px-3 py-2.5 text-left transition-colors outline-none hover:bg-bg-hover focus-visible:ring-2 focus-visible:ring-accent"
    >
      <Avatar name={sender} seed={item.from?.address ?? "?"} size="sm" />
      {unread ? (
        <span role="img" aria-label="Nieprzeczytana" className="size-2 shrink-0 rounded-full bg-accent" />
      ) : null}
      {/* W wąskiej karcie treść idzie pod nadawcę, bo obok nie ma na nią miejsca */}
      <span className="flex min-w-0 flex-1 flex-col gap-x-3 @lg:flex-row @lg:items-center">
        <span className={cn("truncate text-sm @lg:max-w-44 @lg:shrink-0", unread ? "font-bold" : "font-medium")}>
          {sender}
        </span>
        <span
          className={cn("truncate text-xs @lg:min-w-0 @lg:flex-1", unread ? "text-text-primary" : "text-text-tertiary")}
        >
          {item.preview || item.subject || ""}
        </span>
      </span>
      {badge ? <FolderBadge label={badge} /> : null}
      <time className="shrink-0 text-xs text-text-tertiary" dateTime={item.date}>
        {listDate(item.date)}
      </time>
    </button>
  );
}

function ExpandedThreadMessage({
  accountId,
  item,
  badge,
  write,
  onMailto,
  onCollapse,
}: {
  accountId: string;
  item: ThreadMessage;
  badge: string | null;
  write?: ConversationWriteActions;
  onMailto?: (href: string) => void;
  onCollapse: () => void;
}) {
  const { client, platform } = useMailClient();
  const [originalColors, setOriginalColors] = useState(false);
  const [imagesShown, setImagesShown] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);

  const query = useQuery({
    queryKey: ["message", accountId, item.folder, item.uid],
    queryFn: () => client.mail.message(accountId, item.folder, item.uid),
    staleTime: 5 * 60_000,
    retry: (count, error) => !(error instanceof ApiError && error.code === "NOT_FOUND") && count < 1,
  });
  const images = useMessageImages(query.data, { shown: imagesShown, onShow: () => setImagesShown(true) });

  const sender = displayName(item.from);
  const folderBadge = badge ? <FolderBadge label={badge} /> : null;

  if (query.isPending) {
    return (
      <section className="flex flex-col gap-3 rounded-row border border-border-secondary p-4" aria-busy>
        <button
          type="button"
          aria-expanded
          onClick={onCollapse}
          className="flex items-center gap-3 rounded-row text-left outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <Avatar name={sender} seed={item.from?.address ?? "?"} size="lg" />
          <span className="flex min-w-0 flex-1 items-center gap-2 text-sm font-semibold">
            <span className="truncate">{sender}</span>
            {folderBadge}
          </span>
          <time className="shrink-0 text-xs text-text-tertiary" dateTime={item.date}>
            {listDate(item.date)}
          </time>
        </button>
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-4/5" />
      </section>
    );
  }

  if (query.error || !query.data) {
    return (
      <section className="flex flex-col gap-3 rounded-row border border-border-secondary p-4">
        <button
          type="button"
          aria-expanded
          onClick={onCollapse}
          className="flex items-center gap-3 rounded-row text-left outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <Avatar name={sender} seed={item.from?.address ?? "?"} size="lg" />
          <span className="flex min-w-0 flex-1 items-center gap-2 text-sm font-semibold">
            <span className="truncate">{sender}</span>
            {folderBadge}
          </span>
          <time className="shrink-0 text-xs text-text-tertiary" dateTime={item.date}>
            {listDate(item.date)}
          </time>
        </button>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-text-secondary">
          <span>{errorMessage(query.error)}</span>
          <Button variant="secondary" size="xs" icon={<RefreshCw />} onClick={() => void query.refetch()}>
            Spróbuj ponownie
          </Button>
        </div>
      </section>
    );
  }

  const loaded = query.data;
  const headerActions = (
    <Menu>
      <MenuTrigger asChild>
        <Button iconOnly variant="ghost" size="xs" aria-label="Więcej działań">
          <MoreHorizontal />
        </Button>
      </MenuTrigger>
      <MenuContent align="end">
        {loaded.html ? (
          <MenuItem icon={<Palette />} onSelect={() => setOriginalColors((current) => !current)}>
            {originalColors ? "Kolory aplikacji" : "Oryginalne kolory"}
          </MenuItem>
        ) : null}
        {platform === "web" ? (
          <MenuItem icon={<Printer />} onSelect={() => void printMessage(loaded, { remoteImages: images.visible })}>
            Drukuj
          </MenuItem>
        ) : null}
        <MenuItem icon={<Info />} onSelect={() => setDetailsOpen(true)}>
          Szczegóły wiadomości
        </MenuItem>
      </MenuContent>
    </Menu>
  );

  return (
    <section className="rounded-row border border-border-secondary p-4">
      <MessageContent
        accountId={accountId}
        folder={item.folder}
        message={loaded}
        originalColors={originalColors}
        images={images}
        onMailto={onMailto}
        folderBadge={folderBadge}
        onCollapse={onCollapse}
        headerActions={headerActions}
        footerActions={
          write && !loaded.draft ? <ReplyButtons write={write} uid={loaded.uid} folder={item.folder} /> : null
        }
      />
      {detailsOpen ? (
        <MessageDetailsDialog
          open
          onOpenChange={setDetailsOpen}
          accountId={accountId}
          folder={item.folder}
          uid={loaded.uid}
          subject={loaded.subject}
        />
      ) : null}
    </section>
  );
}

type Segment = { kind: "expanded"; item: ThreadMessage } | { kind: "collapsed"; items: ThreadMessage[] };

function groupCollapsed(items: readonly ThreadMessage[], expanded: ReadonlySet<string>): Segment[] {
  const segments: Segment[] = [];
  for (const item of items) {
    if (expanded.has(itemKey(item.folder, item.uid))) {
      segments.push({ kind: "expanded", item });
    } else {
      const last = segments.at(-1);
      if (last && last.kind === "collapsed") last.items.push(item);
      else segments.push({ kind: "collapsed", items: [item] });
    }
  }
  return segments;
}

/**
 * Wyświetla otwartą wiadomość i, gdy rozmowa ma więcej niż jedną wiadomość, pozostałe wiadomości rozmowy
 * od najstarszej do najnowszej jako zwinięte wiersze rozwijane w miejscu.
 */
export function Conversation({
  articleRef,
  accountId,
  folder,
  folders,
  message,
  originalColors,
  images,
  enabled,
  unreadUids,
  write,
  onMailto,
}: {
  articleRef: RefObject<HTMLElement | null>;
  accountId: string;
  folder: string;
  folders: readonly Folder[];
  message: Message;
  originalColors: boolean;
  images: MessageImages;
  enabled: boolean;
  /** Nieprzeczytane wiadomości rozmowy z otwartego folderu. */
  unreadUids?: readonly number[];
  write?: ConversationWriteActions;
  onMailto?: (href: string) => void;
}) {
  const { client } = useMailClient();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  // Z chwili otwarcia, bo zaraz potem cała rozmowa staje się przeczytana, a ma być widać, co jest nowe
  const [unreadAtOpen] = useState<ReadonlySet<number>>(() => new Set(unreadUids));
  const isUnread = (item: ThreadMessage) => item.folder === folder && unreadAtOpen.has(item.uid);
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(() => new Set());
  const openedRef = useRef<HTMLDivElement>(null);
  const positionedRef = useRef(false);
  const wasWithoutThreadRef = useRef(false);
  const lastVisualTopRef = useRef<number | null>(null);

  const { data: thread } = useQuery({ ...threadQuery(client, accountId, folder, message.uid), enabled });

  const items = enabled && thread && thread.length > 1 ? thread : null;
  const openedIndex = items ? items.findIndex((item) => item.folder === folder && item.uid === message.uid) : -1;
  const hasThread = openedIndex >= 0 && items !== null;
  const before = hasThread ? items.slice(0, openedIndex) : [];
  const after = hasThread ? items.slice(openedIndex + 1) : [];

  useEffect(() => {
    const article = articleRef.current;
    if (!article) return;
    const track = () => {
      if (positionedRef.current) return;
      const openedEl = openedRef.current;
      if (openedEl) {
        lastVisualTopRef.current = openedEl.getBoundingClientRect().top - article.getBoundingClientRect().top;
      }
    };
    article.addEventListener("scroll", track, { passive: true });
    return () => article.removeEventListener("scroll", track);
  }, [articleRef]);

  useLayoutEffect(() => {
    const article = articleRef.current;
    const openedEl = openedRef.current;
    if (!article || !openedEl) return;

    if (!hasThread) {
      wasWithoutThreadRef.current = true;
      lastVisualTopRef.current = openedEl.getBoundingClientRect().top - article.getBoundingClientRect().top;
      return;
    }

    if (positionedRef.current) return;
    positionedRef.current = true;

    const currentVisualTop = openedEl.getBoundingClientRect().top - article.getBoundingClientRect().top;
    if (wasWithoutThreadRef.current && lastVisualTopRef.current !== null) {
      // Rozmowa doszła po otwarciu: kompensujemy przewinięcie, żeby tekst nie przeskoczył na ekranie
      const delta = currentVisualTop - lastVisualTopRef.current;
      if (delta !== 0) article.scrollTop += delta;
      return;
    }

    if (before.length > 0) {
      const openedTop = currentVisualTop + article.scrollTop;
      const rowHeight = article.querySelector<HTMLElement>("[data-thread-collapsed]")?.offsetHeight || 48;
      if (openedTop - article.scrollTop > rowHeight) {
        article.scrollTop = Math.max(0, openedTop - rowHeight);
      }
    }
  }, [articleRef, hasThread, before.length]);

  const toggle = (key: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const reveal = (runKey: string) => {
    setRevealed((current) => new Set([...current, runKey]));
  };

  const renderItem = (item: ThreadMessage) => {
    const key = itemKey(item.folder, item.uid);
    const badge = folderHint(folders, item.folder, folder);
    return expanded.has(key) ? (
      <ExpandedThreadMessage
        key={key}
        accountId={accountId}
        item={item}
        badge={badge}
        write={write}
        onMailto={onMailto}
        onCollapse={() => toggle(key)}
      />
    ) : (
      <CollapsedThreadRow key={key} item={item} badge={badge} unread={isUnread(item)} onExpand={() => toggle(key)} />
    );
  };

  const renderList = (list: readonly ThreadMessage[], prefix: string) =>
    groupCollapsed(list, expanded).flatMap((segment) => {
      if (segment.kind === "expanded") return [renderItem(segment.item)];
      const run = segment.items;
      const runKey = `${prefix}:${itemKey(run[0]!.folder, run[0]!.uid)}`;
      if (run.length <= FOLD_AFTER || revealed.has(runKey) || run.slice(1, -2).some(isUnread)) {
        return run.map(renderItem);
      }
      const hiddenCount = run.length - 3;
      return [
        renderItem(run[0]!),
        <Button
          key={`more-${runKey}`}
          variant="ghost"
          size="sm"
          className="self-start text-text-secondary"
          onClick={() => reveal(runKey)}
        >
          Pokaż starsze ({hiddenCount})
        </Button>,
        renderItem(run[run.length - 2]!),
        renderItem(run[run.length - 1]!),
      ];
    });

  return (
    <div className="@container flex flex-col gap-2">
      {before.length > 0 ? renderList(before, "before") : null}
      <div ref={openedRef} className={hasThread ? "rounded-row border border-border-secondary p-4" : undefined}>
        <MessageContent
          accountId={accountId}
          folder={folder}
          message={message}
          originalColors={originalColors}
          images={images}
          onMailto={onMailto}
          footerActions={
            write && !message.draft ? <ReplyButtons write={write} uid={message.uid} folder={folder} /> : null
          }
        />
      </div>
      {after.length > 0 ? renderList(after, "after") : null}
    </div>
  );
}
