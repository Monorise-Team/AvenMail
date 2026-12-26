import { AVENMAIL_PERMISSIONS } from "@aven/contracts";
import { saveDraft } from "@aven/mail-engine";
import { route } from "@/server/api";
import { assertAttachmentsSize, readDraftRequest, storedAttachments } from "@/server/attachments";
import { requireUser } from "@/server/auth";
import { policy, withConnectedMailbox } from "@/server/mailboxes";
import { assertPermission } from "@/server/permissions";
import { rateLimit } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

/** Wersja robocza jako JSON albo, z nowymi plikami, jako `multipart/form-data`. Trafia tylko na serwer poczty (IMAP). */
export const POST = route<{ id: string }>(async ({ request, params }) => {
  const user = await requireUser(request);
  await assertPermission(user, AVENMAIL_PERMISSIONS.keys["mail.send"]);
  rateLimit(`drafts:${user.id}`, 600, 60 * 60_000);
  const { message, files } = await readDraftRequest(request);
  // Cudze załączniki albo zastąpienie zapisanej wersji to odczyt i zmiana poczty
  if (message.attachments.length || message.replaces) {
    await assertPermission(user, AVENMAIL_PERMISSIONS.keys["mail.read"]);
  }
  return withConnectedMailbox(user, params.id, async (mailbox) => {
    const attachments = [...(await storedAttachments(mailbox, message.attachments)), ...files];
    assertAttachmentsSize(attachments);
    return saveDraft(mailbox, policy(), message, attachments);
  });
});
