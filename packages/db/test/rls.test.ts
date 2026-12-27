import { afterAll, describe, expect, it } from "vitest";
import { createDb, uuidv7, withCompanyWrite, withUser, type Actor } from "../src/index.js";

// Rola aplikacji (aven_mail_app): RLS obowiązuje ją zawsze. Lokalnie: pnpm db:up && pnpm db:migrate.
const url =
  process.env.AVEN_TEST_APP_DATABASE_URL ?? "postgresql://aven_mail_app:aven_mail_app@localhost:5434/aven_mail_test";
const db = createDb(url);

const acme = uuidv7();
const globex = uuidv7();
const anna: Actor = { organizationId: acme, userId: uuidv7() };
const bartek: Actor = { organizationId: acme, userId: uuidv7() };
const celina: Actor = { organizationId: globex, userId: uuidv7() };

const mailbox = (actor: Actor, email: string) => ({
  id: uuidv7(),
  organizationId: actor.organizationId,
  userId: actor.userId,
  email,
  imapHost: "imap.acme.test",
  imapPort: 993,
  imapSecurity: "ssl" as const,
  smtpHost: "smtp.acme.test",
  smtpPort: 465,
  smtpSecurity: "ssl" as const,
  passwordCiphertext: "v1.zaszyfrowane",
});

afterAll(async () => {
  for (const actor of [anna, bartek, celina]) {
    await withCompanyWrite(db, actor, async (tx) => {
      await tx.mailAccount.deleteMany();
      await tx.mailTemplate.deleteMany();
      await tx.companySignature.deleteMany();
      await tx.trustedSender.deleteMany();
    });
  }
  await db.session.deleteMany({ where: { organizationId: { in: [acme, globex] } } });
  await db.$executeRaw`DELETE FROM "public"."processed_events" WHERE "consumer" = 'avenmail-rls-test'`;
  await db.$executeRaw`DELETE FROM "public"."event_feed_cursors" WHERE "id" = 'core-rls-test'`;
  await db.$disconnect();
});

describe("RLS: skrzynki widzi tylko ich właściciel w swojej firmie", () => {
  it("rola aven_mail_app nie jest superużytkownikiem i nie ma BYPASSRLS", async () => {
    const rows = await db.$queryRaw<{ rolsuper: boolean; rolbypassrls: boolean }[]>`
      SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user
    `;
    expect(rows).toEqual([{ rolsuper: false, rolbypassrls: false }]);
  });

  it("tabele z danymi osób i firm mają włączone i wymuszone RLS (ENABLE + FORCE ROW LEVEL SECURITY)", async () => {
    const rows = await db.$queryRaw<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }[]>`
      SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname IN ('mail_accounts', 'mail_templates', 'company_signatures', 'trusted_senders')
      ORDER BY c.relname
    `;
    expect(rows).toEqual(
      ["company_signatures", "mail_accounts", "mail_templates", "trusted_senders"].map((relname) => ({
        relname,
        relrowsecurity: true,
        relforcerowsecurity: true,
      })),
    );
  });

  it("Anna widzi swoją skrzynkę, Bartek z tej samej firmy i Celina z innej nie", async () => {
    const own = await withUser(db, anna, (tx) => tx.mailAccount.create({ data: mailbox(anna, "anna@acme.test") }));
    expect(await withUser(db, anna, (tx) => tx.mailAccount.count())).toBe(1);
    expect(await withUser(db, bartek, (tx) => tx.mailAccount.findUnique({ where: { id: own.id } }))).toBeNull();
    expect(await withUser(db, celina, (tx) => tx.mailAccount.count())).toBe(0);
    // Bez ustawionej osoby i firmy baza nie zwraca nic
    expect(await db.mailAccount.count()).toBe(0);
  });

  it("nie da się zapisać skrzynki w cudzym imieniu ani zmienić cudzej", async () => {
    await expect(
      withUser(db, anna, (tx) => tx.mailAccount.create({ data: mailbox(bartek, "bartek@acme.test") })),
    ).rejects.toThrow();
    await expect(
      withUser(db, anna, (tx) => tx.mailAccount.create({ data: mailbox(celina, "celina@globex.test") })),
    ).rejects.toThrow();

    const bartekMailbox = await withUser(db, bartek, (tx) =>
      tx.mailAccount.create({ data: mailbox(bartek, "bartek@acme.test") }),
    );
    const changed = await withUser(db, anna, (tx) =>
      tx.mailAccount.updateMany({ where: { id: bartekMailbox.id }, data: { displayName: "przejęta" } }),
    );
    expect(changed.count).toBe(0);
    const removed = await withUser(db, celina, (tx) => tx.mailAccount.deleteMany({ where: { id: bartekMailbox.id } }));
    expect(removed.count).toBe(0);
  });

  it("sesje przeglądarki i tabele kanału zdarzeń są dostępne bez ustawionej firmy", async () => {
    const id = `skrot-${uuidv7()}`;
    await db.session.create({
      data: { id, userId: anna.userId, organizationId: acme, expiresAt: new Date(Date.now() + 60_000), data: "x" },
    });
    expect((await db.session.findUnique({ where: { id } }))?.userId).toBe(anna.userId);
    await db.session.delete({ where: { id } });

    await db.$executeRaw`
      INSERT INTO "public"."event_feed_cursors" ("id", "sequence", "updated_at")
      VALUES ('core-rls-test', '42', CURRENT_TIMESTAMP)
      ON CONFLICT ("id") DO UPDATE SET "sequence" = EXCLUDED."sequence", "updated_at" = CURRENT_TIMESTAMP
    `;
    const cursors = await db.$queryRaw<{ sequence: string }[]>`
      SELECT "sequence" FROM "public"."event_feed_cursors" WHERE "id" = 'core-rls-test'
    `;
    expect(cursors).toEqual([{ sequence: "42" }]);

    const eventId = uuidv7();
    await db.$executeRaw`
      INSERT INTO "public"."processed_events" ("consumer", "event_id", "processed_at")
      VALUES ('avenmail-rls-test', ${eventId}::uuid, CURRENT_TIMESTAMP)
    `;
    const processed = await db.$queryRaw<{ eventId: string }[]>`
      SELECT "event_id"::text AS "eventId"
      FROM "public"."processed_events"
      WHERE "consumer" = 'avenmail-rls-test' AND "event_id" = ${eventId}::uuid
    `;
    expect(processed).toEqual([{ eventId }]);
  });

  it("rola aplikacji nie widzi historii migracji", async () => {
    await expect(db.$queryRaw`SELECT count(*) FROM public._prisma_migrations`).rejects.toThrow(/permission denied/);
  });
});

const template = (actor: Actor, name: string, userId: string | null = actor.userId) => ({
  id: uuidv7(),
  organizationId: actor.organizationId,
  userId,
  name,
  subject: "",
  contentHtml: "<p>Dzień dobry</p>",
});
const namesOf = async (actor: Actor) =>
  (await withUser(db, actor, (tx) => tx.mailTemplate.findMany({ orderBy: { name: "asc" } }))).map(({ name }) => name);

describe("RLS: szablony, podpis firmowy i zaufani nadawcy (ADR-0129)", () => {
  it("osobisty szablon widzi tylko autor, a firmowy cała firma i nikt spoza niej", async () => {
    await withUser(db, anna, (tx) => tx.mailTemplate.create({ data: template(anna, "Osobisty Anny") }));
    await withCompanyWrite(db, anna, (tx) => tx.mailTemplate.create({ data: template(anna, "Firmowy", null) }));
    await withUser(db, celina, (tx) => tx.mailTemplate.create({ data: template(celina, "Osobisty Celiny") }));
    expect(await namesOf(anna)).toEqual(["Firmowy", "Osobisty Anny"]);
    expect(await namesOf(bartek)).toEqual(["Firmowy"]);
    expect(await namesOf(celina)).toEqual(["Osobisty Celiny"]);
  });

  it("zwykła transakcja osoby nie zapisze, nie zmieni i nie usunie niczego firmowego", async () => {
    await withCompanyWrite(db, anna, (tx) =>
      tx.companySignature.upsert({
        where: { organizationId: acme },
        create: { organizationId: acme, contentHtml: "<p>Acme</p>" },
        update: { contentHtml: "<p>Acme</p>" },
      }),
    );
    await expect(
      withUser(db, bartek, (tx) => tx.mailTemplate.create({ data: template(bartek, "Podrzucony", null) })),
    ).rejects.toThrow(/row-level security/);
    await withUser(db, bartek, async (tx) => {
      expect(await tx.companySignature.findMany({ select: { contentHtml: true } })).toEqual([
        { contentHtml: "<p>Acme</p>" },
      ]);
      const firmowe = { where: { userId: null } };
      expect(await tx.mailTemplate.updateMany({ ...firmowe, data: { name: "Zmieniony" } })).toEqual({ count: 0 });
      expect(await tx.mailTemplate.deleteMany(firmowe)).toEqual({ count: 0 });
      expect(await tx.companySignature.updateMany({ data: { contentHtml: "x" } })).toEqual({ count: 0 });
      expect(await tx.companySignature.deleteMany()).toEqual({ count: 0 });
    });
    // Osobistego szablonu nie da się też zamienić w firmowy
    await expect(
      withUser(db, anna, (tx) =>
        tx.mailTemplate.updateMany({ where: { userId: anna.userId }, data: { userId: null } }),
      ),
    ).rejects.toThrow(/row-level security/);
    expect(await namesOf(bartek)).toEqual(["Firmowy"]);
  });

  it("zapis firmowy nie sięga osobistych szablonów innych osób ani innej firmy", async () => {
    await withCompanyWrite(db, bartek, async (tx) => {
      expect(await tx.mailTemplate.updateMany({ data: { subject: "Oferta" } })).toEqual({ count: 1 });
    });
    await expect(
      withCompanyWrite(db, celina, (tx) => tx.mailTemplate.create({ data: template(anna, "Obcy", null) })),
    ).rejects.toThrow(/row-level security/);
    await withCompanyWrite(db, celina, async (tx) => {
      expect(await tx.companySignature.count()).toBe(0);
      expect(await tx.mailTemplate.count({ where: { userId: null } })).toBe(0);
    });
  });

  it("zaufanych nadawców widzi tylko osoba, a adres jest zapisany małymi literami", async () => {
    const sender = (address: string) => ({ id: uuidv7(), organizationId: acme, userId: anna.userId, address });
    await withUser(db, anna, (tx) => tx.trustedSender.create({ data: sender("biuro@bilans.test") }));
    expect(await withUser(db, anna, (tx) => tx.trustedSender.count())).toBe(1);
    expect(await withCompanyWrite(db, bartek, (tx) => tx.trustedSender.count())).toBe(0);
    await expect(
      withUser(db, anna, (tx) => tx.trustedSender.create({ data: sender("Biuro@Bilans.test") })),
    ).rejects.toThrow(/trusted_senders_address_lowercase/);
    await expect(
      withUser(db, bartek, (tx) => tx.trustedSender.create({ data: sender("inny@bilans.test") })),
    ).rejects.toThrow(/row-level security/);
  });
});
