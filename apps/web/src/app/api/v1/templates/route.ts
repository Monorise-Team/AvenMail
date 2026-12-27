import { CreateTemplateRequest } from "@aven/contracts";
import { readJson, route } from "@/server/api";
import { requireUser } from "@/server/auth";
import { assertTemplatesRead } from "@/server/permissions";
import { createTemplate, listTemplates } from "@/server/templates";

export const dynamic = "force-dynamic";

export const GET = route(async ({ request }) => {
  const user = await requireUser(request);
  await assertTemplatesRead(user);
  return listTemplates(user);
});

/** Osobisty szablon wymaga prawa wysyłania, a firmowy `avenmail.templates.manage`; sprawdza to `createTemplate`. */
export const POST = route(
  async ({ request }) => {
    const user = await requireUser(request);
    await assertTemplatesRead(user);
    return createTemplate(user, CreateTemplateRequest.parse(await readJson(request)));
  },
  { status: 201 },
);
