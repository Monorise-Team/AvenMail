"use client";

import { mayHaveThread, type Thread } from "@aven/client/display";
import type { Folder, Message } from "@aven/contracts";
import {
  Button,
  Card,
  CardHeader,
  cn,
  EmptyState,
  formatShortcut,
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
  Separator,
  Skeleton,
  Toolbar,
  Tooltip,
} from "@monorise-team/ui";
import {
  Archive,
  ArrowLeft,
  FolderInput,
  Forward,
  Info,
  Mail,
  MailOpen,
  MoreHorizontal,
  Palette,
  Pencil,
  Printer,
  Reply,
  ReplyAll,
  SquareArrowOutUpRight,
  Star,
  Trash2,
} from "lucide-react";
import { useRef, useState, type Ref } from "react";
import type { DefaultReply, ReadingPane } from "../lib/preferences.js";
import { shortcutHint, type ShortcutKeys } from "../lib/shortcuts.js";
import { Conversation, type ConversationWriteActions } from "./Conversation.js";
import { MessageDetailsDialog } from "./MessageDetailsDialog.js";
import { MoveMenuItems, OPEN_WINDOW_LABEL } from "./MessageMenu.js";

/** Szersza lista nie ściska treści poniżej wygodnej szerokości; w wąskim oknie karta zajmuje całe miejsce. */
const CARD_BY_PANE: Record<ReadingPane, string> = {
  right: "flex min-w-70 flex-1 flex-col max-[900px]:min-w-0 min-[1100px]:min-w-90",
  bottom: "flex min-w-0 flex-1 flex-col min-[901px]:min-h-60",
  hidden: "flex min-w-0 flex-1 flex-col",
};

/** W wąskim oknie rzadsze działania są w menu „Więcej”, żeby pasek się zmieścił. */
const WIDE = "max-[520px]:hidden";
const NARROW = "min-[521px]:hidden";

export interface ReaderActions {
  /** Zamyka wiadomość; w wąskim oknie i przy wyłączonym okienku czytania to powrót do listy. Brak, gdy listy nie ma. */
  onBack?: () => void;
  onContinueDraft?: () => void;
  onReply: () => void;
  onReplyAll: () => void;
  onForward: () => void;
  onToggleFlag: () => void;
  onToggleSeen: () => void;
  /** Brak, gdy z otwartego folderu nie ma dokąd archiwizować. */
  onArchive?: () => void;
  onMove: (to: string) => void;
  /** Otwarte menu z folderami. */
  moving: boolean;
  onMovingChange: (open: boolean) => void;
  onDelete: () => void;
  /** Brak w aplikacji na komputer i w samym osobnym oknie. */
  onOpenWindow?: () => void;
  /** Brak w aplikacji na komputer (WKWebView nie drukuje podramki). */
  onPrint?: () => void;
  /** Kliknięty w treści link `mailto:`; brak, gdy rola nie pozwala wysyłać wiadomości. */
  onMailto?: (href: string) => void;
}

/** Karta wiadomości. W wąskim oknie i przy wyłączonym okienku czytania zajmuje miejsce listy, więc bez `open` znika. */
export function Reader({
  open,
  readingPane,
  defaultReply,
  groupThreads,
  threadGroup,
  accountId,
  folder,
  folders,
  message,
  loading,
  error,
  remoteImages,
  onShowRemoteImages,
  actions,
  write,
  shortcuts,
  composeSlot,
}: {
  open: boolean;
  readingPane: ReadingPane;
  defaultReply: DefaultReply;
  groupThreads: boolean;
  threadGroup?: Thread;
  accountId: string;
  folder: string;
  folders: readonly Folder[];
  message: Message | undefined;
  loading: boolean;
  error: string | null;
  remoteImages?: boolean;
  onShowRemoteImages?: () => void;
  actions: ReaderActions;
  write?: ConversationWriteActions;
  shortcuts: ShortcutKeys;
  /** Miejsce pod wiadomością na zaczętą odpowiedź. */
  composeSlot?: Ref<HTMLDivElement>;
}) {
  // Tylko dla tej wiadomości; następna znów pokazuje się w kolorach aplikacji
  const [originalColorsUid, setOriginalColorsUid] = useState<number | null>(null);
  const [detailsUid, setDetailsUid] = useState<number | null>(null);
  const articleRef = useRef<HTMLElement>(null);
  const card = CARD_BY_PANE[readingPane];
  const hideBackOnWide = readingPane !== "hidden";
  const back = actions.onBack ? (
    <Button
      iconOnly
      variant="ghost"
      aria-label="Wróć do listy"
      className={cn("self-start", hideBackOnWide && "min-[901px]:hidden")}
      onClick={actions.onBack}
    >
      <ArrowLeft />
    </Button>
  ) : null;
  if (readingPane === "hidden" && !open) return null;
  if (loading) {
    return (
      <Card surface="reading" className={cn(card, "gap-4 p-6")} aria-busy>
        {back}
        <Skeleton className="h-6 w-2/3" />
        <div className="flex items-center gap-3">
          <Skeleton className="size-10 rounded-full" />
          <Skeleton className="h-4 w-1/3" />
        </div>
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
        <Skeleton className="h-4 w-4/6" />
      </Card>
    );
  }
  if (error || !message) {
    return (
      <Card surface="reading" className={cn(card, "items-center justify-center", !open && "max-[900px]:hidden")}>
        <EmptyState
          icon={<MailOpen />}
          title={error ? "Nie udało się otworzyć wiadomości" : "Wybierz wiadomość"}
          description={
            error ??
            (shortcuts.next && shortcuts.previous
              ? `Kliknij wiadomość na liście albo użyj klawiszy ${formatShortcut(shortcuts.next)} i ${formatShortcut(shortcuts.previous)}.`
              : "Kliknij wiadomość na liście.")
          }
          action={
            open && actions.onBack ? (
              <Button
                variant="secondary"
                icon={<ArrowLeft />}
                className={hideBackOnWide ? "min-[901px]:hidden" : undefined}
                onClick={actions.onBack}
              >
                Wróć do listy
              </Button>
            ) : null
          }
        />
      </Card>
    );
  }

  const originalColors = originalColorsUid === message.uid;
  const replyAllFirst = defaultReply === "all";
  const seenLabel = message.seen ? "Oznacz jako nieprzeczytane" : "Oznacz jako przeczytane";
  const seenIcon = message.seen ? <Mail /> : <MailOpen />;
  return (
    <Card surface="reading" className={card}>
      <CardHeader className="justify-between">
        <Toolbar aria-label="Działania na wiadomości">
          {back}
          {message.draft ? (
            actions.onContinueDraft ? (
              <Button variant="primary" size="sm" icon={<Pencil />} onClick={actions.onContinueDraft}>
                Pisz dalej
              </Button>
            ) : null
          ) : (
            <>
              <Tooltip
                content={replyAllFirst ? "Odpowiedz wszystkim" : "Odpowiedz"}
                shortcut={shortcutHint(shortcuts.reply)}
              >
                <Button
                  iconOnly
                  variant="ghost"
                  aria-label={replyAllFirst ? "Odpowiedz wszystkim" : "Odpowiedz"}
                  onClick={replyAllFirst ? actions.onReplyAll : actions.onReply}
                >
                  {replyAllFirst ? <ReplyAll /> : <Reply />}
                </Button>
              </Tooltip>
              <Tooltip
                content={replyAllFirst ? "Odpowiedz" : "Odpowiedz wszystkim"}
                shortcut={replyAllFirst ? undefined : shortcutHint(shortcuts.replyAll)}
              >
                <Button
                  iconOnly
                  variant="ghost"
                  aria-label={replyAllFirst ? "Odpowiedz" : "Odpowiedz wszystkim"}
                  className={WIDE}
                  onClick={replyAllFirst ? actions.onReply : actions.onReplyAll}
                >
                  {replyAllFirst ? <Reply /> : <ReplyAll />}
                </Button>
              </Tooltip>
              <Tooltip content="Przekaż dalej" shortcut={shortcutHint(shortcuts.forward)}>
                <Button
                  iconOnly
                  variant="ghost"
                  aria-label="Przekaż dalej"
                  className={WIDE}
                  onClick={actions.onForward}
                >
                  <Forward />
                </Button>
              </Tooltip>
            </>
          )}
          <Separator vertical />
          <Tooltip
            content={message.flagged ? "Usuń gwiazdkę" : "Oznacz gwiazdką"}
            shortcut={shortcutHint(shortcuts.star)}
          >
            <Button
              iconOnly
              variant="ghost"
              aria-label={message.flagged ? "Usuń gwiazdkę" : "Oznacz gwiazdką"}
              aria-pressed={message.flagged}
              onClick={actions.onToggleFlag}
            >
              <Star className={message.flagged ? "fill-warning text-warning" : undefined} />
            </Button>
          </Tooltip>
          <Tooltip content={seenLabel} shortcut={shortcutHint(shortcuts.seen)}>
            <Button iconOnly variant="ghost" aria-label={seenLabel} className={WIDE} onClick={actions.onToggleSeen}>
              {seenIcon}
            </Button>
          </Tooltip>
          <Separator vertical />
          {actions.onArchive ? (
            <Tooltip content="Archiwizuj" shortcut={shortcutHint(shortcuts.archive)}>
              <Button iconOnly variant="ghost" aria-label="Archiwizuj" onClick={actions.onArchive}>
                <Archive />
              </Button>
            </Tooltip>
          ) : null}
          <Menu open={actions.moving} onOpenChange={actions.onMovingChange}>
            <Tooltip content="Przenieś do folderu" shortcut={shortcutHint(shortcuts.move)}>
              <MenuTrigger asChild>
                <Button iconOnly variant="ghost" aria-label="Przenieś do folderu">
                  <FolderInput />
                </Button>
              </MenuTrigger>
            </Tooltip>
            <MenuContent align="start" className="max-h-80 overflow-y-auto">
              <MoveMenuItems kind="dropdown" folder={folder} folders={folders} onMove={actions.onMove} />
            </MenuContent>
          </Menu>
          <Tooltip content="Usuń" shortcut={shortcutHint(shortcuts.remove)}>
            <Button iconOnly variant="ghost" aria-label="Usuń" onClick={actions.onDelete}>
              <Trash2 />
            </Button>
          </Tooltip>
          <Separator vertical />
          <Menu>
            <Tooltip content="Więcej">
              <MenuTrigger asChild>
                <Button iconOnly variant="ghost" aria-label="Więcej działań">
                  <MoreHorizontal />
                </Button>
              </MenuTrigger>
            </Tooltip>
            <MenuContent align="end">
              {message.draft ? null : (
                <>
                  <MenuItem
                    icon={replyAllFirst ? <Reply /> : <ReplyAll />}
                    className={NARROW}
                    onSelect={replyAllFirst ? actions.onReply : actions.onReplyAll}
                  >
                    {replyAllFirst ? "Odpowiedz" : "Odpowiedz wszystkim"}
                  </MenuItem>
                  <MenuItem icon={<Forward />} className={NARROW} onSelect={actions.onForward}>
                    Przekaż dalej
                  </MenuItem>
                </>
              )}
              <MenuItem icon={seenIcon} className={NARROW} onSelect={actions.onToggleSeen}>
                {seenLabel}
              </MenuItem>
              {actions.onOpenWindow && !message.draft ? (
                <MenuItem icon={<SquareArrowOutUpRight />} onSelect={actions.onOpenWindow}>
                  {OPEN_WINDOW_LABEL}
                </MenuItem>
              ) : null}
              {message.html ? (
                <MenuItem icon={<Palette />} onSelect={() => setOriginalColorsUid(originalColors ? null : message.uid)}>
                  {originalColors ? "Kolory aplikacji" : "Oryginalne kolory"}
                </MenuItem>
              ) : null}
              {actions.onPrint ? (
                <MenuItem icon={<Printer />} shortcut={formatShortcut("mod+p")} onSelect={actions.onPrint}>
                  Drukuj
                </MenuItem>
              ) : null}
              <MenuItem icon={<Info />} onSelect={() => setDetailsUid(message.uid)}>
                Szczegóły wiadomości
              </MenuItem>
            </MenuContent>
          </Menu>
        </Toolbar>
      </CardHeader>
      <article
        ref={articleRef}
        className="mr-enter flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-6"
        key={`${folder}\0${message.uid}`}
      >
        <h1 className="font-display text-xl font-semibold break-words">{message.subject || "(bez tematu)"}</h1>
        <Conversation
          articleRef={articleRef}
          accountId={accountId}
          folder={folder}
          folders={folders}
          message={message}
          originalColors={originalColors}
          remoteImages={remoteImages}
          onShowRemoteImages={onShowRemoteImages}
          enabled={groupThreads && mayHaveThread(message, threadGroup)}
          unreadUids={threadGroup?.messages.filter(({ seen }) => !seen).map(({ uid }) => uid)}
          write={write}
          onMailto={actions.onMailto}
        />
        <div ref={composeSlot} className="flex flex-col empty:hidden" />
      </article>
      {detailsUid === message.uid ? (
        <MessageDetailsDialog
          key={`details-${message.uid}`}
          open
          onOpenChange={(next) => {
            if (!next) setDetailsUid(null);
          }}
          accountId={accountId}
          folder={folder}
          uid={message.uid}
          subject={message.subject}
        />
      ) : null}
    </Card>
  );
}
