"use client";

import {
  draftToSend,
  fillDraft,
  fillHtml,
  messageHtml,
  ownFields,
  recipientName,
  sizeProblem,
  type Draft,
  type FieldValues,
} from "@aven/client/display";
import type { MailAccount, MailTemplate, Me, MessageRef, TemplateField } from "@aven/contracts";
import {
  Button,
  cn,
  formatShortcut,
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuLabel,
  MenuTrigger,
  TextField,
  Tooltip,
} from "@monorise-team/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ChevronRight,
  ChevronsUpDown,
  Forward,
  Maximize2,
  Minimize2,
  Minus,
  Paperclip,
  Pencil,
  PencilLine,
  Reply,
  ReplyAll,
  Send,
  SquareArrowOutUpRight,
  X,
} from "lucide-react";
import {
  useEffect,
  useEffectEvent,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import { useMailClient } from "../lib/context.js";
import { useDraftSaving } from "../lib/draft-saving.js";
import { filesFrom, useFileDrop } from "../lib/files.js";
import { cleanTemplate, splitContent } from "../lib/html.js";
import type { OutgoingMessage, ReplyOrigin } from "../lib/outbox.js";
import { usePreferences } from "../lib/preferences.js";
import { swapSignature } from "../lib/signature.js";
import type { WritingHandle, WritingPlacement } from "../lib/writing.js";
import { AddressField } from "./AddressField.js";
import { DraftAttachments } from "./Attachments.js";
import { MessageBody } from "./MessageBody.js";
import { insertImages, RichText, useMenuInsert, useRichEditor } from "./RichText.js";
import { MissingFieldsDialog, TemplateMenu } from "./TemplateMenu.js";

const KINDS: Record<ReplyOrigin["kind"], { label: string; icon: ReactNode }> = {
  reply: { label: "Odpowiedź", icon: <Reply /> },
  replyAll: { label: "Odpowiedź do wszystkich", icon: <ReplyAll /> },
  forward: { label: "Przekazanie dalej", icon: <Forward /> },
};

/** Okno w rogu nie blokuje poczty, a w wąskim oknie przeglądarki zajmuje cały ekran, także nad paskami. */
const FRAME: Record<WritingPlacement, string> = {
  inline: "mr-enter rounded-card border border-border-primary bg-bg-secondary",
  window:
    "mr-float mr-enter pointer-events-auto order-first w-xl max-w-full overflow-hidden rounded-2xl max-[900px]:fixed max-[900px]:inset-2 max-[900px]:z-10 max-[900px]:h-auto max-[900px]:w-auto",
  bar: "mr-float pointer-events-auto w-64 max-w-full overflow-hidden rounded-card",
};

/**
 * Nowa wiadomość, odpowiedź albo przekazanie dalej: treść z formatowaniem i obrazami, cytat pod nią i pliki (z dysku,
 * upuszczone na okno albo ze schowka). Ctrl/⌘ + Enter wysyła. Wersja robocza zapisuje się sama na serwerze poczty (IMAP). Po „Wyślij” okno
 * oddaje wiadomość przez `onSend` i od razu się zamyka. Stoi pod otwartą wiadomością, w oknie w rogu albo jako pasek;
 * zmiana miejsca nie rusza zaczętej treści.
 */
export function Composer({
  ref,
  placement = "window",
  front = true,
  kind,
  person,
  account,
  senders = [],
  draft,
  unsaved,
  problem,
  canArchive,
  onSend,
  onClose,
  onSenderChange,
  onExpand,
  onCollapse,
  onDraftRemoved,
}: {
  ref?: Ref<WritingHandle>;
  placement?: WritingPlacement;
  /** Na wierzchu, więc to ona bierze upuszczone pliki. */
  front?: boolean;
  /** Brak dla nowej wiadomości i wersji roboczej. */
  kind?: ReplyOrigin["kind"];
  /** Dane osoby, które szablon wpisuje w treść. */
  person: Pick<Me, "employee" | "organization">;
  /** Skrzynka, z której wiadomość wychodzi i w której leży jej wersja robocza. */
  account: Pick<MailAccount, "id" | "email" | "displayName" | "signature">;
  /** Skrzynki do wyboru w „Od”; odpowiedź i przekazanie zawsze wychodzą ze skrzynki oryginału. */
  senders?: readonly MailAccount[];
  draft: Draft;
  /** Treści nie ma w wersjach roboczych, choć osoba jej tu jeszcze nie zmieniła. */
  unsaved?: boolean;
  /** Powód, dla którego wiadomość wróciła niewysłana. */
  problem?: string;
  /** Pokazuje drugi przycisk „Wyślij i archiwizuj” (odpowiedź z folderu, który można archiwizować). */
  canArchive?: boolean;
  onSend: (message: OutgoingMessage, archive?: boolean) => void;
  /** `saved`, gdy zamknięcie zostawia treść w wersjach roboczych. */
  onClose: (saved?: boolean) => void;
  onSenderChange?: (accountId: string) => void;
  onExpand?: () => void;
  onCollapse?: () => void;
  onDraftRemoved?: (ref: MessageRef) => void;
}) {
  const accountId = account.id;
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
  const [ccShown, setCcShown] = useState(draft.cc !== "");
  const [bccShown, setBccShown] = useState(draft.bcc !== "");
  const [subjectShown, setSubjectShown] = useState(false);
  const [large, setLarge] = useState(false);
  const [invalid, setInvalid] = useState<string | null>(problem ?? null);
  const [closing, setClosing] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [moving, setMoving] = useState(false);
  /** Puste pola, o które pytamy przed wysłaniem. */
  const [asked, setAsked] = useState<{ fields: TemplateField[]; archive: boolean } | null>(null);

  const busy = closing || discarding || moving;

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
  const recipient = recipientName(value.to, contacts);
  const editor = useRichEditor({
    content: initial.editor,
    label: "Treść",
    placeholder: "Treść wiadomości",
    // Nowa odpowiedź zaczyna się nad podpisem, a zaczęta wcześniej tam, gdzie kończy się tekst
    autoFocus: draft.to ? (draft.saved || unsaved ? "end" : "start") : false,
    onImages: (images) => void addImages(images),
    fieldValues: useMemo(() => ({ recipient }), [recipient]),
    onChange: (html) => changeContent(html, quote),
  });
  const { insert, onCloseAutoFocus } = useMenuInsert(editor);
  function insertTemplate({ subject, content }: MailTemplate) {
    insert(cleanTemplate(fillHtml(content, ownFields(person))));
    if (subject) update((current) => (current.subject.trim() ? current : { ...current, subject }));
  }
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
  const dragging = useFileDrop(addFiles, front);

  const formId = useId();
  const root = useRef<HTMLElement>(null);
  const focus = () => {
    if (saving.getLatest().to) editor.commands.focus();
    else root.current?.querySelector<HTMLElement>('[role="combobox"]')?.focus();
  };
  useImperativeHandle(ref, () => ({
    focus,
    isTouched: saving.isTouched,
    saved: () => saving.getLatest().saved,
    save: saving.save,
  }));

  const focusWindow = useEffectEvent(focus);
  const shownAs = useRef(placement);
  useEffect(() => {
    // Rozwinięta z paska albo spod wiadomości; nowe okno ustawia kursor samo
    if (placement === "window" && shownAs.current !== "window") focusWindow();
    shownAs.current = placement;
  }, [placement]);
  useEffect(() => {
    if (placement === "inline") root.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [placement]);

  function submit(archive = false) {
    if (busy) return;
    const filled = fillDraft(saving.getLatest(), { recipient });
    const ready = draftToSend(filled);
    if ("problem" in ready) {
      if (ready.missing) setAsked({ fields: ready.missing, archive });
      else setInvalid(ready.problem);
      return;
    }
    // Po „Cofnij” i w wersjach roboczych ma być to samo, co wyszło
    saving.update(filled);
    // Czekająca na „Cofnij” wiadomość leży w wersjach roboczych, więc zamknięcie karty jej nie zgubi
    onSend({ accountId, subject: filled.subject, prepared: saving.prepareSend({ save: undoSeconds > 0 }) }, archive);
    onClose();
  }

  function sendFilled(values: FieldValues, archive: boolean) {
    setAsked(null);
    editor.commands.setContent(fillHtml(editor.getHTML(), values), { emitUpdate: true });
    submit(archive);
  }

  async function handleClose() {
    if (busy) return;
    setClosing(true);
    try {
      const result = await saving.saveBeforeClose();
      if (result.ok) onClose(saving.getLatest().saved !== undefined);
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

  async function changeSender(next: MailAccount) {
    if (busy || next.id === accountId) return;
    setMoving(true);
    try {
      const result = await saving.moveTo(next.id, () => swapSignature(editor, account.signature, next.signature));
      setInvalid(result.error ?? null);
      if (result.ok) onSenderChange?.(next.id);
    } finally {
      setMoving(false);
    }
  }

  const inline = placement === "inline";
  const bar = placement === "bar";
  const { label, icon } = kind ? KINDS[kind] : { label: "Nowa wiadomość", icon: <Pencil /> };
  const title = value.subject || label;
  const failed = Boolean(invalid) || status.kind === "error";
  const hiddenFields = inline
    ? [
        { label: "DW", shown: ccShown, show: () => setCcShown(true) },
        { label: "UDW", shown: bccShown, show: () => setBccShown(true) },
        { label: "Temat", shown: subjectShown, show: () => setSubjectShown(true) },
      ].filter(({ shown }) => !shown)
    : [];

  return (
    <section
      ref={root}
      role={placement === "window" ? "dialog" : "region"}
      aria-label={title}
      data-composer
      className={cn(
        "@container flex flex-col text-sm text-text-primary",
        FRAME[placement],
        placement === "window" &&
          (large ? "h-[calc(100dvh-5rem)] w-[min(64rem,calc(100vw-2rem))]" : "h-[min(42rem,calc(100dvh-5rem))]"),
      )}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented || bar) return;
        event.preventDefault();
        void handleClose();
      }}
    >
      <header className={cn("flex shrink-0 items-center gap-1 py-1.5 pr-2 pl-4", !bar && "min-h-11")}>
        {bar ? (
          <button
            type="button"
            aria-label={`Rozwiń: ${title}`}
            className="-ml-2 flex min-w-0 flex-1 items-center gap-2 rounded-row px-2 py-1 text-left outline-none hover:bg-bg-hover focus-visible:ring-2 focus-visible:ring-accent"
            onClick={onExpand}
          >
            <HeaderIcon icon={icon} failed={failed} />
            <span className="truncate font-medium">{title}</span>
          </button>
        ) : (
          <div className="flex min-w-28 flex-1 items-center gap-2">
            <HeaderIcon icon={icon} failed={false} />
            <h2 className="truncate font-semibold">{inline ? label : title}</h2>
          </div>
        )}
        <p
          role="status"
          className={cn(
            "ml-auto min-w-0 truncate px-1 text-xs",
            status.kind === "error" ? "text-danger" : "text-text-tertiary",
            bar && "sr-only",
          )}
        >
          {statusText}
        </p>
        {inline && onExpand ? (
          <HeaderButton label="Otwórz w oknie" icon={<SquareArrowOutUpRight />} onClick={onExpand} />
        ) : null}
        {placement === "window" && onCollapse ? (
          <HeaderButton label="Zwiń" icon={<Minus />} onClick={onCollapse} />
        ) : null}
        {placement === "window" ? (
          <HeaderButton
            label={large ? "Zmniejsz" : "Powiększ"}
            icon={large ? <Minimize2 /> : <Maximize2 />}
            className="max-[900px]:hidden"
            onClick={() => setLarge((current) => !current)}
          />
        ) : null}
        <HeaderButton label="Zamknij" icon={<X />} disabled={busy} onClick={() => void handleClose()} />
      </header>
      <form
        id={formId}
        hidden={bar}
        className={cn(!bar && "flex min-h-0 flex-1 flex-col")}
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
        <div
          className={cn(
            "flex flex-col gap-3 px-4 pb-3",
            !inline && "min-h-0 flex-1 overflow-y-auto border-t border-border-secondary pt-3",
          )}
        >
          {inline ? null : (
            <Sender
              account={account}
              senders={kind || !onSenderChange ? [] : senders}
              disabled={busy}
              onChange={(next) => void changeSender(next)}
            />
          )}
          <div className="flex flex-wrap items-end gap-x-2 gap-y-1">
            <div className="min-w-0 flex-1 basis-48">
              <AddressField
                label="Do"
                placeholder="Imię, nazwisko albo adres, np. anna@acme.com"
                defaultValue={draft.to}
                onChange={(to) => update((current) => ({ ...current, to }))}
                contacts={contacts}
                autoFocus={!draft.to}
              />
            </div>
            {hiddenFields.length ? (
              <div className="flex h-9 items-center">
                {hiddenFields.map((field) => (
                  <Button key={field.label} type="button" variant="ghost" size="sm" onClick={field.show}>
                    {field.label}
                  </Button>
                ))}
              </div>
            ) : null}
          </div>
          {ccShown || !inline ? (
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <AddressField
                  label="DW"
                  defaultValue={draft.cc}
                  onChange={(cc) => update((current) => ({ ...current, cc }))}
                  contacts={contacts}
                />
              </div>
              {bccShown || inline ? null : (
                <Button type="button" variant="ghost" size="sm" onClick={() => setBccShown(true)}>
                  UDW
                </Button>
              )}
            </div>
          ) : null}
          {bccShown ? (
            <AddressField
              label="UDW"
              defaultValue={draft.bcc}
              onChange={(bcc) => update((current) => ({ ...current, bcc }))}
              contacts={contacts}
              autoFocus={!draft.bcc}
            />
          ) : null}
          {subjectShown || !inline ? (
            <TextField
              label="Temat"
              value={value.subject}
              onChange={(e) => update((current) => ({ ...current, subject: e.target.value }))}
            />
          ) : null}
          <RichText
            editor={editor}
            onPickImages={(images) => void addImages(images)}
            fill={!inline}
            className={inline ? "max-h-[45vh] min-h-32" : undefined}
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
        </div>
        <footer className={cn("flex flex-col gap-2 px-4 pb-3", !inline && "border-t border-border-secondary pt-3")}>
          {invalid ? (
            <p role="alert" className="text-sm text-danger">
              {invalid}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <div className="mr-auto flex items-center gap-2">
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
              <TemplateMenu disabled={busy} onChoose={insertTemplate} onCloseAutoFocus={onCloseAutoFocus} />
              <span className="text-xs text-text-tertiary @max-3xl:hidden">Ctrl albo ⌘ + Enter wysyła</span>
            </div>
            <Button type="button" variant="secondary" size="md" disabled={busy} onClick={() => void handleDiscard()}>
              Odrzuć
            </Button>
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
        </footer>
      </form>
      {asked ? (
        <MissingFieldsDialog
          fields={asked.fields}
          onCancel={() => setAsked(null)}
          onConfirm={(values) => sendFilled(values, asked.archive)}
        />
      ) : null}
    </section>
  );
}

const senderText = ({ displayName, email }: Pick<MailAccount, "displayName" | "email">): string =>
  displayName ? `${displayName} <${email}>` : email;

/** „Od”: sam napis, a przy kilku skrzynkach lista do wyboru. */
function Sender({
  account,
  senders,
  disabled,
  onChange,
}: {
  account: Pick<MailAccount, "id" | "email" | "displayName">;
  senders: readonly MailAccount[];
  disabled: boolean;
  onChange: (next: MailAccount) => void;
}) {
  const text = `Od: ${senderText(account)}`;
  if (senders.length < 2) return <p className="text-xs text-text-tertiary">{text}</p>;
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={disabled}
          title="Zmień skrzynkę, z której wychodzi wiadomość"
          className="-my-1 -ml-2 max-w-full self-start"
        >
          <span className="truncate">{text}</span>
          <ChevronsUpDown aria-hidden className="size-3.5 shrink-0 text-text-tertiary" />
        </Button>
      </MenuTrigger>
      <MenuContent align="start">
        <MenuLabel>Wyślij ze skrzynki</MenuLabel>
        {senders.map((sender) => (
          <MenuCheckboxItem key={sender.id} checked={sender.id === account.id} onSelect={() => onChange(sender)}>
            {senderText(sender)}
          </MenuCheckboxItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

function HeaderIcon({ icon, failed }: { icon: ReactNode; failed: boolean }) {
  return (
    <span aria-hidden className={cn("shrink-0 [&_svg]:size-4", failed ? "text-danger" : "text-text-tertiary")}>
      {icon}
    </span>
  );
}

function HeaderButton({
  label,
  icon,
  disabled,
  className,
  onClick,
}: {
  label: string;
  icon: ReactNode;
  disabled?: boolean;
  className?: string;
  onClick: () => void;
}) {
  return (
    <Tooltip content={label}>
      <Button
        type="button"
        iconOnly
        variant="ghost"
        size="sm"
        aria-label={label}
        disabled={disabled}
        className={className}
        onClick={onClick}
      >
        {icon}
      </Button>
    </Tooltip>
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
