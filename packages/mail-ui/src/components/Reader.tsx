"use client";

import { displayName, formatAddresses, listedAttachments, readerDate, splitLinks } from "@aven/client/display";
import type { Message } from "@aven/contracts";
import {
  Avatar,
  Button,
  Card,
  CardHeader,
  cn,
  EmptyState,
  Separator,
  Skeleton,
  Toolbar,
  Tooltip,
} from "@monorise-team/ui";
import { ArrowLeft, Forward, Info, MailOpen, Palette, Pencil, Reply, ReplyAll, Star, Trash2 } from "lucide-react";
import { useState } from "react";
import { MessageAttachments } from "./Attachments.js";
import { MessageBody } from "./MessageBody.js";
import { MessageDetailsDialog } from "./MessageDetailsDialog.js";

export interface ReaderActions {
  /** Zamyka wiadomość; w wąskim oknie to powrót do listy. */
  onBack: () => void;
  onContinueDraft?: () => void;
  onReply: () => void;
  onReplyAll: () => void;
  onForward: () => void;
  onToggleFlag: () => void;
  onMarkUnread: () => void;
  onDelete: () => void;
}

/** Karta wiadomości. W wąskim oknie zajmuje miejsce listy, więc bez otwartej wiadomości (`open`) znika. */
export function Reader({
  open,
  accountId,
  folder,
  message,
  loading,
  error,
  actions,
}: {
  open: boolean;
  accountId: string;
  folder: string;
  message: Message | undefined;
  loading: boolean;
  error: string | null;
  actions: ReaderActions;
}) {
  // Tylko dla tej wiadomości; następna znów pokazuje się w kolorach aplikacji
  const [originalColorsUid, setOriginalColorsUid] = useState<number | null>(null);
  const [detailsOpenUid, setDetailsOpenUid] = useState<number | null>(null);
  const back = (
    <Button
      iconOnly
      variant="ghost"
      aria-label="Wróć do listy"
      className="self-start min-[901px]:hidden"
      onClick={actions.onBack}
    >
      <ArrowLeft />
    </Button>
  );
  if (loading) {
    return (
      <Card surface="reading" className="flex min-w-0 flex-1 flex-col gap-4 p-6" aria-busy>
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
      <Card
        surface="reading"
        className={cn("flex min-w-0 flex-1 flex-col items-center justify-center", !open && "max-[900px]:hidden")}
      >
        <EmptyState
          icon={<MailOpen />}
          title={error ? "Nie udało się otworzyć wiadomości" : "Wybierz wiadomość"}
          description={error ?? "Kliknij wiadomość na liście albo użyj klawiszy J i K."}
          action={
            open ? (
              <Button variant="secondary" icon={<ArrowLeft />} className="min-[901px]:hidden" onClick={actions.onBack}>
                Wróć do listy
              </Button>
            ) : null
          }
        />
      </Card>
    );
  }

  const attachments = listedAttachments(message);
  const originalColors = originalColorsUid === message.uid;
  return (
    <Card surface="reading" className="flex min-w-0 flex-1 flex-col">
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
              <Tooltip content="Odpowiedz" shortcut="R">
                <Button iconOnly variant="ghost" aria-label="Odpowiedz" onClick={actions.onReply}>
                  <Reply />
                </Button>
              </Tooltip>
              <Tooltip content="Odpowiedz wszystkim" shortcut="A">
                <Button iconOnly variant="ghost" aria-label="Odpowiedz wszystkim" onClick={actions.onReplyAll}>
                  <ReplyAll />
                </Button>
              </Tooltip>
              <Tooltip content="Przekaż dalej" shortcut="F">
                <Button iconOnly variant="ghost" aria-label="Przekaż dalej" onClick={actions.onForward}>
                  <Forward />
                </Button>
              </Tooltip>
            </>
          )}
          <Separator vertical />
          <Tooltip content={message.flagged ? "Usuń gwiazdkę" : "Oznacz gwiazdką"} shortcut="S">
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
          <Tooltip content="Oznacz jako nieprzeczytane" shortcut="U">
            <Button iconOnly variant="ghost" aria-label="Oznacz jako nieprzeczytane" onClick={actions.onMarkUnread}>
              <MailOpen />
            </Button>
          </Tooltip>
          <Tooltip content="Usuń" shortcut="#">
            <Button iconOnly variant="ghost" aria-label="Usuń" onClick={actions.onDelete}>
              <Trash2 />
            </Button>
          </Tooltip>
          {message.html ? (
            <>
              <Separator vertical />
              <Tooltip content={originalColors ? "Kolory aplikacji" : "Oryginalne kolory"}>
                <Button
                  iconOnly
                  variant="ghost"
                  aria-label="Oryginalne kolory"
                  aria-pressed={originalColors}
                  onClick={() => setOriginalColorsUid(originalColors ? null : message.uid)}
                >
                  <Palette />
                </Button>
              </Tooltip>
            </>
          ) : null}
          <Separator vertical />
          <Tooltip content="Szczegóły wiadomości">
            <Button
              iconOnly
              variant="ghost"
              aria-label="Szczegóły wiadomości"
              onClick={() => setDetailsOpenUid(message.uid)}
            >
              <Info />
            </Button>
          </Tooltip>
        </Toolbar>
      </CardHeader>
      <article className="mr-enter flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-6" key={message.uid}>
        <h1 className="font-display text-xl font-semibold break-words">{message.subject || "(bez tematu)"}</h1>
        <div className="flex flex-wrap items-start gap-3">
          <Avatar name={displayName(message.from)} seed={message.from?.address ?? "?"} size="lg" />
          <div className="min-w-0 flex-1 basis-40">
            <p className="truncate text-sm font-semibold">{displayName(message.from)}</p>
            <p className="truncate text-xs text-text-tertiary">
              {message.from?.address} · do: {formatAddresses(message.to) || "—"}
              {message.cc.length ? ` · DW: ${formatAddresses(message.cc)}` : ""}
              {message.bcc.length ? ` · UDW: ${formatAddresses(message.bcc)}` : ""}
            </p>
          </div>
          <time className="shrink-0 text-xs text-text-tertiary" dateTime={message.date}>
            {readerDate(message.date)}
          </time>
        </div>
        {message.html ? (
          <MessageBody html={message.html} originalColors={originalColors} />
        ) : (
          <div className="text-sm leading-relaxed whitespace-pre-wrap text-text-secondary">
            {splitLinks(message.text ?? "").map((part, index) =>
              part.href ? (
                <a
                  key={index}
                  href={part.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="break-all text-link hover:underline"
                >
                  {part.text}
                </a>
              ) : (
                part.text
              ),
            )}
          </div>
        )}
        {attachments.length ? (
          <MessageAttachments
            key={message.uid}
            accountId={accountId}
            folder={folder}
            uid={message.uid}
            attachments={attachments}
          />
        ) : null}
      </article>
      {detailsOpenUid === message.uid ? (
        <MessageDetailsDialog
          key={`details-${message.uid}`}
          open
          onOpenChange={(next) => {
            if (!next) setDetailsOpenUid(null);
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
