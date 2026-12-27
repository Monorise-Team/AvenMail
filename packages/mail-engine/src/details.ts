import {
  MAX_ATTACHMENTS_BYTES,
  type Address,
  type AuthenticationCheck,
  type AuthenticationStatus,
  type MessageAuthentication,
  type MessageDetails,
} from "@aven/contracts";
import { simpleParser, type AddressObject } from "mailparser";
import { isIP } from "node:net";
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
export function unfoldHeaderLines(rawHeaders: string): string[] {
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

const AUTHENTICATION_HEADER = "authentication-results:";

export function findTopHeader(rawHeaders: string, name: string): string | null {
  const target = `${name.toLowerCase()}:`;
  const line = unfoldHeaderLines(rawHeaders).find((entry) => entry.toLowerCase().startsWith(target));
  return line ? line.slice(target.length).trim() : null;
}

/** Końcówki, po których nazwa firmy jest dopiero w trzecim członie, np. `poczta.acme.com.pl`. */
const SECOND_LEVEL = new Set(["biz", "co", "com", "edu", "gov", "info", "net", "org", "waw"]);

/** Domena właściciela serwera: `mx.google.com` i `imap.google.com` mają tego samego. */
function ownerDomain(host: string): string | null {
  const name = host.trim().toLowerCase().replace(/\.$/, "");
  if (!name || isIP(name)) return null;
  const labels = name.split(".");
  const deep = labels.length > 2 && labels.at(-1)!.length === 2 && SECOND_LEVEL.has(labels.at(-2)!);
  return labels.slice(deep ? -3 : -2).join(".");
}

/** Dostawcy, którzy podpisują wynik inną domeną niż ta, z którą łączy się skrzynka. */
const PROVIDERS: readonly { hosts: string[]; servers: string[]; unnamed?: boolean }[] = [
  { hosts: ["gmail.com", "googlemail.com"], servers: ["google.com"] },
  // Microsoft nie podaje w nagłówku nazwy serwera
  { hosts: ["office365.com", "outlook.com"], servers: ["office365.com", "outlook.com"], unnamed: true },
  { hosts: ["me.com"], servers: ["icloud.com"] },
  { hosts: ["zoho.com", "zoho.eu"], servers: ["zohomail.com", "zohomail.eu"] },
];

/**
 * Czy wynik dopisał serwer tej skrzynki. Nagłówek z inną nazwą mógł wpisać sam nadawca, gdy serwer odbiorcy
 * nie sprawdza nadawców, dlatego takiemu wynikowi nie ufamy.
 */
function signedByMailbox(server: string | null, imapHost: string): boolean {
  const own = ownerDomain(imapHost);
  if (!own) return false;
  const provider = PROVIDERS.find(({ hosts }) => hosts.includes(own));
  if (!server) return provider?.unnamed ?? false;
  const signer = ownerDomain(server);
  return signer !== null && (signer === own || (provider?.servers.includes(signer) ?? false));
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

interface HeaderResults {
  server: string | null;
  spf: AuthenticationCheck | null;
  dmarc: AuthenticationCheck | null;
  dkim: AuthenticationCheck[];
}

function parseHeaderResults(header: string): HeaderResults | null {
  const segments = splitOutsideQuotes(stripComments(header), ";").filter(Boolean);
  if (segments.length === 0) return null;

  // Styl Microsoft potrafi zaczynać nagłówek od `spf=pass` bez nazwy serwera.
  const hasServer = !segments[0]!.includes("=");
  const results: HeaderResults = {
    server: hasServer ? segments[0]!.split(/\s+/)[0] || null : null,
    spf: null,
    dmarc: null,
    dkim: [],
  };
  for (const segment of hasServer ? segments.slice(1) : segments) {
    const match = /^([a-z0-9-]+)(?:\/\d+)?\s*=\s*([a-z0-9-]+)([\s\S]*)$/i.exec(segment);
    const method = match?.[1]!.toLowerCase();
    const result = match ? normalizeStatus(match[2]!) : null;
    if (!match || !result || (method !== "spf" && method !== "dkim" && method !== "dmarc")) continue;
    const check: AuthenticationCheck = { result, domain: pickPropertyDomain(method, tokenizeProps(match[3] ?? "")) };
    if (method === "dkim") results.dkim.push(check);
    else results[method] ??= check;
  }
  return results;
}

/**
 * Czyta najwyższy nagłówek `Authentication-Results` (RFC 8601) i te tuż pod nim od tego samego serwera
 * (iCloud ma osobny na każde sprawdzenie). Niższe mógł sfałszować nadawca, bo serwer odbiorcy dopisuje swoje na górze.
 */
export function parseAuthenticationResults(
  rawHeaders: string,
  { fromDomain, imapHost }: { fromDomain?: string | null; imapHost: string },
): MessageAuthentication | null {
  const lines = unfoldHeaderLines(rawHeaders);
  const isResult = (line: string) => line.toLowerCase().startsWith(AUTHENTICATION_HEADER);
  const first = lines.findIndex(isResult);
  if (first < 0) return null;

  let merged: HeaderResults | null = null;
  for (const line of lines.slice(first)) {
    if (!isResult(line)) break;
    const next = parseHeaderResults(line.slice(AUTHENTICATION_HEADER.length).trim());
    if (!merged) {
      if (!next) return null;
      merged = next;
      continue;
    }
    const sameServer = next?.server && merged.server && ownerDomain(next.server) === ownerDomain(merged.server);
    if (!next || !sameServer) break;
    merged.spf ??= next.spf;
    merged.dmarc ??= next.dmarc;
    merged.dkim.push(...next.dkim);
  }
  if (!merged) return null;
  return {
    spf: merged.spf,
    dkim: pickDkim(merged.dkim, extractDomain(fromDomain)),
    dmarc: merged.dmarc,
    server: merged.server,
    trusted: signedByMailbox(merged.server, imapHost),
  };
}

/** Czy serwer skrzynki stwierdził, że ktoś podszywa się pod nadawcę (zaufany wynik `dmarc=fail`). */
export function isSpoofed(rawHeaders: string, imapHost: string): boolean {
  const authentication = parseAuthenticationResults(rawHeaders, { imapHost });
  return Boolean(authentication?.trusted && authentication.dmarc?.result === "fail");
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
        authentication: parseAuthenticationResults(rawHeaders, {
          fromDomain: from?.address,
          imapHost: config.imap.host,
        }),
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
