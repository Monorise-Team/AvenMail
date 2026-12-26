import { AttachmentRef, AVENMAIL_PERMISSIONS } from "@aven/contracts";
import { getAttachments } from "@aven/mail-engine";
import { route } from "@/server/api";
import { attachmentResponse } from "@/server/attachments";
import { requireUser } from "@/server/auth";
import { policy, withConnectedMailbox } from "@/server/mailboxes";
import { assertPermission } from "@/server/permissions";

export const dynamic = "force-dynamic";

/** Plik z wiadomości, zawsze do pobrania: ?folder=INBOX */
export const GET = route<{ id: string; uid: string; attachmentId: string }>(async ({ request, params }) => {
  const user = await requireUser(request);
  await assertPermission(user, AVENMAIL_PERMISSIONS.keys["mail.read"]);
  const { folder, uid, id } = AttachmentRef.parse({
    folder: request.nextUrl.searchParams.get("folder"),
    uid: Number(params.uid),
    id: params.attachmentId,
  });
  const [attachment] = await withConnectedMailbox(user, params.id, (mailbox) =>
    getAttachments(mailbox, policy(), { folder, uid, ids: [id] }),
  );
  return attachmentResponse(attachment!);
});
