import { AVENMAIL_PERMISSIONS, FolderMessagesRequest } from "@aven/contracts";
import { changeFolderMessages } from "@aven/mail-engine";
import { readJson, route } from "@/server/api";
import { requireUser } from "@/server/auth";
import { policy, withConnectedMailbox } from "@/server/mailboxes";
import { assertPermission } from "@/server/permissions";

export const dynamic = "force-dynamic";

/** Wszystkie wiadomości folderu naraz: oznaczenie jako przeczytane albo opróżnienie Kosza i Spamu. */
export const POST = route<{ id: string }>(async ({ request, params }) => {
  const user = await requireUser(request);
  await assertPermission(user, AVENMAIL_PERMISSIONS.keys["mail.read"]);
  const input = FolderMessagesRequest.parse(await readJson(request));
  await withConnectedMailbox(user, params.id, (mailbox) => changeFolderMessages(mailbox, policy(), input));
  return null;
});
