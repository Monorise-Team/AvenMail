import { AVENMAIL_PERMISSIONS } from "@aven/contracts";
import { listContacts } from "@aven/mail-engine";
import { route } from "@/server/api";
import { requireUser } from "@/server/auth";
import { policy, withConnectedMailbox } from "@/server/mailboxes";
import { assertPermission } from "@/server/permissions";
import { rateLimit } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

export const GET = route<{ id: string }>(async ({ request, params }) => {
  const user = await requireUser(request);
  await assertPermission(user, AVENMAIL_PERMISSIONS.keys["mail.read"]);
  await assertPermission(user, AVENMAIL_PERMISSIONS.keys["mail.send"]);
  rateLimit(`contacts:${user.id}`, 60, 60 * 60_000);
  return withConnectedMailbox(user, params.id, (mailbox) => listContacts(mailbox, policy()));
});
