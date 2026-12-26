import { AVENMAIL_PERMISSIONS, FilesQuery } from "@aven/contracts";
import { listFiles } from "@aven/mail-engine";
import { route } from "@/server/api";
import { requireUser } from "@/server/auth";
import { policy, withConnectedMailbox } from "@/server/mailboxes";
import { assertPermission } from "@/server/permissions";
import { rateLimit } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

/** Spis plików ze skrzynki, od najnowszych: ?folder=Klienci&since=2026-01-01&page=1&pageSize=100 */
export const GET = route<{ id: string }>(async ({ request, params }) => {
  const user = await requireUser(request);
  await assertPermission(user, AVENMAIL_PERMISSIONS.keys["mail.read"]);
  // Każda strona to szukanie w kilku folderach naraz
  rateLimit(`files:${user.id}`, 60, 60_000);
  const query = FilesQuery.parse(Object.fromEntries(request.nextUrl.searchParams));
  return withConnectedMailbox(user, params.id, (mailbox) => listFiles(mailbox, policy(), query));
});
