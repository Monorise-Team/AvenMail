import { AVENMAIL_PERMISSIONS, MessageRef } from "@aven/contracts";
import { unsubscribe } from "@aven/mail-engine";
import { route } from "@/server/api";
import { requireUser } from "@/server/auth";
import { policy, withConnectedMailbox } from "@/server/mailboxes";
import { assertPermission } from "@/server/permissions";
import { rateLimit } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

/** Prośba o wypisanie z listy mailingowej; adres serwer bierze z nagłówków wiadomości: ?folder=INBOX */
export const POST = route<{ id: string; uid: string }>(async ({ request, params }) => {
  const user = await requireUser(request);
  await assertPermission(user, AVENMAIL_PERMISSIONS.keys["mail.read"]);
  rateLimit(`unsubscribe:${user.id}`, 60, 60 * 60_000);
  const target = MessageRef.parse({
    folder: request.nextUrl.searchParams.get("folder"),
    uid: Number(params.uid),
  });
  await withConnectedMailbox(user, params.id, (mailbox) => unsubscribe(mailbox, policy(), target));
  return null;
});
