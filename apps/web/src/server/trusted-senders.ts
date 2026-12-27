import "server-only";
import { MAX_TRUSTED_SENDERS, type TrustedSender, type TrustedSenderRequest } from "@aven/contracts";
import { uuidv7, withUser, type Actor, type TrustedSenderModel } from "@aven/db";
import { ApiFailure, assertId } from "./api";
import { getDb } from "./db";
import { assertActorActive } from "./permissions";

/**
 * Nadawcy, od których osoba zawsze chce widzieć obrazy z internetu (ADR-0129). Sama lista nie wystarcza: aplikacja
 * pokazuje obrazy dopiero, gdy serwer poczty potwierdził nadawcę (`senderImages` w `@aven/client/display`).
 */

const toTrustedSender = (row: TrustedSenderModel): TrustedSender => ({
  id: row.id,
  address: row.address,
  createdAt: row.createdAt.toISOString(),
});

export async function listTrustedSenders(actor: Actor): Promise<TrustedSender[]> {
  const rows = await withUser(getDb(), actor, (tx) => tx.trustedSender.findMany({ orderBy: { address: "asc" } }));
  return rows.map(toTrustedSender);
}

/** Dodaje nadawcę; gdy już jest na liście, zwraca istniejący wpis. */
export async function trustSender(actor: Actor, input: TrustedSenderRequest): Promise<TrustedSender> {
  const address = input.address.toLowerCase();
  const { organizationId, userId } = actor;
  const row = await withUser(getDb(), actor, async (tx) => {
    await assertActorActive(tx, actor);
    const existing = await tx.trustedSender.findFirst({ where: { address } });
    if (existing) return existing;
    if ((await tx.trustedSender.count()) >= MAX_TRUSTED_SENDERS) {
      throw new ApiFailure(409, "CONFLICT", `Na liście może być najwyżej ${MAX_TRUSTED_SENDERS} nadawców`);
    }
    return tx.trustedSender.upsert({
      where: { organizationId_userId_address: { organizationId, userId, address } },
      create: { id: uuidv7(), organizationId, userId, address },
      update: {},
    });
  });
  return toTrustedSender(row);
}

export async function removeTrustedSender(actor: Actor, senderId: string): Promise<void> {
  const message = "Nie ma takiego nadawcy na liście";
  assertId(senderId, message);
  const { count } = await withUser(getDb(), actor, (tx) => tx.trustedSender.deleteMany({ where: { id: senderId } }));
  if (!count) throw new ApiFailure(404, "NOT_FOUND", message);
}

export async function clearTrustedSenders(actor: Actor): Promise<void> {
  await withUser(getDb(), actor, (tx) => tx.trustedSender.deleteMany());
}
