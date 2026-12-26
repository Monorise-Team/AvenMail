import { AVENMAIL_PERMISSIONS, MessageRef } from "@aven/contracts";
import { getMessageSource } from "@aven/mail-engine";
import { route } from "@/server/api";
import { attachmentResponse } from "@/server/attachments";
import { requireUser } from "@/server/auth";
import { policy, withConnectedMailbox } from "@/server/mailboxes";
import { assertPermission } from "@/server/permissions";

export const dynamic = "force-dynamic";

/** Surowe źródło wiadomości (.eml), zawsze do pobrania: ?folder=INBOX */
export const GET = route<{ id: string; uid: string }>(async ({ request, params }) => {
  const user = await requireUser(request);
  await assertPermission(user, AVENMAIL_PERMISSIONS.keys["mail.read"]);
  const target = MessageRef.parse({
    folder: request.nextUrl.searchParams.get("folder"),
    uid: Number(params.uid),
  });
  const source = await withConnectedMailbox(user, params.id, (mailbox) => getMessageSource(mailbox, policy(), target));
  const response = attachmentResponse({
    filename: `wiadomość-${target.uid}.eml`,
    contentType: "application/octet-stream",
    content: source,
  });
  response.headers.set("Cache-Control", "private, no-store");
  return response;
});
