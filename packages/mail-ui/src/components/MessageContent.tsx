"use client";

import {
  displayName,
  formatAddresses,
  formatLinkWarnings,
  isForwarded,
  LINK_WARNING_TITLE,
  readerDate,
} from "@aven/client/display";
import type { Message } from "@aven/contracts";
import { Avatar, Banner } from "@monorise-team/ui";
import { useMemo, type ReactNode } from "react";
import { suspiciousLinks } from "../lib/link-check.js";
import { MessageAttachments } from "./Attachments.js";
import { MessageBody } from "./MessageBody.js";
import { MessageText } from "./MessageText.js";
import { Unsubscribe } from "./Unsubscribe.js";

/** Pojedyncza wiadomość od wiersza nadawcy po załączniki; wspólna dla otwartej i rozwiniętej w rozmowie. */
export function MessageContent({
  accountId,
  folder,
  message,
  originalColors,
  remoteImages,
  onShowRemoteImages,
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
  remoteImages?: boolean;
  onShowRemoteImages?: () => void;
  onMailto?: (href: string) => void;
  folderBadge?: ReactNode;
  /** Gdy podane, nagłówek jest przyciskiem zwijającym rozwiniętą wiadomość w rozmowie. */
  onCollapse?: () => void;
  /** Drobne przyciski obok nagłówka (rodzeństwo przycisku zwijania, bez zagnieżdżania). */
  headerActions?: ReactNode;
  footerActions?: ReactNode;
}) {
  const linkWarnings = useMemo(() => suspiciousLinks({ html: message.html }), [message.html]);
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
      {linkWarnings.length > 0 ? (
        <Banner
          tone="warning"
          title={LINK_WARNING_TITLE}
          message={
            <ul className="space-y-0.5">
              {formatLinkWarnings(linkWarnings).map((line, index) => (
                <li key={index} className="break-words">
                  {line}
                </li>
              ))}
            </ul>
          }
        />
      ) : null}
      {message.html ? (
        <MessageBody
          html={message.html}
          originalColors={originalColors}
          foldHistory={!isForwarded(message.subject)}
          remoteImages={remoteImages}
          onShowRemoteImages={onShowRemoteImages}
          onMailto={onMailto}
        />
      ) : (
        <MessageText text={message.text ?? ""} foldHistory={!isForwarded(message.subject)} />
      )}
      <MessageAttachments accountId={accountId} folder={folder} message={message} />
      {footerActions}
    </div>
  );
}
