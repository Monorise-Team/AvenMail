"use client";

import {
  attachmentsLabel,
  draftFiles,
  fileDetails,
  formatSize,
  messageFiles,
  pictureThumbnails,
  previewType,
  type DraftAttachment,
  type MailFile,
} from "@aven/client/display";
import type { Message } from "@aven/contracts";
import { Button, cn, Skeleton } from "@monorise-team/ui";
import { Download, X } from "lucide-react";
import { useState, type ReactNode, type Ref } from "react";
import { useDownload, useFileContent, useFileSource, useSeen } from "../lib/attachments.js";
import { AttachmentPreview } from "./AttachmentPreview.js";
import { FileIcon } from "./FileIcon.js";

/** Miniatury jednej wiadomości pobierają się same, dopóki zdjęcia mają razem najwyżej tyle. */
const THUMBNAILS_LIMIT = 40 * 1024 * 1024;

/** Okładka pliku: miniatura zdjęcia, a dla innych plików i do czasu pobrania ikona rodzaju. */
export function FileCover({
  file,
  frame,
  image,
  loading,
  iconClass,
}: {
  file: MailFile;
  /** Element, po którym widać, że okładka jest już na ekranie (`useSeen`). */
  frame: Ref<HTMLSpanElement>;
  /** Wstawia miniaturę do `<img>`; bez niej zostaje ikona. */
  image: ((element: HTMLImageElement | null) => (() => void) | undefined) | undefined;
  loading: boolean;
  iconClass?: string;
}) {
  const [broken, setBroken] = useState(false);
  return (
    <span ref={frame} className="relative grid size-full place-items-center overflow-hidden">
      {image && !broken ? (
        // Nazwa pliku jest na przycisku obok, więc czytnik ekranu nie powtarza jej przy miniaturze
        <img
          ref={image}
          alt=""
          draggable={false}
          className="mr-enter absolute inset-0 size-full object-cover"
          onError={() => setBroken(true)}
        />
      ) : loading ? (
        <Skeleton className="size-full rounded-none" />
      ) : (
        <FileIcon file={file} className={iconClass} />
      )}
    </span>
  );
}

function Thumbnail({
  accountId,
  file,
  enabled,
  iconClass,
}: {
  accountId: string;
  file: MailFile;
  enabled: boolean;
  iconClass?: string;
}) {
  const { ref, seen } = useSeen<HTMLSpanElement>();
  const { data, isFetching } = useFileContent(accountId, file, enabled && seen);
  const source = useFileSource(file, data);
  return (
    <FileCover
      file={file}
      frame={ref}
      image={enabled && data ? source : undefined}
      loading={isFetching}
      iconClass={iconClass}
    />
  );
}

/** Kafelek pliku: okładka, nazwa i opis, a w rogu przycisk widoczny po najechaniu. */
export function FileTile({
  file,
  cover,
  label,
  disabled,
  corner,
  onOpen,
  children,
}: {
  file: MailFile;
  cover: ReactNode;
  label: string;
  disabled: boolean;
  corner?: ReactNode;
  onOpen: () => void;
  children: ReactNode;
}) {
  return (
    <li className="group relative">
      <button
        type="button"
        title={file.name}
        className="mr-card mr-strong flex w-full flex-col overflow-hidden text-left transition-colors hover:bg-bg-hover focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
        aria-label={label}
        disabled={disabled}
        onClick={onOpen}
      >
        <span className="aspect-[3/2] w-full bg-bg-tertiary">{cover}</span>
        <span className="flex w-full flex-col gap-0.5 px-3 py-2">
          <span className="truncate text-sm">{file.name}</span>
          {children}
        </span>
      </button>
      {corner}
    </li>
  );
}

/** Siatka kafelków; w wąskim oknie dwa obok siebie. */
export const FILE_GRID = "grid grid-cols-[repeat(auto-fill,minmax(min(10.5rem,45%),1fr))] gap-3";
/** Przycisk w rogu kafelka; na ekranie dotykowym widać go zawsze. */
export const FILE_CORNER =
  "mr-menu absolute top-2 right-2 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100";

/** Pliki pod wiadomością: kafelki z miniaturą albo ikoną. Kliknięcie otwiera podgląd, a bez podglądu pobiera plik. */
export function MessageAttachments({
  accountId,
  folder,
  message,
}: {
  accountId: string;
  folder: string;
  message: Message;
}) {
  const files = messageFiles(message, folder);
  const [preview, setPreview] = useState<string | null>(null);
  const { download, pending, status } = useDownload(() => accountId);
  if (!files.length) return null;
  const thumbnails = pictureThumbnails(files, THUMBNAILS_LIMIT);
  const previewed = files.find(({ key }) => key === preview);
  const busy = pending.length > 0;
  return (
    <section className="flex flex-col gap-3 border-t border-border-secondary pt-4">
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">
          {attachmentsLabel(files.length)}
          <span className="ml-2 text-xs font-normal text-text-tertiary">
            {formatSize(files.reduce((sum, { size }) => sum + size, 0))}
          </span>
        </h2>
        {files.length > 1 ? (
          <Button size="sm" variant="secondary" icon={<Download />} disabled={busy} onClick={() => download(files)}>
            {pending.length > 1 ? "Pobieranie…" : "Pobierz wszystkie"}
          </Button>
        ) : null}
      </div>
      <ul className={FILE_GRID} aria-label="Załączniki">
        {files.map((file) => {
          const shown = previewType(file) !== null;
          return (
            <FileTile
              key={file.key}
              file={file}
              cover={
                <Thumbnail accountId={accountId} file={file} enabled={thumbnails.has(file.key)} iconClass="size-14" />
              }
              label={`${shown ? "Pokaż" : "Pobierz"} ${file.name}, ${formatSize(file.size)}`}
              disabled={!shown && busy}
              onOpen={() => (shown ? setPreview(file.key) : download([file]))}
              corner={
                shown ? (
                  <Button
                    iconOnly
                    size="sm"
                    className={FILE_CORNER}
                    aria-label={`Pobierz ${file.name}`}
                    disabled={busy}
                    onClick={() => download([file])}
                  >
                    <Download />
                  </Button>
                ) : null
              }
            >
              <span className="truncate text-xs text-text-tertiary">
                {pending.includes(file) ? "Pobieranie…" : fileDetails(file)}
              </span>
            </FileTile>
          );
        })}
      </ul>
      <p role="status" className={cn("text-xs empty:hidden", status?.failed ? "text-danger" : "text-text-tertiary")}>
        {status?.text}
      </p>
      {previewed ? (
        <AttachmentPreview
          accountId={accountId}
          files={files.filter((file) => previewType(file) !== null)}
          current={previewed}
          status={status}
          downloading={busy}
          onChange={({ key }) => setPreview(key)}
          onDownload={(file) => download([file])}
          onClose={() => setPreview(null)}
        />
      ) : null}
    </section>
  );
}

/** Pliki przy pisanej wiadomości, z miniaturami; krzyżyk odpina plik. */
export function DraftAttachments({
  accountId,
  attachments,
  disabled,
  onRemove,
}: {
  accountId: string;
  attachments: readonly DraftAttachment[];
  disabled: boolean;
  onRemove: (attachment: DraftAttachment) => void;
}) {
  const [preview, setPreview] = useState<string | null>(null);
  const { download, pending, status } = useDownload(() => accountId);
  if (!attachments.length) return null;
  const files = draftFiles(attachments);
  const thumbnails = pictureThumbnails(files, THUMBNAILS_LIMIT);
  const previewed = files.find(({ key }) => key === preview);
  return (
    <>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-2" aria-label="Załączniki">
        {files.map((file, index) => {
          const content = (
            <>
              <span className="size-11 shrink-0 overflow-hidden rounded-control">
                <Thumbnail
                  accountId={accountId}
                  file={file}
                  enabled={thumbnails.has(file.key)}
                  iconClass="size-full rounded-control"
                />
              </span>
              <span className="flex min-w-0 flex-1 flex-col text-left">
                <span className="truncate text-sm">{file.name}</span>
                <span className="truncate text-xs text-text-tertiary">{fileDetails(file)}</span>
              </span>
            </>
          );
          return (
            <li key={file.key} className="mr-card mr-strong flex items-center gap-1 rounded-row pr-1">
              {previewType(file) ? (
                <button
                  type="button"
                  title={file.name}
                  aria-label={`Pokaż ${file.name}, ${formatSize(file.size)}`}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-row p-1.5 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
                  onClick={() => setPreview(file.key)}
                >
                  {content}
                </button>
              ) : (
                <span title={file.name} className="flex min-w-0 flex-1 items-center gap-3 p-1.5">
                  {content}
                </span>
              )}
              <Button
                iconOnly
                size="xs"
                variant="ghost"
                aria-label={`Usuń załącznik ${file.name}`}
                disabled={disabled}
                onClick={() => onRemove(attachments[index]!)}
              >
                <X />
              </Button>
            </li>
          );
        })}
      </ul>
      {previewed ? (
        <AttachmentPreview
          accountId={accountId}
          files={files.filter((file) => previewType(file) !== null)}
          current={previewed}
          status={status}
          downloading={pending.length > 0}
          onChange={({ key }) => setPreview(key)}
          onDownload={(file) => download([file])}
          onClose={() => setPreview(null)}
        />
      ) : null}
    </>
  );
}
