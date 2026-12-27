import { AVENMAIL_PERMISSIONS } from "@aven/contracts";
import { route } from "@/server/api";
import { requireUser } from "@/server/auth";
import { assertPermission } from "@/server/permissions";
import { removeTrustedSender } from "@/server/trusted-senders";

export const dynamic = "force-dynamic";

export const DELETE = route<{ id: string }>(async ({ request, params }) => {
  const user = await requireUser(request);
  await assertPermission(user, AVENMAIL_PERMISSIONS.keys["mail.read"]);
  await removeTrustedSender(user, params.id);
  return null;
});
