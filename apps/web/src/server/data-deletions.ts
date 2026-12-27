import "server-only";
import { AVENMAIL_PERMISSIONS } from "@aven/contracts";
import { markCompanyRemoved, withCompanyRemoval, type PrismaClient, type Tx } from "@aven/db";
import { createDataDeletions, type DataDeletionJob, type DataDeletions } from "@monorise-team/sdk";
import { config } from "./config";
import { getDataRequestsCoreClient } from "./core";
import { getDb } from "./db";

/**
 * Usunięcie danych firmy po końcu umowy (K-26, ADR-0120). Core zleca je 30 dni po zakończeniu umowy, a bez
 * potwierdzenia AvenMail nie usunie firmy u siebie. Nową tabelę dopisz tutaj albo do `KEPT_MODELS`; pilnuje tego test.
 */

/** Tabele z danymi firmy w kolejności usuwania. */
const DELETE_BY_MODEL = {
  Session: (tx, where) => tx.session.deleteMany({ where }),
  MailAccount: (tx, where) => tx.mailAccount.deleteMany({ where }),
  MailTemplate: (tx, where) => tx.mailTemplate.deleteMany({ where }),
  CompanySignature: (tx, where) => tx.companySignature.deleteMany({ where }),
  TrustedSender: (tx, where) => tx.trustedSender.deleteMany({ where }),
  PersonRemoval: (tx, where) => tx.personRemoval.deleteMany({ where }),
} satisfies Record<string, (tx: Tx, where: { organizationId: string }) => Promise<unknown>>;

export const DELETED_MODELS = Object.keys(DELETE_BY_MODEL);

/** Tabele, które zostają, z powodem. */
export const KEPT_MODELS: Readonly<Record<string, string>> = {
  CompanyRemoval: "znacznik usuniętej firmy, który zatrzymuje spóźnione zapisy",
  EventFeedCursor: "miejsce w kanale zdarzeń wspólne dla wszystkich firm",
  ProcessedEvent: "losowe identyfikatory zdarzeń bez firmy i osoby",
};

/**
 * Usuwa wszystkie dane jednej firmy. Każda tabela ma osobną transakcję, więc przerwana próba niczego nie cofa,
 * a następna usuwa resztę. Brak danych to sukces.
 */
export async function deleteCompanyData(
  db: PrismaClient,
  { organizationId, requestId }: Pick<DataDeletionJob, "organizationId" | "requestId">,
  signal?: AbortSignal,
): Promise<void> {
  // Od tej chwili nikt nic już nie zapisze dla tej firmy
  await markCompanyRemoved(db, { organizationId, requestId });
  for (const deleteRows of Object.values(DELETE_BY_MODEL)) {
    signal?.throwIfAborted();
    await withCompanyRemoval(db, organizationId, (tx) => deleteRows(tx, { organizationId }));
  }
}

export function createAvenMailDataDeletions(): DataDeletions {
  return createDataDeletions({
    core: getDataRequestsCoreClient(),
    productKey: AVENMAIL_PERMISSIONS.product,
    deleteCompany: (job, signal) => deleteCompanyData(getDb(), job, signal),
    intervalMs: config.dataDeletionsIntervalMs,
    onError: (error, job) => {
      console.warn(
        `[avenmail.data-deletions] Zlecenie ${job?.requestId ?? "(odbiór z Core)"} wróci później:`,
        error instanceof Error ? error.message : error,
      );
    },
  });
}

// Jedna pętla na proces, także przy osobnych kopiach modułów w Next.js i przeładowaniu w development.
const processGlobal = globalThis as typeof globalThis & { __avenmailDataDeletions?: DataDeletions };

/** Usuwa dane firm na zlecenie Core, gdy `config.dataDeletionsIntervalMs > 0`. */
export function startDataDeletions(): void {
  if (processGlobal.__avenmailDataDeletions || config.dataDeletionsIntervalMs <= 0) return;
  processGlobal.__avenmailDataDeletions = createAvenMailDataDeletions();
  processGlobal.__avenmailDataDeletions.start();
}

/** Sprawdza zlecenia od razu, po zdarzeniu `organization.data_deletion.requested`. */
export function wakeDataDeletions(): void {
  processGlobal.__avenmailDataDeletions?.wake();
}
