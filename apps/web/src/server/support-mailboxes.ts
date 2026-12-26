import "server-only";
import { AVENMAIL_PERMISSIONS, type SupportMailbox } from "@aven/contracts";
import { ApiFailure } from "./api";
import type { Caller } from "./auth";
import { loadPeople, readCompanyMailboxes } from "./company-mailboxes";
import { getMachineCoreClient } from "./core";
import { getDb } from "./db";
import { toMailboxSettings } from "./mailboxes";
import { assertPermission } from "./permissions";

export const SUPPORT_ONLY_MESSAGE = "Ten widok jest tylko dla trybu wsparcia Monorise";

/**
 * Podłączone skrzynki całej firmy dla operatora w trybie wsparcia (ADR-0119): same ustawienia, bez haseł, podpisów,
 * folderów i wiadomości, i bez łączenia z serwerem poczty. Osoba z firmy ich nie dostanie, także z uprawnieniem w roli.
 */
export async function listSupportMailboxes(caller: Caller): Promise<SupportMailbox[]> {
  if (!caller.support) throw new ApiFailure(403, "PERMISSION_DENIED", SUPPORT_ONLY_MESSAGE);
  await assertPermission(caller, AVENMAIL_PERMISSIONS.keys["mailboxes.read"]);
  const people = await loadPeople(getMachineCoreClient(), caller.organizationId);
  const mailboxes: SupportMailbox[] = [];
  for await (const row of readCompanyMailboxes(getDb(), caller.organizationId)) {
    mailboxes.push({
      ...toMailboxSettings(row),
      ownerName: people.get(row.userId)?.name || null,
      updatedAt: row.updatedAt.toISOString(),
    });
  }
  return mailboxes.sort((a, b) => a.email.localeCompare(b.email, "pl"));
}
