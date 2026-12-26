import "server-only";
import { AVENMAIL_PERMISSIONS } from "@aven/contracts";
import { withCompanyRead, type MailAccountModel, type PrismaClient } from "@aven/db";
import { CoreApiError, paginate, type CoreClient } from "@monorise-team/sdk";

/**
 * Skrzynki wszystkich osób z jednej firmy, wspólne dla eksportu danych (ADR-0120) i trybu wsparcia (ADR-0119).
 */

const DEFAULT_PAGE_SIZE = 500;

/** Skrzynka bez hasła: baza go tu nawet nie odczytuje. */
export type CompanyMailbox = Omit<MailAccountModel, "passwordCiphertext">;

export interface Person {
  readonly employeeId: string;
  readonly name: string;
}

export interface ReadMailboxesOptions {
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

/** Skrzynki stronami, każda w krótkiej transakcji, żeby duża firma nie zajęła pamięci ani połączenia z bazą. */
export async function* readCompanyMailboxes(
  db: PrismaClient,
  organizationId: string,
  { pageSize = DEFAULT_PAGE_SIZE, signal }: ReadMailboxesOptions = {},
): AsyncGenerator<CompanyMailbox> {
  let after: string | undefined;
  do {
    signal?.throwIfAborted();
    const page = await withCompanyRead(db, organizationId, (tx) =>
      tx.mailAccount.findMany({
        where: { organizationId, ...(after && { id: { gt: after } }) },
        omit: { passwordCiphertext: true },
        orderBy: { id: "asc" },
        take: pageSize,
      }),
    );
    yield* page;
    after = page.length === pageSize ? page.at(-1)?.id : undefined;
  } while (after);
}
