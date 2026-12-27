import type { UnsubscribeOption } from "@aven/contracts";
import type { ImapFlow } from "imapflow";
import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { findTopHeader, parseAuthenticationResults } from "./details.js";
import { MailError } from "./errors.js";
import { isPrivateAddress, type HostPolicy } from "./hosts.js";
import { withImap } from "./imap.js";
import { folderRoles } from "./roles.js";
import type { MailboxConfig } from "./types.js";

const MAX_URL_LENGTH = 4_096;
const MAX_URLS = 10;
const TIMEOUT_MS = 10_000;

interface UnsubscribeHeaders {
  mail: string | null;
  page: URL | null;
  /** Adres, na który serwer może sam wysłać prośbę (RFC 8058). */
  request: URL | null;
}

/** Host z nazwą domeny; adresu IP ani loginu w linku do wypisania nie używa żaden uczciwy nadawca. */
function parseWebUrl(text: string): URL | null {
  const url = URL.canParse(text) ? new URL(text) : null;
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:")) return null;
  if (url.username || url.password || isIP(url.hostname.replace(/^\[|\]$/g, ""))) return null;
  return url;
}

function parseHeaders(rawHeaders: string, policy: HostPolicy): UnsubscribeHeaders {
  const found = [...(findTopHeader(rawHeaders, "List-Unsubscribe") ?? "").matchAll(/<([^<>]*)>/g)]
    .slice(0, MAX_URLS)
    .map((match) => match[1]!.replace(/\s+/g, ""))
    .filter((url) => url.length <= MAX_URL_LENGTH);
  const pages = found.map(parseWebUrl).filter((url) => url !== null);
  const oneClick = /^list-unsubscribe=one-click$/i.test(findTopHeader(rawHeaders, "List-Unsubscribe-Post") ?? "");
  const allowed = (url: URL) => policy.allowInsecure || (url.protocol === "https:" && url.port === "");
  return {
    mail: found.find((url) => /^mailto:[^?]*[^?@]@[^?@]/i.test(url)) ?? null,
    page: pages.find((url) => url.protocol === "https:") ?? pages[0] ?? null,
    request: (oneClick && pages.find(allowed)) || null,
  };
}

/**
 * Sposoby wypisania się z nagłówków wiadomości, od najwygodniejszego. Pusto także wtedy, gdy serwer skrzynki stwierdził,
 * że ktoś podszywa się pod nadawcę: wypisanie potwierdziłoby mu tylko, że ten adres działa.
 */
export function unsubscribeOptions(rawHeaders: string, imapHost: string, policy: HostPolicy): UnsubscribeOption[] {
  const { mail, page, request } = parseHeaders(rawHeaders, policy);
  if (!mail && !page) return [];
  const authentication = parseAuthenticationResults(rawHeaders, { imapHost });
  if (authentication?.trusted && authentication.dmarc?.result === "fail") return [];
  return [
    ...(request ? [{ type: "request" as const, host: request.hostname }] : []),
    ...(mail ? [{ type: "mail" as const, url: mail }] : []),
    ...(page ? [{ type: "page" as const, host: page.hostname, url: page.href }] : []),
  ];
}

/** Spamerowi wypisanie mówi tylko, że ktoś czyta tę skrzynkę. */
export async function isJunk(client: ImapFlow, path: string): Promise<boolean> {
  return folderRoles(await client.list()).get(path) === "junk";
}

const failed = (message: string, cause?: unknown) => new MailError("UNSUBSCRIBE_FAILED", message, { cause });

/**
 * Wysyła prośbę o wypisanie na adres od obcej osoby, więc serwer łączy się tylko z publicznym adresem IP, który właśnie
 * sprawdził (podmiana DNS nic nie da), nie idzie za przekierowaniami i nie czyta odpowiedzi poza kodem.
 */
export async function sendUnsubscribeRequest(url: URL, policy: HostPolicy): Promise<void> {
  // Najpierw IPv4, bo z serwera bez IPv6 nadawca z oboma adresami byłby nieosiągalny
  const addresses = await lookup(url.hostname, { all: true, order: "ipv4first" }).catch((error: unknown) => {
    throw failed("Nie znaleziono serwera nadawcy", error);
  });
  const address = addresses[0]?.address;
  if (!address || (!policy.allowPrivateHosts && addresses.some((item) => isPrivateAddress(item.address)))) {
    throw failed("Serwer nadawcy nie ma publicznego adresu");
  }
  const body = "List-Unsubscribe=One-Click";
  const secure = url.protocol === "https:";
  const status = await new Promise<number>((resolve, reject) => {
    const request = (secure ? httpsRequest : httpRequest)(
      {
        host: address,
        port: url.port || (secure ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method: "POST",
        agent: false,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          Host: url.host,
          "Content-Type": "application/x-www-form-urlencoded",
          "Content-Length": Buffer.byteLength(body),
          "User-Agent": "AvenMail",
        },
        ...(secure ? { servername: url.hostname, minVersion: "TLSv1.2" as const } : {}),
      },
      (response) => {
        // Połączenie zamykamy od razu, więc błąd po odczytaniu kodu nic już nie znaczy
        response.on("error", () => {});
        resolve(response.statusCode ?? 0);
        response.destroy();
      },
    );
    request.on("error", reject);
    request.end(body);
  }).catch((error: unknown) => {
    throw failed("Serwer nadawcy nie odpowiedział", error);
  });
  if (status < 200 || status > 299) throw failed(`Serwer nadawcy odpowiedział kodem ${status}`);
}

/** Wypisuje z listy mailingowej jedną prośbą (RFC 8058); adres bierze z wiadomości, nigdy z żądania aplikacji. */
export async function unsubscribe(
  config: MailboxConfig,
  policy: HostPolicy,
  { folder, uid }: { folder: string; uid: number },
): Promise<void> {
  const url = await withImap(config, policy, async (client) => {
    const lock = await client.getMailboxLock(folder, { readOnly: true });
    try {
      const message = await client.fetchOne(String(uid), { uid: true, headers: true }, { uid: true });
      if (!message || !message.headers) throw new MailError("NOT_FOUND", `Nie ma wiadomości ${uid} w ${folder}`);
      const rawHeaders = message.headers.toString("latin1");
      const allowed = unsubscribeOptions(rawHeaders, config.imap.host, policy).some(({ type }) => type === "request");
      return allowed && !(await isJunk(client, folder)) ? parseHeaders(rawHeaders, policy).request : null;
    } finally {
      lock.release();
    }
  });
  if (!url) throw failed("Tej wiadomości nie da się wypisać jedną prośbą");
  await sendUnsubscribeRequest(url, policy);
}
