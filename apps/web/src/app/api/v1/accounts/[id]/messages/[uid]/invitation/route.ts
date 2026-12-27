import { AVENMAIL_PERMISSIONS, InvitationAnswerRequest, MessageRef } from "@aven/contracts";
import { answerInvitation } from "@aven/mail-engine";
import { readJson, route } from "@/server/api";
import { requireUser } from "@/server/auth";
import { policy, withConnectedMailbox } from "@/server/mailboxes";
import { assertPermission } from "@/server/permissions";
import { rateLimit } from "@/server/rate-limit";
import { saveToSent } from "@/server/sent";

export const dynamic = "force-dynamic";

/** Odpowiedź na zaproszenie na spotkanie (iMIP `REPLY`): ?folder=INBOX */
export const POST = route<{ id: string; uid: string }>(async ({ request, params }) => {
  const user = await requireUser(request);
  await assertPermission(user, AVENMAIL_PERMISSIONS.keys["mail.read"]);
  await assertPermission(user, AVENMAIL_PERMISSIONS.keys["mail.send"]);
  rateLimit(`send:${user.id}`, 60, 60 * 60_000);
  const target = MessageRef.parse({
    folder: request.nextUrl.searchParams.get("folder"),
    uid: Number(params.uid),
  });
  const { answer } = InvitationAnswerRequest.parse(await readJson(request));
  return withConnectedMailbox(user, params.id, async (mailbox) => {
    const { raw } = await answerInvitation(mailbox, policy(), { ...target, answer });
    const savedToSent = await saveToSent(mailbox, raw);
    return { answer, savedToSent };
  });
});
