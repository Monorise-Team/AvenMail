import { AVENMAIL_PERMISSIONS } from "@aven/contracts";
import { deleteDraft, sendMessage } from "@aven/mail-engine";
import { route } from "@/server/api";
import { assertAttachmentsSize, readSendRequest, storedAttachments } from "@/server/attachments";
import { requireUser } from "@/server/auth";
import { policy, withConnectedMailbox } from "@/server/mailboxes";
import { assertPermission } from "@/server/permissions";
import { rateLimit } from "@/server/rate-limit";
import { saveToSent } from "@/server/sent";

export const dynamic = "force-dynamic";

/** Wiadomość jako JSON albo, z nowymi plikami, jako `multipart/form-data`. Pliki są tylko w pamięci. */
export const POST = route<{ id: string }>(async ({ request, params }) => {
  const user = await requireUser(request);
  await assertPermission(user, AVENMAIL_PERMISSIONS.keys["mail.send"]);
  rateLimit(`send:${user.id}`, 60, 60 * 60_000);
  const { message, files } = await readSendRequest(request);
  // Cudze pliki i usuwanie wersji roboczej to odczyt i zmiana poczty, a nie samo wysyłanie
  if (message.attachments.length || message.draft) {
    await assertPermission(user, AVENMAIL_PERMISSIONS.keys["mail.read"]);
  }
  return withConnectedMailbox(user, params.id, async (mailbox) => {
    const attachments = [...(await storedAttachments(mailbox, message.attachments)), ...files];
    assertAttachmentsSize(attachments);
    const { messageId, raw } = await sendMessage(mailbox, policy(), message, attachments);
    const savedToSent = await saveToSent(mailbox, raw);
    // Nieudane usunięcie szkicu nie może zmienić wysłanej wiadomości w błąd
    if (message.draft) await deleteDraft(mailbox, policy(), message.draft).catch(() => undefined);
    return { messageId, savedToSent };
  });
});
