import { MAX_CONTACTS, type Contact } from "@aven/contracts";
import type { ImapFlow, MessageAddressObject } from "imapflow";
import type { HostPolicy } from "./hosts.js";
import { withImap } from "./imap.js";
import { findFolder } from "./roles.js";
import type { MailboxConfig } from "./types.js";

const ENVELOPE_LIMIT = 300;
const DAY_MS = 86_400_000;
const EMAIL_PATTERN = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/;
const MACHINE_LOCAL =
  /^(?:(?:.*[-_.+])?(?:no[-_.]?reply|do[-_.]?not[-_.]?reply)(?:[-_.+].*)?|(?:mailer[-_.]?daemon|postmaster|auto[-_.]?reply|daemon|bounces?)(?:[-_.+=].*)?|bounce[0-9a-z_-]*)$/i;

export interface ContactObservation {
  name: string | null;
  address: string;
  direction: "sent" | "received";
  /** Znacznik czasu wiadomości w milisekundach (0, gdy brak daty). */
  date: number;
}

export interface RankContactsOptions {
  ownAddress?: string | null;
  limit?: number;
  now?: number;
}

interface AggregatedContact {
  key: string;
  address: string;
  addressDate: number;
  name: string | null;
  nameDate: number;
  sentCount: number;
  receivedCount: number;
  lastSentAt: number;
  lastReceivedAt: number;
}

function isValidEmail(address: string): boolean {
  return address.length <= 254 && EMAIL_PATTERN.test(address);
}

function isMachineSender(key: string): boolean {
  const at = key.indexOf("@");
  return at > 0 && MACHINE_LOCAL.test(key.slice(0, at));
}

function frecency(count: number, lastAt: number, now: number): number {
  const ageDays = Math.max(0, (now - lastAt) / DAY_MS);
  return Math.log2(count + 1) * (0.5 + 1 / (1 + ageDays / 30));
}

/**
 * Scala i szereguje obserwacje adresów: odbiorcy wysłanych wiadomości są zawsze wyżej niż nadawcy z Odebranych,
 * a w grupie decyduje częstość i świeżość. Nazwa to najnowsza niepusta wartość różna od samego adresu.
 */
export function rankContacts(
  observations: readonly ContactObservation[],
  options: RankContactsOptions = {},
): Contact[] {
  const own = options.ownAddress?.trim().toLowerCase() || null;
  const limit = options.limit ?? MAX_CONTACTS;
  if (limit <= 0) return [];

  const entries = new Map<string, AggregatedContact>();
  let maxDate = 0;

  for (const obs of observations) {
    const address = obs.address.trim();
    if (!isValidEmail(address)) continue;
    const key = address.toLowerCase();
    if (own && key === own) continue;

    const date = Number.isFinite(obs.date) && obs.date > 0 ? obs.date : 0;
    if (date > maxDate) maxDate = date;

    const rawName = obs.name?.trim() || null;
    const cleanName = rawName && rawName.toLowerCase() !== key ? rawName : null;

    let entry = entries.get(key);
    if (!entry) {
      entry = {
        key,
        address,
        addressDate: date,
        name: cleanName,
        nameDate: cleanName ? date : -1,
        sentCount: 0,
        receivedCount: 0,
        lastSentAt: 0,
        lastReceivedAt: 0,
      };
      entries.set(key, entry);
    } else {
      if (date > entry.addressDate) {
        entry.address = address;
        entry.addressDate = date;
      }
      if (cleanName && (entry.name === null || date > entry.nameDate)) {
        entry.name = cleanName;
        entry.nameDate = date;
      }
    }

    if (obs.direction === "sent") {
      entry.sentCount += 1;
      if (date > entry.lastSentAt) entry.lastSentAt = date;
    } else {
      entry.receivedCount += 1;
      if (date > entry.lastReceivedAt) entry.lastReceivedAt = date;
    }
  }

  const now = options.now ?? maxDate;
  const filtered = [...entries.values()].filter((entry) => entry.sentCount > 0 || !isMachineSender(entry.key));

  filtered.sort((a, b) => {
    const aSent = a.sentCount > 0;
    const bSent = b.sentCount > 0;
    if (aSent !== bSent) return aSent ? -1 : 1;

    const aCount = aSent ? a.sentCount : a.receivedCount;
    const bCount = bSent ? b.sentCount : b.receivedCount;
    const aLast = aSent ? a.lastSentAt : a.lastReceivedAt;
    const bLast = bSent ? b.lastSentAt : b.lastReceivedAt;

    const scoreDiff = frecency(bCount, bLast, now) - frecency(aCount, aLast, now);
    if (scoreDiff !== 0) return scoreDiff;
    if (bLast !== aLast) return bLast - aLast;
    if (bCount !== aCount) return bCount - aCount;
    return a.key.localeCompare(b.key);
  });

  return filtered.slice(0, limit).map(({ name, address }) => ({ name, address }));
}

function toTimestamp(value: Date | string | undefined): number {
  if (!value) return 0;
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(time) && time > 0 ? time : 0;
}

/** Osoby z jednej wiadomości, każda raz; nazwa z pierwszego miejsca, w którym jest podana. */
function people(list: readonly MessageAddressObject[]): { name: string | null; address: string }[] {
  const byAddress = new Map<string, { name: string | null; address: string }>();
  for (const item of list) {
    const address = item.address?.trim();
    if (!address) continue;
    const name = item.name?.trim() || null;
    const known = byAddress.get(address.toLowerCase());
    if (!known) byAddress.set(address.toLowerCase(), { name, address });
    else known.name ??= name;
  }
  return [...byAddress.values()];
}

async function readEnvelopes(
  client: ImapFlow,
  folder: string,
  direction: ContactObservation["direction"],
): Promise<ContactObservation[]> {
  const lock = await client.getMailboxLock(folder, { readOnly: true });
  try {
    const total = client.mailbox ? client.mailbox.exists : 0;
    if (total < 1) return [];
    const start = Math.max(1, total - ENVELOPE_LIMIT + 1);
    const observations: ContactObservation[] = [];
    // Tylko koperty i data z serwera, nigdy treść wiadomości
    for await (const { envelope, internalDate } of client.fetch(`${start}:${total}`, {
      envelope: true,
      internalDate: true,
    })) {
      if (!envelope) continue;
      const date = toTimestamp(envelope.date ?? internalDate);
      const list = direction === "sent" ? [envelope.to, envelope.cc, envelope.bcc] : [envelope.from, envelope.replyTo];
      observations.push(
        ...people(list.flatMap((part) => part ?? [])).map((person) => ({ ...person, direction, date })),
      );
    }
    return observations;
  } finally {
    lock.release();
  }
}

/** Odczytuje w jednym połączeniu IMAP same koperty (ENVELOPE) z Wysłanych i Odebranych i zwraca ranking kontaktów. */
export async function listContacts(config: MailboxConfig, policy: HostPolicy): Promise<Contact[]> {
  return withImap(config, policy, async (client) => {
    const sentFolder = await findFolder(client, "sent");
    const sentObservations = sentFolder ? await readEnvelopes(client, sentFolder, "sent") : [];
    const inboxObservations = await readEnvelopes(client, "INBOX", "received");
    return rankContacts([...sentObservations, ...inboxObservations], {
      ownAddress: config.email,
      limit: MAX_CONTACTS,
    });
  });
}
