import { AVENMAIL_PERMISSIONS, BatchRequest } from "@aven/contracts";
import { changeMessages } from "@aven/mail-engine";
import { readJson, route } from "@/server/api";
import { requireUser } from "@/server/auth";
import { policy, withConnectedMailbox } from "@/server/mailboxes";
import { assertPermission } from "@/server/permissions";

export const dynamic = "force-dynamic";

/** Jedno działanie na wielu wiadomościach w jednym połączeniu z pocztą, np. przeniesienie dwunastu do Archiwum. */
export const POST = route<{ id: string }>(async ({ request, params }) => {
  const user = await requireUser(request);
  await assertPermission(user, AVENMAIL_PERMISSIONS.keys["mail.read"]);
  const input = BatchRequest.parse(await readJson(request));
  return withConnectedMailbox(user, params.id, (mailbox) => changeMessages(mailbox, policy(), input));
});
