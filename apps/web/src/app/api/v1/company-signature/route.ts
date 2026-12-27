import { CompanySignatureUpdate } from "@aven/contracts";
import { readJson, route } from "@/server/api";
import { requireUser } from "@/server/auth";
import { assertCompanyTemplates, assertTemplatesRead } from "@/server/permissions";
import { getCompanySignature, setCompanySignature } from "@/server/templates";

export const dynamic = "force-dynamic";

export const GET = route(async ({ request }) => {
  const user = await requireUser(request);
  await assertTemplatesRead(user);
  return getCompanySignature(user);
});

export const PUT = route(async ({ request }) => {
  const user = await requireUser(request);
  await assertCompanyTemplates(user);
  return setCompanySignature(user, CompanySignatureUpdate.parse(await readJson(request)));
});
