/**
 * Silnik poczty AvenMail: IMAP i SMTP po stronie serwera (ADR-0088). Każde zadanie otwiera własne połączenie
 * i je zamyka; treść wiadomości nie jest nigdzie zapisywana, tylko przekazywana do aplikacji.
 */
import { withImap } from "./imap.js";
import type { HostPolicy } from "./hosts.js";
import { verifySmtp } from "./smtp.js";
import type { MailboxConfig } from "./types.js";

export { composeMessage, type CalendarEventPart, type ComposableMessage } from "./compose.js";
export { listContacts, rankContacts, type ContactObservation, type RankContactsOptions } from "./contacts.js";
export { getMessageDetails, getMessageSource, isSpoofed, parseAuthenticationResults } from "./details.js";
export { MailError, toMailError } from "./errors.js";
export { fileParts, listFiles } from "./files.js";
export { listNewsletters } from "./newsletters.js";
export { changeFolderMessages, createFolder, deleteFolder, listFolders, updateFolder } from "./folders.js";
export { isPrivateAddress, resolveMailHost, type HostPolicy } from "./hosts.js";
export {
  answerInvitation,
  buildInvitationReply,
  INVITATION_FLAGS,
  MAX_CALENDAR_BYTES,
  parseInvitation,
  pickCalendarPart,
  readInvitation,
  type CalendarPart,
  type InvitationContext,
  type ParsedInvitation,
} from "./invitations.js";
export {
  appendToSent,
  changeMessages,
  deleteDraft,
  getAttachments,
  getMessage,
  listMessages,
  saveDraft,
  searchMessages,
  withImap,
} from "./imap.js";
export { folderRoles } from "./roles.js";
export { searchQuery } from "./search.js";
export { buildThreadSearchQuery, getThread, parseMessageIds } from "./threads.js";
export { sendMessage, verifySmtp } from "./smtp.js";
export type { AttachmentContent, MailboxConfig } from "./types.js";
export { unsubscribe, unsubscribeOptions } from "./unsubscribe.js";

/** Sprawdza logowanie do IMAP i SMTP przed zapisaniem skrzynki. */
export async function verifyMailbox(config: MailboxConfig, policy: HostPolicy): Promise<void> {
  await withImap(config, policy, async () => undefined);
  await verifySmtp(config, policy);
}

/** Domyślna polityka: produkcyjnie tylko publiczne serwery i szyfrowane połączenia. */
export const STRICT_POLICY: HostPolicy = { allowPrivateHosts: false, allowInsecure: false };
