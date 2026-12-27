"use client";

import {
  CONTACT_CARD_TITLE,
  contactCardLabel,
  displayName,
  formatAddresses,
  formatLinkWarnings,
  isForwarded,
  LINK_WARNING_TITLE,
  readerDate,
} from "@aven/client/display";
import type { Address, Message } from "@aven/contracts";
import { Avatar, Banner, cn, Tooltip } from "@monorise-team/ui";
import { Fragment, useMemo, type ReactNode } from "react";
import { suspiciousLinks } from "../lib/link-check.js";
import { MessageAttachments } from "./Attachments.js";
import { useContactCard } from "./ContactCard.js";
import { InvitationCard } from "./InvitationCard.js";
import { MessageBody } from "./MessageBody.js";
import { MessageText } from "./MessageText.js";
import { Unsubscribe } from "./Unsubscribe.js";

function AddressLinks({
  addresses,
  folder,
  onOpen,
}: {
  addresses: readonly Address[];
  folder: string;
  onOpen: (address: Address, folder: string) => void;
}) {
  return (
    <>
      {addresses.map((person, index) => (
        <Fragment key={`${person.address}:${index}`}>
          {index > 0 ? ", " : null}
          <button
            type="button"
            onClick={() => onOpen(person, folder)}
            className="rounded-sm text-left outline-none hover:underline focus-visible:underline focus-visible:ring-1 focus-visible:ring-accent"
          >
            {formatAddresses([person])}
          </button>
        </Fragment>
      ))}
    </>
  );
}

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
  const contactCard = useContactCard();
  const linkWarnings = useMemo(() => suspiciousLinks({ html: message.html }), [message.html]);
  const sender = message.from;
  const senderName = displayName(sender);
  const canOpenSender = Boolean(contactCard && sender);
  const unsubscribe = (
    <Unsubscribe accountId={accountId} folder={folder} message={message} canSend={Boolean(onMailto)} />
  );
  const avatarImage = <Avatar name={senderName} seed={sender?.address ?? "?"} size="lg" />;
  const avatar = canOpenSender ? (
    <Tooltip content={CONTACT_CARD_TITLE}>
      <button
        type="button"
        aria-label={contactCardLabel(senderName)}
        onClick={() => contactCard!.openContact(sender!, folder)}
        className="shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        {avatarImage}
      </button>
    </Tooltip>
  ) : (
    avatarImage
  );

  const textAndMeta = (
    <>
      <div className="min-w-0 flex-1 basis-32">
        <p className="flex items-center gap-2 text-sm font-semibold">
          {!onCollapse && canOpenSender ? (
            <button
              type="button"
              onClick={() => contactCard!.openContact(sender!, folder)}
              className="min-w-0 truncate rounded-sm text-left outline-none hover:underline focus-visible:underline focus-visible:ring-2 focus-visible:ring-accent"
            >
              {senderName}
            </button>
          ) : (
            <span className="truncate">{senderName}</span>
          )}
          {folderBadge}
        </p>
        {/* Dwa wiersze zamiast ucięcia: przycisk z adresem, który się nie mieści, znika w całości pod wielokropkiem */}
        <p className={cn("text-xs text-text-tertiary", onCollapse ? "truncate" : "line-clamp-2")}>
          {sender?.address} · do:{" "}
          {!onCollapse && canOpenSender && contactCard && message.to.length > 0 ? (
            <AddressLinks addresses={message.to} folder={folder} onOpen={contactCard.openContact} />
          ) : (
            formatAddresses(message.to) || "—"
          )}
          {message.cc.length ? (
            <>
              {" · DW: "}
              {!onCollapse && canOpenSender && contactCard ? (
                <AddressLinks addresses={message.cc} folder={folder} onOpen={contactCard.openContact} />
              ) : (
                formatAddresses(message.cc)
              )}
            </>
          ) : null}
          {message.bcc.length ? (
            <>
              {" · UDW: "}
              {!onCollapse && canOpenSender && contactCard ? (
                <AddressLinks addresses={message.bcc} folder={folder} onOpen={contactCard.openContact} />
              ) : (
                formatAddresses(message.bcc)
              )}
            </>
          ) : null}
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
          canOpenSender ? (
            // Przycisk karty kontaktu stoi przed przyciskiem zwijania, nigdy w jego środku
            <div className="flex min-w-0 flex-1 items-start gap-3">
              {avatar}
              <button
                type="button"
                aria-expanded
                onClick={onCollapse}
                className="flex min-w-0 flex-1 flex-wrap items-start gap-3 rounded-row text-left outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {textAndMeta}
              </button>
            </div>
          ) : (
            <button
              type="button"
              aria-expanded
              onClick={onCollapse}
              className="flex min-w-0 flex-1 flex-wrap items-start gap-3 rounded-row text-left outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {avatar}
              {textAndMeta}
            </button>
          )
        ) : (
          <div className="flex min-w-0 flex-1 flex-wrap items-start gap-3">
            {avatar}
            {textAndMeta}
          </div>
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
      {message.invitation ? (
        <InvitationCard
          key={`${folder}:${message.uid}`}
          accountId={accountId}
          folder={folder}
          uid={message.uid}
          invitation={message.invitation}
          canSend={Boolean(onMailto)}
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
