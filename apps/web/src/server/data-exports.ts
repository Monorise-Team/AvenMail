import "server-only";
import { SECURITY_LABELS } from "@aven/client/display";
import { AVENMAIL_PERMISSIONS } from "@aven/contracts";
import type { PrismaClient } from "@aven/db";
import type { CoreClient } from "@monorise-team/sdk";
import {
  createDataExports,
  type DataExportJob,
  type DataExports,
  type ExportColumn,
  type ExportWriter,
} from "@monorise-team/sdk/exports";
import { loadPeople, readCompanyMailboxes, type CompanyMailbox } from "./company-mailboxes";
import { config } from "./config";
import { getDataRequestsCoreClient, getMachineCoreClient } from "./core";
import { getDb } from "./db";

/**
 * Część AvenMail w eksporcie danych firmy (K-26, ADR-0120): podłączone skrzynki wszystkich osób, bez haseł.
 * Wiadomości AvenMail nie przechowuje, zostają na serwerze poczty firmy.
 * Nową tabelę w bazie dopisz tutaj albo do `NOT_EXPORTED_MODELS`; pilnuje tego test.
 */

export const EXPORTED_MODELS = ["MailAccount"] as const;

/** Tabele, których celowo nie ma w eksporcie, z powodem. */
export const NOT_EXPORTED_MODELS: Readonly<Record<string, string>> = {
  Session: "sesje i zaszyfrowane tokeny",
  EventFeedCursor: "stan techniczny odbioru zdarzeń",
  ProcessedEvent: "stan techniczny odbioru zdarzeń",
  PersonRemoval: "stan zleceń, które eksportuje Core",
  CompanyRemoval: "znacznik firmy, której dane już usunięto",
};

export interface CollectOptions {
  readonly db: PrismaClient;
  readonly core: Pick<CoreClient, "listProductDirectoryEmployees">;
  readonly pageSize?: number;
}

/** Zapisuje wszystkie dane jednej firmy do archiwum eksportu. */
export async function collectCompanyData(
  writer: ExportWriter,
  { organizationId }: DataExportJob,
  signal: AbortSignal,
  { db, core, pageSize }: CollectOptions,
): Promise<void> {
  const people = await loadPeople(core, organizationId, signal);
  const columns: readonly ExportColumn<CompanyMailbox>[] = [
    { key: "id", label: "Identyfikator", value: (row) => row.id },
    { key: "employee", label: "Osoba", value: (row) => people.get(row.userId)?.name },
    { key: "employeeId", label: "Identyfikator osoby", value: (row) => people.get(row.userId)?.employeeId },
    { key: "accountId", label: "Identyfikator konta", value: (row) => row.userId },
    { key: "email", label: "Adres e-mail", value: (row) => row.email },
    { key: "displayName", label: "Nazwa nadawcy", value: (row) => row.displayName },
    { key: "signature", label: "Podpis (HTML)", value: (row) => row.signatureHtml },
    { key: "username", label: "Login do serwera", value: (row) => row.username },
    { key: "imapHost", label: "Serwer IMAP", value: (row) => row.imapHost },
    { key: "imapPort", label: "Port IMAP", value: (row) => row.imapPort },
    { key: "imapSecurity", label: "Szyfrowanie IMAP", value: (row) => SECURITY_LABELS[row.imapSecurity] },
    { key: "smtpHost", label: "Serwer SMTP", value: (row) => row.smtpHost },
    { key: "smtpPort", label: "Port SMTP", value: (row) => row.smtpPort },
    { key: "smtpSecurity", label: "Szyfrowanie SMTP", value: (row) => SECURITY_LABELS[row.smtpSecurity] },
    { key: "createdAt", label: "Data podłączenia", value: (row) => row.createdAt },
    { key: "updatedAt", label: "Ostatnia zmiana", value: (row) => row.updatedAt },
  ];
  await writer.addTable<CompanyMailbox>({
    name: "skrzynki",
    description: "Podłączone skrzynki wszystkich osób, bez haseł. Wiadomości są na serwerze poczty, nie w AvenMail",
    columns,
    rows: readCompanyMailboxes(db, organizationId, { pageSize, signal }),
  });
}

export function createAvenMailDataExports(): DataExports {
  return createDataExports({
    core: getDataRequestsCoreClient(),
    productKey: AVENMAIL_PERMISSIONS.product,
    title: "AvenMail",
    collect: (writer, job, signal) =>
      collectCompanyData(writer, job, signal, { db: getDb(), core: getMachineCoreClient() }),
    intervalMs: config.dataExportsIntervalMs,
    onError: (error, job) => {
      console.warn(
        `[avenmail.data-exports] Eksport ${job?.exportId ?? "(odbiór z Core)"} wróci później:`,
        error instanceof Error ? error.message : error,
      );
    },
  });
}

// Jedna pętla na proces, także przy osobnych kopiach modułów w Next.js i przeładowaniu w development.
const processGlobal = globalThis as typeof globalThis & { __avenmailDataExports?: DataExports };

/** Przygotowuje części eksportu zlecone przez Core, gdy `config.dataExportsIntervalMs > 0`. */
export function startDataExports(): void {
  if (processGlobal.__avenmailDataExports || config.dataExportsIntervalMs <= 0) return;
  processGlobal.__avenmailDataExports = createAvenMailDataExports();
  processGlobal.__avenmailDataExports.start();
}

/** Sprawdza zlecenia od razu, po zdarzeniu `organization.data_export.requested`. */
export function wakeDataExports(): void {
  processGlobal.__avenmailDataExports?.wake();
}
