import {
  MAX_ATTACHMENTS_BYTES,
  type Address,
  type AuthenticationCheck,
  type AuthenticationStatus,
  type MessageAuthentication,
  type MessageDetails,
} from "@aven/contracts";
import { simpleParser, type AddressObject } from "mailparser";
import { MailError } from "./errors.js";
import type { HostPolicy } from "./hosts.js";
import { withImap } from "./imap.js";
import type { MailboxConfig } from "./types.js";

const VALID_AUTH_STATUSES = new Set<AuthenticationStatus>([
  "pass",
  "fail",
  "softfail",
  "neutral",
  "none",
  "temperror",
  "permerror",
]);

function parsedAddresses(value: AddressObject | AddressObject[] | undefined): Address[] {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list.flatMap((entry) =>
    entry.value
      .filter((item) => item.address)
      .map((item) => ({ name: item.name?.trim() || null, address: item.address! })),
  );
}

function toIsoDate(value: Date | string | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function extractDomain(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let value = raw.trim();
  if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
    value = value.slice(1, -1).trim();
  }
  if (value.startsWith("<") && value.endsWith(">") && value.length >= 2) {
    value = value.slice(1, -1).trim();
  }
  const at = value.lastIndexOf("@");
  if (at >= 0) value = value.slice(at + 1);
  value = value.replace(/\.+$/, "").trim().toLowerCase();
  return value || null;
}

/** Zwraca rozwinięte nagłówki przed pustą linią oddzielającą treść wiadomości. */
function unfoldHeaderLines(rawHeaders: string): string[] {
  const head = rawHeaders.split(/\r?\n\r?\n/, 1)[0] ?? "";
  const lines: string[] = [];
  for (const line of head.split(/\r?\n/)) {
    if (!line) continue;
    if (/^[ \t]/.test(line) && lines.length > 0) {
      lines[lines.length - 1] = `${lines[lines.length - 1]!} ${line.trim()}`;
    } else {
      lines.push(line);
    }
  }
  return lines;
}

function findTopHeader(rawHeaders: string, name: string): string | null {
  const target = `${name.toLowerCase()}:`;
  for (const line of unfoldHeaderLines(rawHeaders)) {
    if (line.toLowerCase().startsWith(target)) {
      return line.slice(target.length).trim();
    }
  }
  return null;
}

/** Usuwa komentarze RFC 5322 `( ... )` z obsługą zagnieżdżeń i cudzysłowów przed podziałem po średnikach. */
function stripComments(value: string): string {
  let result = "";
  let depth = 0;
  let inQuotes = false;

  for (let i = 0; i < value.length; i++) {
    const char = value[i]!;
    if (char === "\\" && i + 1 < value.length) {
      if (depth === 0) result += value[i + 1]!;
      i += 1;
      continue;
    }
    if (depth === 0 && char === '"') {
      inQuotes = !inQuotes;
      result += char;
      continue;
    }
    if (!inQuotes) {
      if (char === "(") {
        depth += 1;
        result += " ";
        continue;
      }
      if (char === ")" && depth > 0) {
        depth -= 1;
        result += " ";
        continue;
      }
    }
    if (depth === 0) result += char;
  }

  return result;
}

function splitOutsideQuotes(value: string, separator: string | RegExp): string[] {
  const parts: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < value.length; i++) {
    const char = value[i]!;
    if (char === "\\" && inQuotes && i + 1 < value.length) {
      current += char + value[i + 1]!;
      i += 1;
      continue;
    }
    if (char === '"') {
      inQuotes = !inQuotes;
      current += char;
      continue;
    }
    const matches = typeof separator === "string" ? char === separator : separator.test(char);
    if (!inQuotes && matches) {
      parts.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  parts.push(current.trim());
  return parts;
}

function tokenizeProps(text: string): Record<string, string> {
  const props: Record<string, string> = {};
  const tokens = splitOutsideQuotes(text, /\s/).filter(Boolean);
  for (const token of tokens) {
    const eq = token.indexOf("=");
    if (eq <= 0) continue;
    const key = token.slice(0, eq).trim().toLowerCase();
    const rawValue = token.slice(eq + 1).trim();
    if (!(key in props)) props[key] = rawValue;
  }
  return props;
}

function normalizeStatus(raw: string): AuthenticationStatus | null {
  const normalized = raw.trim().toLowerCase();
  const mapped = normalized === "hardfail" ? "fail" : normalized;
  return VALID_AUTH_STATUSES.has(mapped as AuthenticationStatus) ? (mapped as AuthenticationStatus) : null;
}

function pickPropertyDomain(method: "spf" | "dkim" | "dmarc", props: Record<string, string>): string | null {
  const keys =
    method === "dkim"
      ? ["header.d", "header.i"]
      : method === "spf"
        ? ["smtp.mailfrom", "smtp.helo", "smtp.mfrom", "header.from"]
        : ["header.from"];
  for (const key of keys) {
    const domain = extractDomain(props[key]);
    if (domain) return domain;
  }
  return null;
}

function pickDkim(results: readonly AuthenticationCheck[], fromDomain: string | null): AuthenticationCheck | null {
  if (results.length === 0) return null;
  if (fromDomain) {
    const matchingPass = results.find((entry) => entry.result === "pass" && entry.domain === fromDomain);
    if (matchingPass) return matchingPass;
  }
  const anyPass = results.find((entry) => entry.result === "pass");
  return anyPass ?? results[0]!;
}

/**
 * Parsuje najwyższy nagłówek `Authentication-Results` (RFC 8601).
 * Niższe nagłówki ignorujemy, bo serwer odbierający dopisuje swój na górze, a niższe może sfałszować nadawca.
 */
export function parseAuthenticationResults(
  rawHeaders: string,
  fromDomain?: string | null,
): MessageAuthentication | null {
  const top = findTopHeader(rawHeaders, "Authentication-Results");
  if (!top) return null;

  const cleaned = stripComments(top);
  const segments = splitOutsideQuotes(cleaned, ";").filter(Boolean);
  if (segments.length === 0) return null;

  // Styl Microsoft potrafi zaczynać nagłówek od `spf=pass` bez nazwy serwera.
  const hasServer = !segments[0]!.includes("=");
  const server = hasServer ? segments[0]!.split(/\s+/)[0] || null : null;
  const methodSegments = hasServer ? segments.slice(1) : segments;

  let spf: AuthenticationCheck | null = null;
  let dmarc: AuthenticationCheck | null = null;
  const dkimResults: AuthenticationCheck[] = [];

  for (const segment of methodSegments) {
    const match = /^([a-z0-9-]+)(?:\/\d+)?\s*=\s*([a-z0-9-]+)([\s\S]*)$/i.exec(segment);
    if (!match) continue;
    const method = match[1]!.toLowerCase();
    const status = normalizeStatus(match[2]!);
    if (!status) continue;
    if (method !== "spf" && method !== "dkim" && method !== "dmarc") continue;

    const props = tokenizeProps(match[3] ?? "");
    const check: AuthenticationCheck = {
      result: status,
      domain: pickPropertyDomain(method, props),
    };
    if (method === "dkim") dkimResults.push(check);
    else if (method === "spf" && !spf) spf = check;
    else if (method === "dmarc" && !dmarc) dmarc = check;
  }

  return {
    spf,
    dkim: pickDkim(dkimResults, extractDomain(fromDomain)),
    dmarc,
    server,
  };
}

function headerText(value: unknown): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const text = headerText(item);
      if (text) return text;
    }
  }
  return null;
}

function cleanReturnPath(raw: string | null): string | null {
  if (!raw) return null;
  const value = raw.trim().replace(/^<|>$/g, "").trim();
  return value || null;
}

/** Pobiera wyłącznie nagłówki i metadane wiadomości (bez treści i bez zdejmowania statusu nieprzeczytanej). */
export async function getMessageDetails(
  config: MailboxConfig,
  policy: HostPolicy,
  { folder, uid }: { folder: string; uid: number },
): Promise<MessageDetails> {
  return withImap(config, policy, async (client) => {
    const lock = await client.getMailboxLock(folder, { readOnly: true });
    try {
      const message = await client.fetchOne(
        String(uid),
        { uid: true, internalDate: true, size: true, headers: true },
        { uid: true },
      );
      if (!message || !message.headers) {
        throw new MailError("NOT_FOUND", `Nie ma wiadomości ${uid} w ${folder}`);
      }
      const rawHeaders = message.headers.toString("latin1");
      const parsed = await simpleParser(message.headers);
      const from = parsedAddresses(parsed.from)[0] ?? null;
      const senderCandidate = parsedAddresses(parsed.headers.get("sender") as AddressObject | undefined)[0] ?? null;
      const sender =
        senderCandidate && senderCandidate.address.toLowerCase() !== from?.address.toLowerCase()
          ? senderCandidate
          : null;

      return {
        from,
        sender,
        replyTo: parsedAddresses(parsed.replyTo),
        returnPath: cleanReturnPath(findTopHeader(rawHeaders, "Return-Path")),
        to: parsedAddresses(parsed.to),
        cc: parsedAddresses(parsed.cc),
        date: toIsoDate(parsed.date),
        receivedAt: toIsoDate(message.internalDate),
        messageId: parsed.messageId ?? null,
        size: message.size ?? 0,
        authentication: parseAuthenticationResults(rawHeaders, extractDomain(from?.address)),
        mailer: headerText(parsed.headers.get("user-agent")) ?? headerText(parsed.headers.get("x-mailer")),
      };
    } finally {
      lock.release();
    }
  });
}

/** Pobiera surowe źródło wiadomości do limitu wielkości załączników (`MAX_ATTACHMENTS_BYTES`). */
export async function getMessageSource(
  config: MailboxConfig,
  policy: HostPolicy,
  { folder, uid }: { folder: string; uid: number },
): Promise<Buffer> {
  return withImap(config, policy, async (client) => {
    const lock = await client.getMailboxLock(folder, { readOnly: true });
    try {
      const meta = await client.fetchOne(String(uid), { uid: true, size: true }, { uid: true });
      if (!meta) {
        throw new MailError("NOT_FOUND", `Nie ma wiadomości ${uid} w ${folder}`);
      }
      if ((meta.size ?? 0) > MAX_ATTACHMENTS_BYTES) {
        throw new MailError("PAYLOAD_TOO_LARGE", "Wiadomość jest za duża, aby pobrać jej źródło");
      }
      const message = await client.fetchOne(String(uid), { uid: true, source: true }, { uid: true });
      if (!message || !message.source) {
        throw new MailError("NOT_FOUND", `Nie ma wiadomości ${uid} w ${folder}`);
      }
      if (message.source.length > MAX_ATTACHMENTS_BYTES) {
        throw new MailError("PAYLOAD_TOO_LARGE", "Wiadomość jest za duża, aby pobrać jej źródło");
      }
      return message.source;
    } finally {
      lock.release();
    }
  });
}
