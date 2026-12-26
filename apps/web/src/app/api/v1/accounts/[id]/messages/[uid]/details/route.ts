import { AVENMAIL_PERMISSIONS, MessageRef } from "@aven/contracts";
import { getMessageDetails } from "@aven/mail-engine";
import { route } from "@/server/api";
import { requireUser } from "@/server/auth";
import { policy, withConnectedMailbox } from "@/server/mailboxes";
import { assertPermission } from "@/server/permissions";

export const dynamic = "force-dynamic";

/** Nagłówki i wynik sprawdzenia nadawcy wiadomości: ?folder=INBOX */
export const GET = route<{ id: string; uid: string }>(async ({ request, params }) => {
  const user = await requireUser(request);
  await assertPermission(user, AVENMAIL_PERMISSIONS.keys["mail.read"]);
  const target = MessageRef.parse({
    folder: request.nextUrl.searchParams.get("folder"),
    uid: Number(params.uid),
  });
  return withConnectedMailbox(user, params.id, (mailbox) => getMessageDetails(mailbox, policy(), target));
});
