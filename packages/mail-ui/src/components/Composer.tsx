"use client";

import { draftToSend, messageHtml, sizeProblem, type Draft } from "@aven/client/display";
import type { MessageRef } from "@aven/contracts";
import { Button, cn, Dialog, formatShortcut, TextField, Tooltip } from "@monorise-team/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ChevronRight, Paperclip, PencilLine, Send, X } from "lucide-react";
import { useRef, useState } from "react";
import { useMailClient } from "../lib/context.js";
import { useDraftSaving } from "../lib/draft-saving.js";
import { filesFrom, useFileDrop } from "../lib/files.js";
import { splitContent } from "../lib/html.js";
import type { OutgoingMessage } from "../lib/outbox.js";
import { usePreferences } from "../lib/preferences.js";
import { AddressField } from "./AddressField.js";
import { DraftAttachments } from "./Attachments.js";
import { MessageBody } from "./MessageBody.js";
import { insertImages, RichText, useRichEditor } from "./RichText.js";

/**
 * Nowa wiadomość, odpowiedź albo przekazanie dalej: treść z formatowaniem i obrazami, cytat pod nią i pliki (z dysku,
 * upuszczone na okno albo ze schowka). Ctrl/⌘ + Enter wysyła. Wersja robocza zapisuje się sama na serwerze poczty (IMAP). Po „Wyślij” okno
 * oddaje wiadomość przez `onSend` i od razu się zamyka.
 */
export function Composer({
  accountId,
  from,
  draft,
  unsaved,
  problem,
  canArchive,
  onSend,
  onClose,
  onDraftRemoved,
}: {
  accountId: string;
  from: string;
  draft: Draft;
  /** Treści nie ma w wersjach roboczych, choć osoba jej tu jeszcze nie zmieniła. */
  unsaved?: boolean;
  /** Powód, dla którego wiadomość wróciła niewysłana. */
  problem?: string;
  /** Pokazuje drugi przycisk „Wyślij i archiwizuj” (odpowiedź z folderu, który można archiwizować). */
  canArchive?: boolean;
  onSend: (message: OutgoingMessage, archive?: boolean) => void;
  onClose: () => void;
  onDraftRemoved?: (ref: MessageRef) => void;
}) {
  const queryClient = useQueryClient();
  const { client } = useMailClient();
  const { undoSeconds } = usePreferences();
  // Bez podpowiedzi (np. serwer poczty nie odpowiada) adresy wpisuje się jak zwykle
  const { data: contacts = [] } = useQuery({
    queryKey: ["contacts", accountId],
    queryFn: () => client.mail.contacts(accountId),
    staleTime: 10 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const saving = useDraftSaving({ accountId, initial: draft, unsaved, queryClient, onDraftRemoved });
  const { value, status, statusText, update } = saving;
  const [bccShown, setBccShown] = useState(draft.bcc !== "");
  const [invalid, setInvalid] = useState<string | null>(problem ?? null);
  const [closing, setClosing] = useState(false);
  const [discarding, setDiscarding] = useState(false);

  const busy = closing || discarding;

  const picker = useRef<HTMLInputElement>(null);
  function addFiles(files: readonly File[]) {
    if (!files.length || busy) return;
    const added = files.map((file) => ({ name: file.name, size: file.size, file }));
    update((current) => {
      const next = { ...current, attachments: [...current.attachments, ...added] };
      setInvalid(sizeProblem(next));
      return next;
    });
  }

  // Cytat zostaje poza edytorem, bo ten uprościłby tabele i kolory z cudzej wiadomości
  const [initial] = useState(() => splitContent(draft.html ?? ""));
  const [quote, setQuote] = useState(initial.quote);
  const changeContent = (html: string, nextQuote: string | null) =>
    update((current) => {
      const next = { ...current, html: messageHtml(html, nextQuote) };
      if (sizeProblem(next) || sizeProblem(current)) setInvalid(sizeProblem(next));
      return next;
    });
  const editor = useRichEditor({
    content: initial.editor,
    label: "Treść",
    placeholder: "Treść wiadomości",
    // Nowa odpowiedź zaczyna się nad podpisem, a zaczęta wcześniej tam, gdzie kończy się tekst
    autoFocus: draft.to ? (draft.saved || unsaved ? "end" : "start") : false,
    onImages: (images) => void addImages(images),
    onChange: (html) => changeContent(html, quote),
  });
  async function addImages(images: readonly File[]) {
    const failed = await insertImages(editor, images);
    if (failed.length) setInvalid(`Tego obrazu nie da się wstawić w treść: ${failed[0]!.name}. Dodaj go jako plik.`);
  }
  function removeQuote() {
    setQuote(null);
    changeContent(editor.getHTML(), null);
    editor.commands.focus();
  }
  /** Cytat jako zwykła treść, np. do odpowiadania pod każdym pytaniem; układ tabel się wtedy upraszcza. */
  function editQuote() {
    setQuote(null);
    const end = editor.state.doc.content.size;
    editor.commands.insertContentAt(end, quote ?? "", { updateSelection: false });
    changeContent(editor.getHTML(), null);
    editor.commands.focus("start");
  }
  const dragging = useFileDrop(addFiles);

  function submit(archive = false) {
    if (busy) return;
    const latest = saving.getLatest();
    const ready = draftToSend(latest);
    if ("problem" in ready) return setInvalid(ready.problem);
    // Czekająca na „Cofnij” wiadomość leży w wersjach roboczych, więc zamknięcie karty jej nie zgubi
    onSend({ accountId, subject: latest.subject, prepared: saving.prepareSend({ save: undoSeconds > 0 }) }, archive);
    onClose();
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
      className="max-w-3xl"
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit(false);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.altKey) return;
          if (event.shiftKey) {
            if (!canArchive) return;
            event.preventDefault();
            submit(true);
          } else {
            event.preventDefault();
            submit(false);
          }
        }}
        onPaste={(event) => {
          // Edytor wkleił to już w treść, albo obok pliku jest tekst (Word i Excel dodają obraz tekstu)
          if (event.defaultPrevented || event.clipboardData.types.includes("text/plain")) return;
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
        <AddressField
          label="Do"
          placeholder="Imię, nazwisko albo adres, np. anna@acme.com"
          defaultValue={draft.to}
          onChange={(to) => update((current) => ({ ...current, to }))}
          contacts={contacts}
          autoFocus={!draft.to}
        />
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <AddressField
              label="DW"
              defaultValue={draft.cc}
              onChange={(cc) => update((current) => ({ ...current, cc }))}
              contacts={contacts}
            />
          </div>
          {bccShown ? null : (
            <Button type="button" variant="ghost" size="sm" onClick={() => setBccShown(true)}>
              UDW
            </Button>
          )}
        </div>
        {bccShown ? (
          <AddressField
            label="UDW"
            defaultValue={draft.bcc}
            onChange={(bcc) => update((current) => ({ ...current, bcc }))}
            contacts={contacts}
            autoFocus={!draft.bcc}
          />
        ) : null}
        <TextField
          label="Temat"
          value={value.subject}
          onChange={(e) => update((current) => ({ ...current, subject: e.target.value }))}
        />
        <RichText
          editor={editor}
          onPickImages={(images) => void addImages(images)}
          // Niższa w niskim oknie, żeby pliki i „Wyślij” były widoczne bez przewijania
          className="h-[clamp(7rem,32vh,24rem)]"
        />
        {quote ? <QuotePreview html={quote} onEdit={editQuote} onRemove={removeQuote} /> : null}
        <DraftAttachments
          accountId={accountId}
          attachments={value.attachments}
          disabled={busy}
          onRemove={(removed) => {
            update((current) => {
              const attachments = current.attachments.filter((attachment) => attachment !== removed);
              setInvalid(sizeProblem({ ...current, attachments }));
              return { ...current, attachments };
            });
          }}
        />
        {dragging ? (
          <p className="rounded-row border border-dashed border-accent px-3 py-2 text-center text-xs">
            Upuść pliki, żeby dodać je do wiadomości
          </p>
        ) : null}
        {invalid ? (
          <p role="alert" className="text-sm text-danger">
            {invalid}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <div className="mr-auto flex items-center gap-3">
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
            <span className="text-xs text-text-tertiary max-lg:hidden">Ctrl albo ⌘ + Enter wysyła</span>
          </div>
          <Button type="button" variant="secondary" size="md" disabled={busy} onClick={() => void handleDiscard()}>
            Odrzuć
          </Button>
          <div className="flex items-center justify-end gap-2">
            {canArchive ? (
              <Tooltip content="Wyślij i przenieś do Archiwum" shortcut={formatShortcut("mod+shift+enter")}>
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  icon={<Archive />}
                  disabled={busy}
                  onClick={() => submit(true)}
                >
                  Wyślij i archiwizuj
                </Button>
              </Tooltip>
            ) : null}
            <Button type="submit" variant="primary" size="md" icon={<Send />} disabled={busy}>
              Wyślij
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  );
}

/** Zwinięta cytowana wiadomość pod treścią; po rozwinięciu wygląda jak oryginał. */
function QuotePreview({ html, onEdit, onRemove }: { html: string; onEdit: () => void; onRemove: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <section aria-label="Cytowana wiadomość" className="rounded-control border border-border-secondary">
      <div className="flex flex-wrap items-center gap-1 px-1.5 py-1">
        <Button
          size="sm"
          aria-expanded={open}
          icon={<ChevronRight className={cn("transition-transform", open && "rotate-90")} />}
          onClick={() => setOpen((shown) => !shown)}
          className="mr-auto"
        >
          Cytowana wiadomość
        </Button>
        <Button size="sm" variant="ghost" icon={<PencilLine />} onClick={onEdit}>
          Wstaw do treści
        </Button>
        <Button size="sm" variant="ghost" icon={<X />} onClick={onRemove}>
          Usuń cytat
        </Button>
      </div>
      {open ? (
        <div className="max-h-72 overflow-y-auto border-t border-border-secondary px-3 py-2">
          <MessageBody html={html} originalColors={false} />
        </div>
      ) : null}
    </section>
  );
}
