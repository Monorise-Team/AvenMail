import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "./generated/prisma/client.js";

export * from "./generated/prisma/enums.js";
export { Prisma, PrismaClient } from "./generated/prisma/client.js";
export type * from "./generated/prisma/models.js";
export { uuidv7 } from "./ids.js";

/** Klient transakcji: to samo API co PrismaClient, bez metod sterujących połączeniem. */
export type Tx = Prisma.TransactionClient;

/**
 * Klient bazy aven_mail. Serwer łączy się rolą aven_mail_app (bez uprawnień właściciela tabel i bez
 * BYPASSRLS), więc skrzynki są dostępne tylko przez withUser (ADR-0037).
 */
export function createDb(connectionString: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

/** Kto działa: konto Monorise i jego firma, zawsze z tokenu albo sesji Core, nigdy z treści żądania. */
export interface Actor {
  organizationId: string;
  userId: string;
  /** Operator w trybie wsparcia (ADR-0119): transakcja jest tylko do odczytu, więc baza odrzuci każdy zapis. */
  readOnly?: boolean;
}

/**
 * Działanie w imieniu osoby z firmy. Ustawia zmienne transakcji `app.organization_id` i `app.user_id`,
 * z których korzystają polityki RLS; po transakcji wartości znikają, więc nie przeciekają między
 * połączeniami z puli. Połączeń z serwerami poczty nie prowadzimy wewnątrz tej transakcji.
 */
export async function withUser<T>(db: PrismaClient, actor: Actor, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.$transaction(async (tx) => {
    if (actor.readOnly) await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    await tx.$executeRaw`SELECT set_config('app.organization_id', ${actor.organizationId}, true),
                                set_config('app.user_id', ${actor.userId}, true)`;
    return fn(tx);
  });
}

/**
 * Zmiana wspólnych rzeczy firmy (szablony firmowe i podpis firmowy) w imieniu osoby. Uprawnienie
 * `avenmail.templates.manage` serwer sprawdza wcześniej; bez tej transakcji baza odrzuci zapis (ADR-0129).
 */
export async function withCompanyWrite<T>(db: PrismaClient, actor: Actor, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withUser(db, actor, async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.company_write', 'on', true)`;
    return fn(tx);
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuid(value: string, label: string): string {
  if (!UUID.test(value)) throw new Error(`Nieprawidłowy UUID w ${label}`);
  return value;
}

/**
 * Odczyt danych wszystkich osób z jednej firmy: do eksportu danych (ADR-0120, firmę wskazuje Core w zleceniu) i dla
 * operatora w trybie wsparcia (ADR-0119, firma z jego sesji, tylko skrzynki). Transakcja jest tylko do odczytu.
 */
export async function withCompanyRead<T>(
  db: PrismaClient,
  organizationId: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  const validOrganizationId = assertUuid(organizationId, "organizationId");
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    await tx.$executeRaw`SELECT set_config('app.organization_id', ${validOrganizationId}, true),
                                set_config('app.user_id', '', true),
                                set_config('app.company_read', 'on', true)`;
    return fn(tx);
  });
}

// ── Usuwanie danych (K-26, ADR-0120) ────────────────────────────────────────────────────────────────

/** Najdłuższe usuwanie jednej tabeli dużej firmy. Zlecenie z Core ma 30 minut na całość. */
const COMPANY_REMOVAL_TIMEOUT_MS = 10 * 60_000;

const companyLockKey = (organizationId: string) => `avenmail:company:${assertUuid(organizationId, "organizationId")}`;

const personLockKey = ({ organizationId, userId }: Actor) =>
  `avenmail:person:${assertUuid(organizationId, "organizationId")}:${assertUuid(userId, "userId")}`;

/**
 * Ustawia bieżącą transakcję na usuwanie danych jednej osoby. Czeka na jej trwające zapisy, a następne odrzuci
 * `isActorRemoved`, gdy w `person_removals` jest już zlecenie.
 */
export async function applyPersonRemovalScope(tx: Pick<Tx, "$executeRaw">, actor: Actor): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${personLockKey(actor)}, 0))`;
  await tx.$executeRaw`SELECT set_config('app.organization_id', ${actor.organizationId}, true),
                              set_config('app.user_id', ${actor.userId}, true)`;
}

/**
 * Oznacza firmę jako usuwaną. Czeka na trwające zapisy tej firmy, a następne już ją pomijają (`isCompanyRemoved`).
 * Bez tego wpisu RLS nie pozwala usunąć danych firmy.
 */
export async function markCompanyRemoved(
  db: PrismaClient,
  { organizationId, requestId }: { readonly organizationId: string; readonly requestId: string },
): Promise<void> {
  const lockKey = companyLockKey(organizationId);
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
    await tx.$executeRaw`
      INSERT INTO "public"."company_removals" ("organization_id", "request_id")
      VALUES (${organizationId}::uuid, ${assertUuid(requestId, "requestId")}::uuid)
      ON CONFLICT DO NOTHING`;
  });
}

/** Czy dane firmy już usunięto. Blokada do końca transakcji sprawia, że usuwanie poczeka na jej zapisy. */
export async function isCompanyRemoved(
  tx: Pick<Tx, "$executeRaw" | "$queryRaw">,
  organizationId: string,
): Promise<boolean> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended(${companyLockKey(organizationId)}, 0))`;
  const rows = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM "public"."company_removals" WHERE "organization_id" = ${organizationId}::uuid`;
  return rows.length > 0;
}

/**
 * Czy dane tej osoby albo jej firmy już usunięto. Sprawdza to każdy zapis nowych danych osoby: uprawnienie mogło być
 * sprawdzone przed usunięciem, np. gdy podłączanie skrzynki czekało na serwer poczty.
 */
export async function isActorRemoved(tx: Pick<Tx, "$executeRaw" | "$queryRaw">, actor: Actor): Promise<boolean> {
  if (await isCompanyRemoved(tx, actor.organizationId)) return true;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended(${personLockKey(actor)}, 0))`;
  const rows = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM "public"."person_removals"
    WHERE "organization_id" = ${actor.organizationId}::uuid AND "account_id" = ${actor.userId}::uuid`;
  return rows.length > 0;
}

/**
 * Usuwanie wszystkich danych jednej firmy. RLS pozwala wtedy tylko czytać i usuwać wiersze firmy oznaczonej przez
 * `markCompanyRemoved`.
 */
export async function withCompanyRemoval<T>(
  db: PrismaClient,
  organizationId: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  const validOrganizationId = assertUuid(organizationId, "organizationId");
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.organization_id', ${validOrganizationId}, true),
                                  set_config('app.user_id', '', true),
                                  set_config('app.company_removal', 'on', true)`;
      return fn(tx);
    },
    { timeout: COMPANY_REMOVAL_TIMEOUT_MS },
  );
}
