"use client";

import { ApiError } from "@aven/client";
import {
  decodeSourcePreview,
  emlFileName,
  errorMessage,
  formatAddresses,
  formatAuthenticationCheck,
  formatSize,
  readerDate,
  senderVerdict,
} from "@aven/client/display";
import { Banner, Button, cn, Dialog, EmptyState, Skeleton, useToast } from "@monorise-team/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Code2, Copy, Download, RefreshCw, ShieldAlert, ShieldCheck, ShieldQuestionMark } from "lucide-react";
import { useEffect, useState } from "react";
import { COPY_FAILED, copyText } from "../lib/clipboard.js";
import { useMailClient } from "../lib/context.js";

const SOURCE_TOO_LARGE_MESSAGE = "Wiadomość jest za duża, aby pobrać jej źródło. Limit to 25 MB.";

function sourceErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.code === "PAYLOAD_TOO_LARGE") {
    return SOURCE_TOO_LARGE_MESSAGE;
  }
  return errorMessage(error);
}

function DetailRow({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="grid grid-cols-[9rem_1fr] items-baseline gap-x-3 gap-y-0.5 max-[480px]:grid-cols-1">
      <dt className="text-xs text-text-tertiary">{label}</dt>
      <dd className={cn("min-w-0 break-words text-text-primary", mono && "font-mono text-xs break-all")}>{value}</dd>
    </div>
  );
}

/** Okno szczegółów wiadomości: werdykt sprawdzenia nadawcy, nagłówki, podgląd źródła i pobieranie `.eml`. */
export function MessageDetailsDialog({
  open,
  onOpenChange,
  accountId,
  folder,
  uid,
  subject,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accountId: string;
  folder: string;
  uid: number;
  subject: string;
}) {
  const { client, saveFile } = useMailClient();
  const queryClient = useQueryClient();
  const [showSource, setShowSource] = useState(false);
  const [copied, setCopied] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const details = useQuery({
    queryKey: ["message-details", accountId, folder, uid],
    queryFn: () => client.mail.messageDetails(accountId, folder, uid),
    enabled: open,
    staleTime: 5 * 60_000,
  });

  const source = useQuery({
    queryKey: ["message-source", accountId, folder, uid],
    queryFn: () => client.mail.messageSource(accountId, folder, uid),
    enabled: open && showSource,
    staleTime: 5 * 60_000,
  });

  const download = useMutation({
    mutationFn: async () => {
      const data = await queryClient.fetchQuery({
        queryKey: ["message-source", accountId, folder, uid],
        queryFn: () => client.mail.messageSource(accountId, folder, uid),
        staleTime: 5 * 60_000,
      });
      return saveFile(emlFileName(subject, uid), data);
    },
  });

  const data = details.data;
  const verdict = data ? senderVerdict(data.authentication, data.from?.address) : null;
  const verdictIcon =
    verdict?.tone === "success" ? (
      <ShieldCheck aria-hidden />
    ) : verdict?.tone === "warning" ? (
      <ShieldAlert aria-hidden />
    ) : (
      <ShieldQuestionMark aria-hidden />
    );
  const preview = source.data ? decodeSourcePreview(source.data) : null;

  async function copySource() {
    if (!preview) return;
    if (await copyText(preview.text)) setCopied(true);
    else toast(COPY_FAILED);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Szczegóły wiadomości" className="max-w-2xl">
      {details.isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Wczytywanie szczegółów wiadomości">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      ) : details.error || !data ? (
        <EmptyState
          icon={<ShieldAlert />}
          title="Nie udało się pobrać szczegółów"
          description={errorMessage(details.error)}
          action={
            <Button variant="primary" icon={<RefreshCw aria-hidden />} onClick={() => void details.refetch()}>
              Spróbuj ponownie
            </Button>
          }
        />
      ) : (
        <div className="flex max-h-[75vh] flex-col gap-4 overflow-y-auto pr-1">
          {verdict ? (
            <Banner tone={verdict.tone} icon={verdictIcon} title={verdict.title} message={verdict.description} />
          ) : null}

          <dl className="flex flex-col gap-2 text-sm">
            <DetailRow label="Od" value={data.from ? formatAddresses([data.from]) : "brak"} />
            {data.sender ? <DetailRow label="Wysłane przez" value={formatAddresses([data.sender])} /> : null}
            {data.replyTo.length ? <DetailRow label="Odpowiedz do" value={formatAddresses(data.replyTo)} /> : null}
            {data.returnPath ? <DetailRow label="Adres zwrotny" value={data.returnPath} mono /> : null}
            <DetailRow label="Do" value={data.to.length ? formatAddresses(data.to) : "brak"} />
            {data.cc.length ? <DetailRow label="DW" value={formatAddresses(data.cc)} /> : null}
            <DetailRow label="Data wysłania" value={data.date ? readerDate(data.date) : "brak"} />
            <DetailRow label="Odebrano" value={data.receivedAt ? readerDate(data.receivedAt) : "brak"} />
            {data.messageId ? <DetailRow label="Identyfikator" value={data.messageId} mono /> : null}
            <DetailRow label="Rozmiar" value={formatSize(data.size)} />
            {data.mailer ? <DetailRow label="Program pocztowy" value={data.mailer} /> : null}
          </dl>

          <section
            aria-label="Uwierzytelnienie nadawcy"
            className="mr-row flex flex-col gap-2 border border-border-secondary bg-bg-secondary px-3.5 py-3"
          >
            <h3 className="text-xs font-semibold text-text-secondary">Uwierzytelnienie nadawcy</h3>
            <dl className="flex flex-col gap-1.5 text-xs">
              <DetailRow label="SPF" value={formatAuthenticationCheck(data.authentication?.spf)} mono />
              <DetailRow label="DKIM" value={formatAuthenticationCheck(data.authentication?.dkim)} mono />
              <DetailRow label="DMARC" value={formatAuthenticationCheck(data.authentication?.dmarc)} mono />
              <DetailRow label="Serwer sprawdzający" value={data.authentication?.server ?? "brak"} mono />
            </dl>
          </section>

          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              icon={<Code2 aria-hidden />}
              onClick={() => setShowSource((current) => !current)}
            >
              {showSource ? "Ukryj źródło" : "Pokaż źródło"}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              icon={<Download aria-hidden />}
              disabled={download.isPending}
              onClick={() => download.mutate()}
            >
              {download.isPending ? "Pobieranie…" : "Pobierz .eml"}
            </Button>
          </div>

          {download.error || download.data ? (
            <p role="status" className={cn("text-xs", download.error ? "text-danger" : "text-text-tertiary")}>
              {download.error ? sourceErrorMessage(download.error) : `Zapisano w folderze Pobrane: ${download.data}`}
            </p>
          ) : null}

          {showSource ? (
            <div className="flex flex-col gap-2">
              {source.isPending ? (
                <div className="flex flex-col gap-2" aria-busy="true" aria-label="Wczytywanie źródła wiadomości">
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-5/6" />
                  <Skeleton className="h-4 w-4/6" />
                </div>
              ) : source.error || !preview ? (
                <Banner
                  tone="danger"
                  message={sourceErrorMessage(source.error)}
                  action={{ label: "Spróbuj ponownie", onClick: () => void source.refetch() }}
                />
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-text-tertiary">
                      {preview.truncated
                        ? "Wyświetlono pierwsze 500 KB. Resztę znajdziesz w pobranym pliku .eml."
                        : "Surowe źródło wiadomości"}
                    </span>
                    <Button
                      variant="ghost"
                      size="xs"
                      icon={copied ? <Check aria-hidden /> : <Copy aria-hidden />}
                      onClick={() => void copySource()}
                    >
                      {copied ? "Skopiowano" : "Kopiuj"}
                    </Button>
                  </div>
                  <pre className="mr-row max-h-72 overflow-auto border border-border-secondary bg-bg-secondary p-3 font-mono text-xs break-all whitespace-pre-wrap text-text-primary">
                    {preview.text}
                  </pre>
                </>
              )}
            </div>
          ) : null}
        </div>
      )}
    </Dialog>
  );
}
