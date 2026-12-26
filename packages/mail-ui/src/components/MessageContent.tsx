"use client";

import { displayName, formatAddresses, readerDate, splitLinks } from "@aven/client/display";
import type { Message } from "@aven/contracts";
import { Avatar } from "@monorise-team/ui";
import type { ReactNode } from "react";
import { MessageAttachments } from "./Attachments.js";
import { MessageBody } from "./MessageBody.js";
import { Unsubscribe } from "./Unsubscribe.js";

/** Pojedyncza wiadomość od wiersza nadawcy po załączniki; wspólna dla otwartej i rozwiniętej w rozmowie. */
export function MessageContent({
  accountId,
  folder,
  message,
  originalColors,
  onMailto,
  folderBadge,
  onCollapse,
  headerActions,
  footerActions,
}: {
  accountId: string;
  folder: string;
  message: Message;
  originalColors: boolean;
  onMailto?: (href: string) => void;
  folderBadge?: ReactNode;
  /** Gdy podane, nagłówek jest przyciskiem zwijającym rozwiniętą wiadomość w rozmowie. */
  onCollapse?: () => void;
  /** Drobne przyciski obok nagłówka (rodzeństwo przycisku zwijania, bez zagnieżdżania). */
  headerActions?: ReactNode;
  footerActions?: ReactNode;
}) {
  const unsubscribe = (
    <Unsubscribe accountId={accountId} folder={folder} message={message} canSend={Boolean(onMailto)} />
  );
  const details = (
    <>
      <Avatar name={displayName(message.from)} seed={message.from?.address ?? "?"} size="lg" />
      <div className="min-w-0 flex-1 basis-32">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <span className="truncate">{displayName(message.from)}</span>
          {folderBadge}
        </p>
        <p className="truncate text-xs text-text-tertiary">
          {message.from?.address} · do: {formatAddresses(message.to) || "—"}
          {message.cc.length ? ` · DW: ${formatAddresses(message.cc)}` : ""}
          {message.bcc.length ? ` · UDW: ${formatAddresses(message.bcc)}` : ""}
        </p>
      </div>
      <span className="flex shrink-0 items-center gap-3">
        <time className="text-xs text-text-tertiary" dateTime={message.date}>
          {readerDate(message.date)}
        </time>
        {onCollapse ? null : unsubscribe}
      </span>
    </>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-2">
        {onCollapse ? (
          <button
            type="button"
            aria-expanded
            onClick={onCollapse}
            className="flex min-w-0 flex-1 flex-wrap items-start gap-3 rounded-row text-left outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {details}
          </button>
        ) : (
          <div className="flex min-w-0 flex-1 flex-wrap items-start gap-3">{details}</div>
        )}
        {onCollapse ? unsubscribe : null}
        {headerActions}
      </div>
      {message.html ? (
        <MessageBody html={message.html} originalColors={originalColors} onMailto={onMailto} />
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
      <MessageAttachments accountId={accountId} folder={folder} message={message} />
      {footerActions}
    </div>
  );
}
