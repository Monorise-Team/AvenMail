import type { ServerSettings } from "@aven/contracts";

/** Dane skrzynki potrzebne do połączenia: hasło tylko w pamięci, na czas jednego zadania. */
export interface MailboxConfig {
  email: string;
  displayName?: string | null;
  username?: string | null;
  password: string;
  imap: ServerSettings;
  smtp: ServerSettings;
}

/** Plik z wiadomości albo do wysłania: tylko w pamięci, na czas jednego żądania. */
export interface AttachmentContent {
  filename: string | null;
  contentType: string;
  content: Buffer;
}
