import { AVENMAIL_PERMISSIONS } from "@aven/contracts";
import { deleteDraft } from "@aven/mail-engine";
import { z } from "zod";
import { route } from "@/server/api";
import { requireUser } from "@/server/auth";
import { policy, withConnectedMailbox } from "@/server/mailboxes";
import { assertPermission } from "@/server/permissions";

export const dynamic = "force-dynamic";

const Target = z.object({
  uid: z.coerce.number().int().positive(),
  folder: z.string().min(1).max(1000),
});

type Params = { id: string; uid: string };

/** Trwale usuwa jedną wersję roboczą z folderu wersji roboczych (sprawdza flagę `\Draft`). */
export const DELETE = route<Params>(async ({ request, params }) => {
  const user = await requireUser(request);
  await assertPermission(user, AVENMAIL_PERMISSIONS.keys["mail.send"]);
  await assertPermission(user, AVENMAIL_PERMISSIONS.keys["mail.read"]);
  const draftTarget = Target.parse({ uid: params.uid, folder: request.nextUrl.searchParams.get("folder") });
  await withConnectedMailbox(user, params.id, (mailbox) => deleteDraft(mailbox, policy(), draftTarget));
  return null;
});
