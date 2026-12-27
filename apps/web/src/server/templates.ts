import "server-only";
import {
  AVENMAIL_PERMISSIONS,
  MAX_TEMPLATES,
  type CompanySignature,
  type CompanySignatureUpdate,
  type CreateTemplateRequest,
  type MailTemplate,
  type TemplateScope,
  type UpdateTemplateRequest,
} from "@aven/contracts";
import { uuidv7, withCompanyWrite, withUser, type Actor, type MailTemplateModel, type Tx } from "@aven/db";
import { ApiFailure, assertId } from "./api";
import type { Caller } from "./auth";
import { getDb } from "./db";
import { assertActorActive, assertCompanyTemplates, assertPermission } from "./permissions";

/**
 * Szablony wiadomości i podpis firmowy (ADR-0129). Osobisty szablon widzi tylko autor, a firmowe zmienia osoba
 * z uprawnieniem `avenmail.templates.manage`. RLS pilnuje tego samego: firmowy wiersz zapisze tylko `withCompanyWrite`.
 */

const NOT_FOUND = "Nie ma takiego szablonu";

const scopeOf = (row: Pick<MailTemplateModel, "userId">): TemplateScope => (row.userId ? "personal" : "company");

const toTemplate = (row: MailTemplateModel): MailTemplate => ({
  id: row.id,
  scope: scopeOf(row),
  name: row.name,
  subject: row.subject,
  content: row.contentHtml,
  updatedAt: row.updatedAt.toISOString(),
});

/** Uprawnienie do zmiany szablonu i transakcja, w której baza na nią pozwoli. */
async function writeTemplate<T>(caller: Caller, scope: TemplateScope, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (scope === "company") {
    await assertCompanyTemplates(caller);
    return withCompanyWrite(getDb(), caller, fn);
  }
  await assertPermission(caller, AVENMAIL_PERMISSIONS.keys["mail.send"]);
  return withUser(getDb(), caller, fn);
}

/** Szablony osoby i jej firmy, według nazwy. */
export async function listTemplates(actor: Actor): Promise<MailTemplate[]> {
  const rows = await withUser(getDb(), actor, (tx) => tx.mailTemplate.findMany());
  return rows.map(toTemplate).sort((a, b) => a.name.localeCompare(b.name, "pl") || a.id.localeCompare(b.id));
}

export async function createTemplate(
  caller: Caller,
  { scope, name, subject = "", content }: CreateTemplateRequest,
): Promise<MailTemplate> {
  const userId = scope === "personal" ? caller.userId : null;
  const row = await writeTemplate(caller, scope, async (tx) => {
    await assertActorActive(tx, caller);
    if ((await tx.mailTemplate.count({ where: { userId } })) >= MAX_TEMPLATES) {
      const whose = scope === "personal" ? "osobistych" : "firmowych";
      throw new ApiFailure(409, "CONFLICT", `Można mieć najwyżej ${MAX_TEMPLATES} szablonów ${whose}`);
    }
    const id = uuidv7();
    return tx.mailTemplate.create({
      data: { id, organizationId: caller.organizationId, userId, name, subject, contentHtml: content },
    });
  });
  return toTemplate(row);
}

/** Czyj jest szablon, który osoba widzi; od tego zależy uprawnienie do zmiany. */
async function findScope(actor: Actor, templateId: string): Promise<TemplateScope> {
  assertId(templateId, NOT_FOUND);
  const row = await withUser(getDb(), actor, (tx) =>
    tx.mailTemplate.findFirst({ where: { id: templateId }, select: { userId: true } }),
  );
  if (!row) throw new ApiFailure(404, "NOT_FOUND", NOT_FOUND);
  return scopeOf(row);
}

export async function updateTemplate(
  caller: Caller,
  templateId: string,
  { name, subject, content }: UpdateTemplateRequest,
): Promise<MailTemplate> {
  const [row] = await writeTemplate(caller, await findScope(caller, templateId), (tx) =>
    tx.mailTemplate.updateManyAndReturn({ where: { id: templateId }, data: { name, subject, contentHtml: content } }),
  );
  if (!row) throw new ApiFailure(404, "NOT_FOUND", NOT_FOUND);
  return toTemplate(row);
}

export async function deleteTemplate(caller: Caller, templateId: string): Promise<void> {
  const { count } = await writeTemplate(caller, await findScope(caller, templateId), (tx) =>
    tx.mailTemplate.deleteMany({ where: { id: templateId } }),
  );
  if (!count) throw new ApiFailure(404, "NOT_FOUND", NOT_FOUND);
}

export async function getCompanySignature(actor: Actor): Promise<CompanySignature> {
  const row = await withUser(getDb(), actor, (tx) => tx.companySignature.findFirst());
  return { content: row?.contentHtml ?? null };
}

/**
 * Zmienia tylko wzór: podpisy już wstawione do skrzynek zostają, bo osoba mogła je poprawić. Trasa sprawdza wcześniej
 * `assertCompanyTemplates`.
 */
export async function setCompanySignature(
  actor: Actor,
  { content }: CompanySignatureUpdate,
): Promise<CompanySignature> {
  const { organizationId } = actor;
  await withCompanyWrite(getDb(), actor, async (tx) => {
    await assertActorActive(tx, actor);
    if (!content) {
      await tx.companySignature.deleteMany();
      return;
    }
    await tx.companySignature.upsert({
      where: { organizationId },
      create: { organizationId, contentHtml: content },
      update: { contentHtml: content },
    });
  });
  return { content: content || null };
}
