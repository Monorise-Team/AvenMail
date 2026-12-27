import { AVENMAIL_PERMISSIONS, NewslettersQuery } from "@aven/contracts";
import { listNewsletters } from "@aven/mail-engine";
import { route } from "@/server/api";
import { requireUser } from "@/server/auth";
import { policy, withConnectedMailbox } from "@/server/mailboxes";
import { assertPermission } from "@/server/permissions";
import { rateLimit } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

/** Nadawcy newsletterów z folderu: ?folder=INBOX&since=2026-01-01 */
export const GET = route<{ id: string }>(async ({ request, params }) => {
  const user = await requireUser(request);
  await assertPermission(user, AVENMAIL_PERMISSIONS.keys["mail.read"]);
  // Czyta nagłówki nawet kilku tysięcy wiadomości
  rateLimit(`newsletters:${user.id}`, 30, 60_000);
  const query = NewslettersQuery.parse(Object.fromEntries(request.nextUrl.searchParams));
  return withConnectedMailbox(user, params.id, (mailbox) => listNewsletters(mailbox, policy(), query));
});
