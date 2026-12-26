"use client";

import { attachmentName, errorMessage, formatSize, type DraftAttachment } from "@aven/client/display";
import type { Attachment } from "@aven/contracts";
import { Button, cn } from "@monorise-team/ui";
import { useMutation } from "@tanstack/react-query";
import { Download, Paperclip, X } from "lucide-react";
import { useMailClient } from "../lib/context.js";

/** Pliki pod wiadomością: kliknięcie pobiera plik. */
export function MessageAttachments({
  accountId,
  folder,
  uid,
  attachments,
}: {
  accountId: string;
  folder: string;
  uid: number;
  attachments: readonly Attachment[];
}) {
  const { client, saveFile } = useMailClient();
  const download = useMutation({
    mutationFn: async (attachment: Attachment) =>
      saveFile(attachmentName(attachment), await client.mail.attachment(accountId, folder, uid, attachment.id)),
  });
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-wrap gap-2" aria-label="Załączniki">
        {attachments.map((attachment) => {
          const busy = download.isPending && download.variables.id === attachment.id;
          return (
            <li key={attachment.id} className="max-w-full">
              <button
                type="button"
                className="mr-card mr-strong flex max-w-full items-center gap-2 px-3 py-2 text-sm transition-colors hover:bg-bg-hover focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
                aria-label={`Pobierz ${attachmentName(attachment)}, ${formatSize(attachment.size)}`}
                disabled={download.isPending}
                onClick={() => download.mutate(attachment)}
              >
                <Paperclip className="size-4 shrink-0 text-text-tertiary" aria-hidden />
                <span className="max-w-56 truncate">{attachmentName(attachment)}</span>
                <span className="shrink-0 text-xs text-text-tertiary">
                  {busy ? "Pobieranie…" : formatSize(attachment.size)}
                </span>
                <Download className="size-3.5 shrink-0 text-text-tertiary" aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
      <p role="status" className={cn("text-xs", download.error ? "text-danger" : "text-text-tertiary")}>
        {download.error
          ? errorMessage(download.error)
          : download.data
            ? `Zapisano w folderze Pobrane: ${download.data}`
            : null}
      </p>
    </div>
  );
}

/** Pliki przy pisanej wiadomości; krzyżyk odpina plik. */
export function DraftAttachments({
  attachments,
  disabled,
  onRemove,
}: {
  attachments: readonly DraftAttachment[];
  disabled: boolean;
  onRemove: (attachment: DraftAttachment) => void;
}) {
  if (!attachments.length) return null;
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Załączniki">
      {attachments.map((attachment, index) => (
        <li
          key={`${index}-${attachment.name}`}
          className="mr-card mr-strong flex max-w-full items-center gap-2 py-1 pr-1 pl-3 text-sm"
        >
          <Paperclip className="size-4 shrink-0 text-text-tertiary" aria-hidden />
          <span className="max-w-56 truncate">{attachment.name}</span>
          <span className="shrink-0 text-xs text-text-tertiary">{formatSize(attachment.size)}</span>
          <Button
            iconOnly
            size="xs"
            variant="ghost"
            aria-label={`Usuń załącznik ${attachment.name}`}
            disabled={disabled}
            onClick={() => onRemove(attachment)}
          >
            <X />
          </Button>
        </li>
      ))}
    </ul>
  );
}
