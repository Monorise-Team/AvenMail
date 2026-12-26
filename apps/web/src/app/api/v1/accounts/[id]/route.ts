import { AVENMAIL_PERMISSIONS, MailAccountUpdate } from "@aven/contracts";
import { readJson, route } from "@/server/api";
import { requireUser } from "@/server/auth";
import { deleteAccount, updateAccount } from "@/server/mailboxes";
import { assertPermission } from "@/server/permissions";

export const dynamic = "force-dynamic";

/** Nazwa nadawcy i podpis własnej skrzynki; wystarczy uprawnienie do pisania, bo połączenie się nie zmienia. */
export const PATCH = route<{ id: string }>(async ({ request, params }) => {
  const user = await requireUser(request);
  await assertPermission(user, AVENMAIL_PERMISSIONS.keys["mail.send"]);
  return updateAccount(user, params.id, MailAccountUpdate.parse(await readJson(request)));
});

/** Usuwa skrzynkę z AvenMail (u dostawcy poczty zostaje bez zmian). */
export const DELETE = route<{ id: string }>(async ({ request, params }) => {
  const user = await requireUser(request);
  await assertPermission(user, AVENMAIL_PERMISSIONS.keys["mailboxes.manage"]);
  await deleteAccount(user, params.id);
  return null;
});
