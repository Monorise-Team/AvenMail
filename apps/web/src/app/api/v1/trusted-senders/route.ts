import { AVENMAIL_PERMISSIONS, TrustedSenderRequest } from "@aven/contracts";
import { readJson, route } from "@/server/api";
import { requireUser } from "@/server/auth";
import { assertPermission } from "@/server/permissions";
import { clearTrustedSenders, listTrustedSenders, trustSender } from "@/server/trusted-senders";

export const dynamic = "force-dynamic";

export const GET = route(async ({ request }) => {
  const user = await requireUser(request);
  await assertPermission(user, AVENMAIL_PERMISSIONS.keys["mail.read"]);
  return listTrustedSenders(user);
});

export const POST = route(async ({ request }) => {
  const user = await requireUser(request);
  await assertPermission(user, AVENMAIL_PERMISSIONS.keys["mail.read"]);
  return trustSender(user, TrustedSenderRequest.parse(await readJson(request)));
});

/** Czyści całą listę. */
export const DELETE = route(async ({ request }) => {
  const user = await requireUser(request);
  await assertPermission(user, AVENMAIL_PERMISSIONS.keys["mail.read"]);
  await clearTrustedSenders(user);
  return null;
});
