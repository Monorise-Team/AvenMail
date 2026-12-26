"use client";

import { HISTORY_LABEL, splitHistory, splitLinks } from "@aven/client/display";
import { ChevronRight } from "lucide-react";

function Lines({ text }: { text: string }) {
  return (
    <div className="text-sm leading-relaxed whitespace-pre-wrap text-text-secondary">
      {splitLinks(text).map((part, index) =>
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
  );
}

/** Wiadomość bez HTML; historia pod nową treścią jest zwinięta tak samo jak w wiadomościach HTML. */
export function MessageText({ text, foldHistory }: { text: string; foldHistory: boolean }) {
  const message = foldHistory ? splitHistory(text) : { text, history: null };
  return (
    <div className="flex flex-col gap-3">
      <Lines text={message.text} />
      {message.history === null ? null : (
        <details className="group">
          <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-full border border-border-primary px-3 py-0.5 text-xs font-medium text-text-secondary select-none outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
            <ChevronRight aria-hidden className="size-3.5 transition-transform group-open:rotate-90" />
            {HISTORY_LABEL}
          </summary>
          <div className="pt-3">
            <Lines text={message.history} />
          </div>
        </details>
      )}
    </div>
  );
}
