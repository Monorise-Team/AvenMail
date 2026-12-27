import { UpdateTemplateRequest } from "@aven/contracts";
import { readJson, route } from "@/server/api";
import { requireUser } from "@/server/auth";
import { assertTemplatesRead } from "@/server/permissions";
import { deleteTemplate, updateTemplate } from "@/server/templates";

export const dynamic = "force-dynamic";

/** Prawo do zmiany zależy od tego, czyj jest szablon; sprawdzają je `updateTemplate` i `deleteTemplate`. */
export const PATCH = route<{ id: string }>(async ({ request, params }) => {
  const user = await requireUser(request);
  await assertTemplatesRead(user);
  return updateTemplate(user, params.id, UpdateTemplateRequest.parse(await readJson(request)));
});

export const DELETE = route<{ id: string }>(async ({ request, params }) => {
  const user = await requireUser(request);
  await assertTemplatesRead(user);
  await deleteTemplate(user, params.id);
  return null;
});
