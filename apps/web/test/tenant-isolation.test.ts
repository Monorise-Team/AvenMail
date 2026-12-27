/**
 * Testy separacji firm na bazie PostgreSQL (ADR-0037) za pomocą `checkTenantIsolation`
 * z `@monorise-team/testing` dla każdej tabeli z danymi osób i firm.
 *
 * Wymaga uruchomionej bazy testowej (`pnpm db:up && pnpm db:migrate`, rola `aven_mail_app` z RLS).
 */
import { uuidv7, withCompanyWrite, withUser, type Actor } from "@aven/db";
import { checkTenantIsolation, formatViolations } from "@monorise-team/testing";
import { afterAll, describe, expect, it } from "vitest";
import { getDb } from "@/server/db";

afterAll(async () => {
  await getDb().$disconnect();
});

describe("Separacja firm w bazie danych (checkTenantIsolation, ADR-0037)", () => {
  it("withUser: firma B nigdy nie odczytuje skrzynek, szablonów, podpisu ani zaufanych nadawców firmy A", async () => {
    const db = getDb();
    const actorsByTenant = new Map<string, Actor>();

    const actorFor = (tenantId: string): Actor => {
      let actor = actorsByTenant.get(tenantId);
      if (!actor) {
        actor = { organizationId: tenantId, userId: uuidv7() };
        actorsByTenant.set(tenantId, actor);
      }
      return actor;
    };

    const readRows = (actor: Actor) =>
      withUser(db, actor, async (tx) => [
        ...(await tx.mailAccount.findMany({ select: { id: true, organizationId: true } })),
        ...(await tx.mailTemplate.findMany({ select: { id: true, organizationId: true } })),
        ...(await tx.companySignature.findMany({ select: { organizationId: true } })),
        ...(await tx.trustedSender.findMany({ select: { id: true, organizationId: true } })),
      ]);

    const result = await checkTenantIsolation({
      seedAsTenant: async (tenantId) => {
        const actor = actorFor(tenantId);
        const { organizationId, userId } = actor;
        await withCompanyWrite(db, actor, async (tx) => {
          await tx.mailAccount.create({
            data: {
              id: uuidv7(),
              organizationId,
              userId,
              email: `anna-${userId.slice(0, 8)}@acme.test`,
              displayName: "Anna Nowak",
              imapHost: "imap.acme.test",
              imapPort: 993,
              imapSecurity: "ssl",
              smtpHost: "smtp.acme.test",
              smtpPort: 465,
              smtpSecurity: "ssl",
              passwordCiphertext: "v1.zaszyfrowane",
            },
          });
          const text = { name: "Oferta", subject: "", contentHtml: "<p>Oferta</p>" };
          await tx.mailTemplate.createMany({
            data: [userId, null].map((owner) => ({ id: uuidv7(), organizationId, userId: owner, ...text })),
          });
          await tx.companySignature.create({ data: { organizationId, contentHtml: "<p>Acme</p>" } });
          await tx.trustedSender.create({
            data: { id: uuidv7(), organizationId, userId, address: "biuro@bilans.test" },
          });
        });
        expect(await readRows(actor)).toHaveLength(5);
      },
      readAsTenant: async (tenantId) => {
        const actor = actorFor(tenantId);
        return readRows(actor);
      },
      cleanup: async ({ tenantAId, tenantBId }) => {
        for (const tenantId of [tenantAId, tenantBId]) {
          const actor = actorsByTenant.get(tenantId);
          if (actor) {
            await withCompanyWrite(db, actor, async (tx) => {
              await tx.mailAccount.deleteMany();
              await tx.mailTemplate.deleteMany();
              await tx.companySignature.deleteMany();
              await tx.trustedSender.deleteMany();
            });
          }
        }
      },
    });

    expect(result.passed, formatViolations(result.violations)).toBe(true);
  });
});
