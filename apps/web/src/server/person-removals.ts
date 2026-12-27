import "server-only";
import { AVENMAIL_PERMISSIONS } from "@aven/contracts";
import { applyPersonRemovalScope, isCompanyRemoved, type PrismaClient, type Tx } from "@aven/db";
import { createPersonRemovals, type PersonRemoval, type PersonRemovals } from "@monorise-team/sdk";
import { config } from "./config";
import { getDataRequestsCoreClient } from "./core";
import { getDb } from "./db";

/**
 * Usunięcie danych osoby (K-26, ADR-0120). Core zastępuje imię i nazwisko wpisem „Usunięta osoba #1”, a AvenMail usuwa
 * jej podłączone skrzynki razem z hasłami, osobiste szablony, zaufanych nadawców i sesje. Szablony firmowe zostają, bo
 * nie mają autora. Wiadomości leżą na serwerze poczty, więc nic się z nimi nie dzieje. Niczego nie trzeba przechowywać
 * z mocy prawa, więc całość dzieje się od razu.
 */

export interface RemovedPerson {
  readonly requestId: string;
  readonly organizationId: string;
  readonly employeeId: string;
  /** Dawne konto osoby; `null`, gdy go nie miała. */
  readonly accountId: string | null;
}

/**
 * Usuwa dane osoby w transakcji odbioru zdarzenia i zapisuje zlecenie. Core dowie się o wyniku z pętli w tle
 * (`startPersonRemovals`). Powtórzone zlecenie i zlecenie firmy, której dane już usunięto, nic nie zmieniają.
 */
export async function removePersonInTx(
  tx: Pick<Tx, "$executeRaw" | "$queryRaw">,
  { requestId, organizationId, employeeId, accountId }: RemovedPerson,
): Promise<void> {
  if (await isCompanyRemoved(tx, organizationId)) return;
  if (accountId !== null) await applyPersonRemovalScope(tx, { organizationId, userId: accountId });
  const added = await tx.$executeRaw`
    INSERT INTO "public"."person_removals" ("request_id", "organization_id", "employee_id", "account_id")
    VALUES (${requestId}::uuid, ${organizationId}::uuid, ${employeeId}::uuid, ${accountId}::uuid)
    ON CONFLICT DO NOTHING`;
  if (added === 0 || accountId === null) return;

  await tx.$executeRaw`DELETE FROM "public"."mail_accounts"
    WHERE "organization_id" = ${organizationId}::uuid AND "user_id" = ${accountId}::uuid`;
  await tx.$executeRaw`DELETE FROM "public"."mail_templates"
    WHERE "organization_id" = ${organizationId}::uuid AND "user_id" = ${accountId}::uuid`;
  await tx.$executeRaw`DELETE FROM "public"."trusted_senders"
    WHERE "organization_id" = ${organizationId}::uuid AND "user_id" = ${accountId}::uuid`;
  await tx.$executeRaw`DELETE FROM "auth"."sessions" WHERE "user_id" = ${accountId}::uuid`;
}

/** Zlecenia usunięcia danych w bazie AvenMail dla `createPersonRemovals`; nic nie zostaje, więc nic nie wygasa. */
export function createPersonRemovalStore(db: PrismaClient) {
  return {
    listExpired: async () => [],
    purge: async () => {},
    listUnconfirmed: async (): Promise<PersonRemoval[]> => {
      const rows = await db.personRemoval.findMany({ where: { confirmedAt: null }, orderBy: { requestId: "asc" } });
      return rows.map(({ requestId, organizationId, employeeId }) => ({
        requestId,
        organizationId,
        employeeId,
        retention: null,
      }));
    },
    markConfirmed: async ({ requestId }: PersonRemoval) => {
      await db.personRemoval.update({ where: { requestId }, data: { confirmedAt: new Date() } });
    },
  };
}

export function createAvenMailPersonRemovals(db: PrismaClient = getDb()): PersonRemovals {
  return createPersonRemovals({
    core: getDataRequestsCoreClient(),
    productKey: AVENMAIL_PERMISSIONS.product,
    store: createPersonRemovalStore(db),
    intervalMs: config.personRemovalsIntervalMs,
    onError: (error, removal) => {
      console.warn(
        `[avenmail.person-removals] Zlecenie ${removal?.requestId ?? "(odczyt z bazy)"} wróci później:`,
        error instanceof Error ? error.message : error,
      );
    },
  });
}

// Jedna pętla na proces, także przy osobnych kopiach modułów w Next.js i przeładowaniu w development.
const processGlobal = globalThis as typeof globalThis & { __avenmailStopPersonRemovals?: (() => void) | null };

/** Potwierdza zlecenia w Core, gdy `config.personRemovalsIntervalMs > 0`. */
export function startPersonRemovals(): void {
  if (processGlobal.__avenmailStopPersonRemovals || config.personRemovalsIntervalMs <= 0) return;
  processGlobal.__avenmailStopPersonRemovals = createAvenMailPersonRemovals().start();
}
