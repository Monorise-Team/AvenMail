"use client";

import { decodeText, errorMessage, fileDetails, fileLabel, previewType, type MailFile } from "@aven/client/display";
import { Button, cn, Dialog, EmptyState, Skeleton } from "@monorise-team/ui";
import { ChevronLeft, ChevronRight, Download, ZoomIn, ZoomOut } from "lucide-react";
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { useFileContent, useFileSource } from "../lib/attachments.js";
import { FileIcon } from "./FileIcon.js";

/** Tyle tekstu pokazujemy z długiego pliku, np. dziennika zdarzeń; całość zostaje do pobrania. */
const TEXT_LIMIT = 512 * 1024;

/** Punkt powiększonego zdjęcia, który ma być na środku, w ułamkach jego szerokości i wysokości. */
interface Zoom {
  x: number;
  y: number;
}

function Picture({
  file,
  content,
  zoom,
  onZoom,
  onBroken,
}: {
  file: MailFile;
  content: ArrayBuffer;
  zoom: Zoom | null;
  onZoom: (zoom: Zoom | null) => void;
  onBroken: () => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const source = useFileSource(file, content);

  useLayoutEffect(() => {
    const box = stage.current;
    const image = box?.querySelector("img");
    if (!box || !image || !zoom) return;
    const { naturalWidth, naturalHeight } = image;
    const fitted = Math.min(naturalWidth, box.clientWidth, (box.clientHeight * naturalWidth) / naturalHeight);
    // Pełny rozmiar zdjęcia, ale zawsze wyraźnie więcej niż przed chwilą i nie do pojedynczych pikseli
    image.style.width = `${Math.min(Math.max(naturalWidth, fitted * 2), fitted * 5)}px`;
    box.scrollTo(zoom.x * image.offsetWidth - box.clientWidth / 2, zoom.y * image.offsetHeight - box.clientHeight / 2);
    return () => {
      image.style.width = "";
    };
  }, [zoom]);

  function toggle(event: MouseEvent<HTMLImageElement>) {
    if (zoom) return onZoom(null);
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    onZoom({ x: (event.clientX - left) / width, y: (event.clientY - top) / height });
  }

  return (
    <div ref={stage} className="flex size-full overflow-auto">
      {/* Klawiatura ma ten sam wybór w przycisku „Powiększ” */}
      <img
        ref={source}
        alt={file.name}
        className={cn("m-auto", zoom ? "max-w-none cursor-zoom-out" : "max-h-full max-w-full cursor-zoom-in")}
        onClick={toggle}
        onError={onBroken}
      />
    </div>
  );
}

function PdfPages({ file, content }: { file: MailFile; content: ArrayBuffer }) {
  return <iframe ref={useFileSource(file, content)} title={file.name} className="size-full border-0" />;
}

function PlainText({ content }: { content: ArrayBuffer }) {
  return (
    // Długi tekst przewija się w tym polu, więc musi dać się na nim ustawić klawiaturą
    <pre tabIndex={0} className="size-full overflow-auto p-4 font-mono text-xs whitespace-pre-wrap outline-none">
      {decodeText(content.slice(0, TEXT_LIMIT))}
      {content.byteLength > TEXT_LIMIT ? "\n\n…\nTo początek pliku. Całość jest po pobraniu." : null}
    </pre>
  );
}

/** Podgląd pliku na całe okno: zdjęcie z powiększeniem, PDF albo tekst; strzałki przechodzą między plikami. */
export function AttachmentPreview({
  accountId,
  files,
  current,
  status,
  downloading,
  action,
  onChange,
  onDownload,
  onClose,
}: {
  accountId: string;
  /** Tylko pliki z podglądem (`previewType`). */
  files: readonly MailFile[];
  current: MailFile;
  /** Wynik ostatniego pobrania na urządzenie. */
  status: { text: string; failed: boolean } | null;
  downloading: boolean;
  /** Dodatkowe działanie obok „Pobierz”. */
  action?: ReactNode;
  onChange: (file: MailFile) => void;
  onDownload: (file: MailFile) => void;
  onClose: () => void;
}) {
  const [zoom, setZoom] = useState<Zoom | null>(null);
  const [broken, setBroken] = useState<string | null>(null);
  const { data, error, refetch, isFetching } = useFileContent(accountId, current, true);
  const type = previewType(current);
  const index = files.findIndex(({ key }) => key === current.key);

  function go(step: number) {
    const next = files[(index + step + files.length) % files.length];
    if (!next || next.key === current.key) return;
    setZoom(null);
    onChange(next);
  }

  function onKeyDown(event: KeyboardEvent) {
    // Skróty poczty, np. „R” i Escape, nie mogą zmieniać wiadomości pod podglądem
    event.stopPropagation();
    if (event.key === "ArrowRight") go(1);
    if (event.key === "ArrowLeft") go(-1);
  }

  const unsupported = broken === current.key || (type === "application/pdf" && navigator.pdfViewerEnabled === false);
  const download = (
    <Button variant="primary" size="md" icon={<Download />} disabled={downloading} onClick={() => onDownload(current)}>
      Pobierz
    </Button>
  );
  return (
    <div className="contents" onKeyDown={onKeyDown} role="presentation">
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        title={current.name}
        closeLabel="Zamknij podgląd"
        className="max-w-6xl"
        footer={
          <>
            <p
              role="status"
              className={cn(
                "mr-auto min-w-0 self-center text-xs",
                status?.failed ? "text-danger" : "text-text-secondary",
              )}
            >
              {status?.text ?? `${files.length > 1 ? `${index + 1} z ${files.length} · ` : ""}${fileDetails(current)}`}
            </p>
            {type?.startsWith("image/") && data && !unsupported ? (
              <Button
                variant="secondary"
                size="md"
                icon={zoom ? <ZoomOut /> : <ZoomIn />}
                aria-pressed={Boolean(zoom)}
                onClick={() => setZoom(zoom ? null : { x: 0.5, y: 0.5 })}
              >
                {zoom ? "Dopasuj" : "Powiększ"}
              </Button>
            ) : null}
            {action}
            {download}
          </>
        }
      >
        <div className="relative h-[calc(100dvh-11rem)] overflow-hidden rounded-row bg-bg-tertiary">
          {error ? (
            <EmptyState
              className="size-full justify-center"
              icon={<FileIcon file={current} />}
              title="Nie udało się pobrać pliku"
              description={errorMessage(error)}
              action={
                <Button variant="secondary" disabled={isFetching} onClick={() => void refetch()}>
                  Spróbuj ponownie
                </Button>
              }
            />
          ) : unsupported ? (
            <EmptyState
              className="size-full justify-center"
              icon={<FileIcon file={current} />}
              title="Tu nie da się pokazać tego pliku"
              description={`Pobierz go i otwórz w programie, który czyta ${fileLabel(current)}.`}
            />
          ) : !data ? (
            <Skeleton className="size-full rounded-row" aria-label="Pobieranie pliku" role="status" />
          ) : type === "application/pdf" ? (
            <PdfPages key={current.key} file={current} content={data} />
          ) : type === "text/plain" ? (
            <PlainText key={current.key} content={data} />
          ) : (
            <Picture
              key={current.key}
              file={current}
              content={data}
              zoom={zoom}
              onZoom={setZoom}
              onBroken={() => setBroken(current.key)}
            />
          )}
          {files.length > 1 ? (
            <>
              <Button
                iconOnly
                size="lg"
                className="mr-menu absolute top-1/2 left-3 -translate-y-1/2 rounded-full"
                aria-label="Poprzedni plik"
                onClick={() => go(-1)}
              >
                <ChevronLeft />
              </Button>
              <Button
                iconOnly
                size="lg"
                className="mr-menu absolute top-1/2 right-3 -translate-y-1/2 rounded-full"
                aria-label="Następny plik"
                onClick={() => go(1)}
              >
                <ChevronRight />
              </Button>
            </>
          ) : null}
        </div>
      </Dialog>
    </div>
  );
}
