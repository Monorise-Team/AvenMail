"use client";

import { attachmentsProblem, draftToSend, errorMessage, type Draft } from "@aven/client/display";
import { Button, Dialog, TextArea, TextField } from "@monorise-team/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Paperclip, Send } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { useMailClient } from "../lib/context.js";
import { filesFrom, useFileDrop } from "../lib/files.js";
import { DraftAttachments } from "./Attachments.js";

/**
 * Nowa wiadomość, odpowiedź albo przekazanie dalej; zwykły tekst i pliki (z dysku, upuszczone na okno albo ze
 * schowka). Ctrl/⌘ + Enter wysyła.
 */
export function Composer({
  accountId,
  from,
  draft,
  onClose,
}: {
  accountId: string;
  from: string;
  draft: Draft;
  onClose: () => void;
}) {
  const { client } = useMailClient();
  const queryClient = useQueryClient();
  const [value, setValue] = useState(draft);
  const [invalid, setInvalid] = useState<string | null>(null);

  const send = useMutation({
    mutationFn: () => {
      const ready = draftToSend(value);
      if ("problem" in ready) throw new Error(ready.problem);
      return client.mail.send(accountId, ready.input, ready.files);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["folders", accountId] });
      onClose();
    },
    onError: (error) => setInvalid(error instanceof Error && !("code" in error) ? error.message : null),
  });

  const picker = useRef<HTMLInputElement>(null);
  function addFiles(files: readonly File[]) {
    if (!files.length || send.isPending) return;
    const added = files.map((file) => ({ name: file.name, size: file.size, file }));
    const attachments = [...value.attachments, ...added];
    setValue({ ...value, attachments });
    setInvalid(attachmentsProblem(attachments));
  }
  const dragging = useFileDrop(addFiles);

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (send.isPending) return;
    setInvalid(null);
    send.mutate();
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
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
        <p className="text-xs text-text-tertiary">Od: {from}</p>
        <TextField
          label="Do"
          placeholder="anna@acme.com, Marek Nowak <marek@nowak.pl>"
          value={value.to}
          onChange={(e) => setValue({ ...value, to: e.target.value })}
          autoFocus={!value.to}
        />
        <TextField label="DW" value={value.cc} onChange={(e) => setValue({ ...value, cc: e.target.value })} />
        <TextField
          label="Temat"
          value={value.subject}
          onChange={(e) => setValue({ ...value, subject: e.target.value })}
        />
        <TextArea
          aria-label="Treść"
          // Niższa w niskim oknie, żeby pliki i „Wyślij” były widoczne bez przewijania
          style={{ height: "clamp(7rem, 28vh, 20rem)" }}
          value={value.text}
          onChange={(e) => setValue({ ...value, text: e.target.value })}
          autoFocus={Boolean(value.to)}
        />
        <DraftAttachments
          attachments={value.attachments}
          disabled={send.isPending}
          onRemove={(removed) => {
            const attachments = value.attachments.filter((attachment) => attachment !== removed);
            setValue({ ...value, attachments });
            setInvalid(attachmentsProblem(attachments));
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
              variant="outline"
              size="md"
              icon={<Paperclip />}
              disabled={send.isPending}
              onClick={() => picker.current?.click()}
            >
              Dodaj pliki
            </Button>
            <span className="text-xs text-text-tertiary max-sm:hidden">Ctrl albo ⌘ + Enter wysyła</span>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" size="md" onClick={onClose}>
              Odrzuć
            </Button>
            <Button type="submit" variant="primary" size="md" icon={<Send />} disabled={send.isPending}>
              {send.isPending ? "Wysyłanie…" : "Wyślij"}
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  );
}
