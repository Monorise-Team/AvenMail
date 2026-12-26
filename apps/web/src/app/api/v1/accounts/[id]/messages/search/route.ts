import { AVENMAIL_PERMISSIONS, SearchRequest } from "@aven/contracts";
import { searchMessages } from "@aven/mail-engine";
import { readJson, route } from "@/server/api";
import { requireUser } from "@/server/auth";
import { policy, withConnectedMailbox } from "@/server/mailboxes";
import { assertPermission } from "@/server/permissions";
import { rateLimit } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

/** POST celowo: szukany tekst jest prywatny i nie może trafić do adresu URL ani logów dostępu. */
export const POST = route<{ id: string }>(async ({ request, params }) => {
  const user = await requireUser(request);
  await assertPermission(user, AVENMAIL_PERMISSIONS.keys["mail.read"]);
  rateLimit(`search:${user.id}`, 60, 60_000);
  const query = SearchRequest.parse(await readJson(request));
  return withConnectedMailbox(user, params.id, (mailbox) => searchMessages(mailbox, policy(), query));
});
