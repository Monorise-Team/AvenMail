import "server-only";
import { AVENMAIL_PERMISSIONS } from "@aven/contracts";
import { withCompanyRead, type MailAccountModel, type PrismaClient, type Tx } from "@aven/db";
import { CoreApiError, paginate, type CoreClient } from "@monorise-team/sdk";

/**
 * Dane wszystkich osób z jednej firmy: skrzynki dla eksportu danych (ADR-0120) i trybu wsparcia (ADR-0119), a reszta
 * tylko dla eksportu.
 */

const DEFAULT_PAGE_SIZE = 500;

/** Skrzynka bez hasła: baza go tu nawet nie odczytuje. */
export type CompanyMailbox = Omit<MailAccountModel, "passwordCiphertext">;

export interface Person {
  readonly employeeId: string;
  readonly name: string;
}

export interface ReadRowsOptions {
  readonly pageSize?: number;
  readonly signal?: AbortSignal;
}

/**
 * Osoby według konta. Gdy dostęp firmy do AvenMail już się skończył, Core ich nie poda, więc zostają same
 * identyfikatory kont, które w eksporcie łączą się z plikiem `konta` z części Core.
 */
export async function loadPeople(
  core: Pick<CoreClient, "listProductDirectoryEmployees">,
  organizationId: string,
  signal?: AbortSignal,
): Promise<ReadonlyMap<string, Person>> {
  const people = new Map<string, Person>();
  try {
    for await (const { id, accountId, firstName, lastName } of paginate(core.listProductDirectoryEmployees, {
      path: { productKey: AVENMAIL_PERMISSIONS.product },
      query: { organizationId, limit: 100 },
      signal,
    })) {
      if (accountId) people.set(accountId, { employeeId: id, name: `${firstName} ${lastName}`.trim() });
    }
  } catch (error) {
    if (!(error instanceof CoreApiError) || (error.status !== 403 && error.status !== 404)) throw error;
  }
  return people;
}

interface Page {
  readonly where: { organizationId: string; id?: { gt: string } };
  readonly orderBy: { id: "asc" };
  readonly take: number;
}

/** Wiersze stronami, każda w krótkiej transakcji, żeby duża firma nie zajęła pamięci ani połączenia z bazą. */
export async function* readCompanyRows<T extends { id: string }>(
  db: PrismaClient,
  organizationId: string,
  findPage: (tx: Tx, page: Page) => Promise<T[]>,
  { pageSize = DEFAULT_PAGE_SIZE, signal }: ReadRowsOptions = {},
): AsyncGenerator<T> {
  let after: string | undefined;
  do {
    signal?.throwIfAborted();
    const where = { organizationId, ...(after && { id: { gt: after } }) };
    const rows = await withCompanyRead(db, organizationId, (tx) =>
      findPage(tx, { where, orderBy: { id: "asc" }, take: pageSize }),
    );
    yield* rows;
    after = rows.length === pageSize ? rows.at(-1)?.id : undefined;
  } while (after);
}

export const readCompanyMailboxes = (
  db: PrismaClient,
  organizationId: string,
  options?: ReadRowsOptions,
): AsyncGenerator<CompanyMailbox> =>
  readCompanyRows(
    db,
    organizationId,
    (tx, page) => tx.mailAccount.findMany({ ...page, omit: { passwordCiphertext: true } }),
    options,
  );
