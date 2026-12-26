import type { Address, SendRequest } from "@aven/contracts";
import nodemailer from "nodemailer";
import { composeMessage } from "./compose.js";
import { MailError, toMailError } from "./errors.js";
import { resolveMailHost, type HostPolicy } from "./hosts.js";
import type { AttachmentContent, MailboxConfig } from "./types.js";

const TIMEOUT_MS = 20_000;

async function transport(config: MailboxConfig, policy: HostPolicy) {
  const { host, port, security } = config.smtp;
  if (security === "none" && !policy.allowInsecure) {
    throw new MailError("VALIDATION_FAILED", "Połączenie SMTP bez szyfrowania jest wyłączone");
  }
  const address = await resolveMailHost(host, port, "smtp", policy);
  return nodemailer.createTransport({
    host: address,
    port,
    secure: security === "ssl",
    requireTLS: security === "starttls",
    ignoreTLS: security === "none",
    auth: { user: config.username || config.email, pass: config.password },
    tls: { servername: host, rejectUnauthorized: true, minVersion: "TLSv1.2" },
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: 60_000,
    logger: false,
  });
}

/** Sprawdza, czy serwer SMTP przyjmuje login i hasło. */
export async function verifySmtp(config: MailboxConfig, policy: HostPolicy): Promise<void> {
  const smtp = await transport(config, policy);
  try {
    await smtp.verify();
  } catch (error) {
    throw toMailError(error, "SMTP");
  } finally {
    smtp.close();
  }
}

/**
 * Składa i wysyła wiadomość. Zwraca jej identyfikator i źródło (bez ukrytych odbiorców), żeby ta sama
 * wiadomość mogła trafić do folderu Wysłane.
 */
export async function sendMessage(
  config: MailboxConfig,
  policy: HostPolicy,
  request: Omit<SendRequest, "attachments"> & { cc: Address[]; bcc: Address[]; subject: string },
  attachments: readonly AttachmentContent[] = [],
): Promise<{ messageId: string; raw: Buffer }> {
  const { messageId, raw } = await composeMessage(config, request, attachments, { keepBcc: false });
  const recipients = [...request.to, ...request.cc, ...request.bcc].map((address) => address.address);

  const smtp = await transport(config, policy);
  try {
    await smtp.sendMail({ envelope: { from: config.email, to: recipients }, raw });
  } catch (error) {
    throw toMailError(error, "SMTP");
  } finally {
    smtp.close();
  }
  return { messageId, raw };
}
