"use client";

import { attachmentsProblem, draftToSend, errorMessage, type Draft } from "@aven/client/display";
import type { MessageRef } from "@aven/contracts";
import { Button, Dialog, TextArea, TextField } from "@monorise-team/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Paperclip, Send } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { useMailClient } from "../lib/context.js";
import { invalidateDraftQueries, useDraftSaving } from "../lib/draft-saving.js";
import { filesFrom, useFileDrop } from "../lib/files.js";
import { DraftAttachments } from "./Attachments.js";

/**
 * Nowa wiadomość, odpowiedź albo przekazanie dalej; zwykły tekst i pliki (z dysku, upuszczone na okno albo ze
 * schowka). Ctrl/⌘ + Enter wysyła. Wersja robocza zapisuje się sama na serwerze poczty (IMAP).
 */
export function Composer({
  accountId,
  from,
  draft,
  onClose,
  onDraftRemoved,
}: {
  accountId: string;
  from: string;
  draft: Draft;
  onClose: () => void;
  onDraftRemoved?: (ref: MessageRef) => void;
}) {
  const { client } = useMailClient();
  const queryClient = useQueryClient();
  const saving = useDraftSaving({ accountId, initial: draft, queryClient, onDraftRemoved });
  const { value, status, statusText, update } = saving;
  const [bccShown, setBccShown] = useState(draft.bcc !== "");
  const [invalid, setInvalid] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const [discarding, setDiscarding] = useState(false);

  const send = useMutation({
    mutationFn: async () => {
      const check = draftToSend(saving.getLatest());
      if ("problem" in check) throw new Error(check.problem);
      const finalDraft = await saving.prepareSend();
      const ready = draftToSend(finalDraft);
      if ("problem" in ready) {
        saving.resume();
        throw new Error(ready.problem);
      }
      try {
        await client.mail.send(accountId, ready.input, ready.files);
      } catch (error) {
        saving.resume();
        throw error;
      }
      return finalDraft.saved;
    },
    onSuccess: async (savedDraft) => {
      if (savedDraft) onDraftRemoved?.(savedDraft);
      await invalidateDraftQueries(queryClient, accountId, savedDraft?.folder);
      onClose();
    },
    onError: (error) => setInvalid(error instanceof Error && !("code" in error) ? error.message : null),
  });

  const busy = send.isPending || closing || discarding;

  const picker = useRef<HTMLInputElement>(null);
  function addFiles(files: readonly File[]) {
    if (!files.length || busy) return;
    const added = files.map((file) => ({ name: file.name, size: file.size, file }));
    update((current) => {
      const attachments = [...current.attachments, ...added];
      setInvalid(attachmentsProblem(attachments));
      return { ...current, attachments };
    });
  }
  const dragging = useFileDrop(addFiles);

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (busy) return;
    setInvalid(null);
    send.mutate();
  }

  async function handleClose() {
    if (busy) return;
    setClosing(true);
    try {
      const result = await saving.saveBeforeClose();
      if (result.ok) onClose();
      else setInvalid(result.error ?? "Nie udało się zapisać wersji roboczej");
    } finally {
      setClosing(false);
    }
  }

  async function handleDiscard() {
    if (busy) return;
    setDiscarding(true);
    try {
      const result = await saving.discard();
      if (result.ok) onClose();
      else setInvalid(result.error ?? "Nie udało się usunąć wersji roboczej");
    } finally {
      setDiscarding(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) void handleClose();
      }}
      title={value.subject || "Nowa wiadomość"}
      className="max-w-2xl"
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={submit}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) submit();
        }}
        onPaste={(event) => {
          // Word i Excel obok tekstu dają też jego obraz; wtedy wklejamy sam tekst
          if (event.clipboardData.types.includes("text/plain")) return;
          const files = filesFrom(event.clipboardData);
          if (!files.length) return;
          event.preventDefault();
          addFiles(files);
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-tertiary">
          <p>Od: {from}</p>
          <p role="status" className={status.kind === "error" ? "text-danger" : undefined}>
            {statusText}
          </p>
        </div>
        <TextField
          label="Do"
          placeholder="anna@acme.com, Marek Nowak <marek@nowak.pl>"
          value={value.to}
          onChange={(e) => update((current) => ({ ...current, to: e.target.value }))}
          autoFocus={!value.to}
        />
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <TextField
              label="DW"
              value={value.cc}
              onChange={(e) => update((current) => ({ ...current, cc: e.target.value }))}
            />
          </div>
          {bccShown ? null : (
            <Button type="button" variant="ghost" size="sm" onClick={() => setBccShown(true)}>
              UDW
            </Button>
          )}
        </div>
        {bccShown ? (
          <TextField
            label="UDW"
            value={value.bcc}
            onChange={(e) => update((current) => ({ ...current, bcc: e.target.value }))}
            autoFocus={!draft.bcc}
          />
        ) : null}
        <TextField
          label="Temat"
          value={value.subject}
          onChange={(e) => update((current) => ({ ...current, subject: e.target.value }))}
        />
        <TextArea
          aria-label="Treść"
          // Niższa w niskim oknie, żeby pliki i „Wyślij” były widoczne bez przewijania
          style={{ height: "clamp(7rem, 28vh, 20rem)" }}
          value={value.text}
          onChange={(e) => update((current) => ({ ...current, text: e.target.value }))}
          autoFocus={Boolean(value.to)}
        />
        <DraftAttachments
          accountId={accountId}
          attachments={value.attachments}
          disabled={busy}
          onRemove={(removed) => {
            update((current) => {
              const attachments = current.attachments.filter((attachment) => attachment !== removed);
              setInvalid(attachmentsProblem(attachments));
              return { ...current, attachments };
            });
          }}
        />
        {dragging ? (
          <p className="rounded-row border border-dashed border-accent px-3 py-2 text-center text-xs">
            Upuść pliki, żeby dodać je do wiadomości
          </p>
        ) : null}
        {invalid || send.error ? <p className="text-sm text-danger">{invalid ?? errorMessage(send.error)}</p> : null}
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={picker}
              type="file"
              multiple
              hidden
              onChange={(event) => {
                addFiles([...(event.target.files ?? [])]);
                // Ten sam plik po usunięciu z listy ma dać się wybrać jeszcze raz
                event.target.value = "";
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="md"
              icon={<Paperclip />}
              disabled={busy}
              onClick={() => picker.current?.click()}
            >
              Dodaj pliki
            </Button>
            <span className="text-xs text-text-tertiary max-sm:hidden">Ctrl albo ⌘ + Enter wysyła</span>
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="secondary" size="md" disabled={busy} onClick={() => void handleDiscard()}>
              Odrzuć
            </Button>
            <Button type="submit" variant="primary" size="md" icon={<Send />} disabled={busy}>
              {send.isPending ? "Wysyłanie…" : "Wyślij"}
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  );
}
