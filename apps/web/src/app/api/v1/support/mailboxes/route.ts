import { route } from "@/server/api";
import { requireUser } from "@/server/auth";
import { listSupportMailboxes } from "@/server/support-mailboxes";

export const dynamic = "force-dynamic";

/** Skrzynki firmy dla operatora Monorise w trybie wsparcia (ADR-0119). */
export const GET = route(async ({ request }) => listSupportMailboxes(await requireUser(request)));
