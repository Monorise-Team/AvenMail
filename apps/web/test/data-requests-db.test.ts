/**
 * K-26 (ADR-0120): usunięcie danych osoby, eksport i usunięcie danych firmy w AvenMail. Prawdziwy PostgreSQL z RLS
 * i atrapa Core. W Acme są Anna i Jan, a w firmie Beta pracuje Ola.
 */
import {
  isCompanyRemoved,
  markCompanyRemoved,
  Prisma,
  uuidv7,
  withCompanyRead,
  withCompanyRemoval,
  withCompanyWrite,
  withUser,
  type Actor,
  type Tx,
} from "@aven/db";
import type * as MailEngine from "@aven/mail-engine";
import { CoreApiError } from "@monorise-team/sdk";
import type { ExportWriter } from "@monorise-team/sdk/exports";
import { createFakeCore, type FakeCore, type FakeOrganizationBuilder } from "@monorise-team/testing";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getMachineCoreClient, resetMachineCoreTokenCache, setCoreRetryForTests } from "@/server/core";
import { CORE_DATA_REQUESTS_WRITE_SCOPE, CORE_MACHINE_SCOPES } from "@/server/core-machine";
import { createAvenMailDataDeletions, DELETED_MODELS, deleteCompanyData, KEPT_MODELS } from "@/server/data-deletions";
import {
  collectCompanyData,
  createAvenMailDataExports,
  EXPORTED_MODELS,
  NOT_EXPORTED_MODELS,
  type CollectOptions,
} from "@/server/data-exports";
import { getDb } from "@/server/db";
import { createCoreEventConsumer } from "@/server/event-feed";
import { createAccount } from "@/server/mailboxes";
import { createAvenMailPersonRemovals, createPersonRemovalStore } from "@/server/person-removals";

const verifyMailbox = vi.hoisted(() => vi.fn<() => Promise<void>>());
vi.mock("@aven/mail-engine", async (original) => ({
  ...(await original<typeof MailEngine>()),
  verifyMailbox,
}));

const FAKE_CORE_URL = "http://core.data-requests.test";
const CLIENT = { clientId: "avenmail-web", clientSecret: "sekret-klienta-tylko-do-testow" };
const CIPHERTEXT = "v1.zaszyfrowane-haslo";

interface Person extends Actor {
  employeeId: string;
}

type Row = Record<string, unknown>;

let fakeCore: FakeCore;
let acme: FakeOrganizationBuilder;
let beta: FakeOrganizationBuilder;
let anna: Person;
let jan: Person;
let ola: Person;

const addPerson = (organization: FakeOrganizationBuilder, firstName: string, lastName: string): Person => {
  const { accountId, employeeId } = organization.addEmployee({ firstName, lastName, products: ["avenmail"] });
  return { organizationId: organization.id, userId: accountId, employeeId };
};

const addMailbox = (person: Person, email: string) =>
  withUser(getDb(), person, (tx) =>
    tx.mailAccount.create({
      data: {
        id: uuidv7(),
        organizationId: person.organizationId,
        userId: person.userId,
        email,
        displayName: "Biuro",
        signatureHtml: "<p>Pozdrawiam</p>",
        imapHost: "imap.acme.test",
        imapPort: 993,
        imapSecurity: "ssl",
        smtpHost: "smtp.acme.test",
        smtpPort: 587,
        smtpSecurity: "starttls",
        passwordCiphertext: CIPHERTEXT,
      },
    }),
  );

const addSession = ({ organizationId, userId }: Person) =>
  getDb().session.create({
    data: { id: uuidv7(), userId, organizationId, expiresAt: new Date(Date.now() + 60_000), data: "zaszyfrowane" },
  });

/** Osobisty szablon i zaufany nadawca osoby; szablon firmowy i podpis firmowy zostają po niej w firmie. */
const addTemplates = (person: Person) =>
  withCompanyWrite(getDb(), person, async (tx) => {
    const { organizationId, userId } = person;
    const template = { organizationId, subject: "Oferta", contentHtml: "<p>Dzień dobry</p>" };
    await tx.mailTemplate.create({ data: { id: uuidv7(), ...template, userId, name: "Osobisty" } });
    await tx.mailTemplate.create({ data: { id: uuidv7(), ...template, userId: null, name: "Firmowy" } });
    await tx.companySignature.create({ data: { organizationId, contentHtml: "<p>Podpis firmy</p>" } });
    await tx.trustedSender.create({ data: { id: uuidv7(), organizationId, userId, address: "biuro@bilans.test" } });
  });

const templatesOf = (person: Person) =>
  withUser(getDb(), person, async (tx) => ({
    templates: (await tx.mailTemplate.findMany({ orderBy: { name: "asc" } })).map(({ name }) => name),
    signature: await tx.companySignature.count(),
    senders: await tx.trustedSender.count(),
  }));

/** Skrzynki, które osoba widzi u siebie, i jej sesje. */
const recordsOf = async (person: Person) => ({
  mailboxes: await withUser(getDb(), person, (tx) => tx.mailAccount.count()),
  sessions: await getDb().session.count({ where: { userId: person.userId } }),
});

const mailboxInput = {
  email: "nowa@acme.test",
  password: "haslo-tylko-do-testow",
  imap: { host: "imap.acme.test", port: 993, security: "ssl" as const },
  smtp: { host: "smtp.acme.test", port: 465, security: "ssl" as const },
};

beforeAll(async () => {
  setCoreRetryForTests(false);
  fakeCore = await createFakeCore({
    issuer: FAKE_CORE_URL,
    coreApiUrl: FAKE_CORE_URL,
    products: [
      { key: "avenmail", ...CLIENT, scopes: [...CORE_MACHINE_SCOPES.split(" "), CORE_DATA_REQUESTS_WRITE_SCOPE] },
    ],
  });
});

beforeEach(async () => {
  fakeCore.reset();
  fakeCore.resetEvents();
  vi.stubEnv("CORE_AUTH_URL", FAKE_CORE_URL);
  vi.stubEnv("CORE_API_URL", FAKE_CORE_URL);
  vi.stubGlobal("fetch", fakeCore.fetch);
  verifyMailbox.mockReset().mockResolvedValue();
  resetMachineCoreTokenCache();
  acme = fakeCore.organization({ name: "Acme", domain: "acme.test" });
  acme.grantEntitlement("avenmail");
  beta = fakeCore.organization({ name: "Beta", domain: "beta.test" });
  beta.grantEntitlement("avenmail");
  anna = addPerson(acme, "Anna", "Nowak");
  jan = addPerson(acme, "Jan", "Kowalski");
  ola = addPerson(beta, "Ola", "Obca");
  for (const [person, email] of [
    [anna, "anna@acme.test"],
    [jan, "jan@acme.test"],
    [ola, "ola@beta.test"],
  ] as const) {
    await addMailbox(person, email);
    await addSession(person);
  }
});

afterEach(async () => {
  for (const { id } of [acme, beta]) await deleteCompanyData(getDb(), { organizationId: id, requestId: uuidv7() });
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

afterAll(async () => {
  setCoreRetryForTests();
  await getDb().$disconnect();
});

/** Core usuwa dane osoby, a AvenMail odbiera zdarzenie z kanału. */
async function removeInCore(person: Person) {
  const request = fakeCore.anonymizeEmployee(person.organizationId, person.employeeId);
  const page = await getMachineCoreClient().listProductEvents({ path: { productKey: "avenmail" }, query: {} });
  const event = page.items.find(
    (item) => item.type === "organization.employee.anonymized" && item.resourceId === person.employeeId,
  );
  if (!event) throw new Error("Atrapa Core nie wysłała zdarzenia");
  await createCoreEventConsumer(getDb()).handle(event);
  return { request, event };
}

describe("usunięcie danych osoby", () => {
  it("usuwa skrzynki z hasłami i sesje osoby, potwierdza to w Core, a dane innych zostawia", async () => {
    await addMailbox(jan, "biuro@acme.test");
    expect(await recordsOf(jan)).toEqual({ mailboxes: 2, sessions: 1 });

    const { request, event } = await removeInCore(jan);

    expect(await recordsOf(jan)).toEqual({ mailboxes: 0, sessions: 0 });
    for (const person of [anna, ola]) expect(await recordsOf(person)).toEqual({ mailboxes: 1, sessions: 1 });

    await createAvenMailPersonRemovals().runOnce();
    expect(fakeCore.dataRequests(acme.id).find(({ id }) => id === request.id)?.products).toMatchObject([
      { product: "avenmail", status: "COMPLETED", retention: null },
    ]);
    // To samo zlecenie w nowym zdarzeniu niczego nie zmienia i nie wraca do kolejki
    await createCoreEventConsumer(getDb()).handle({ ...event, id: uuidv7() });
    expect(await createPersonRemovalStore(getDb()).listUnconfirmed()).toEqual([]);
  });

  it("usuwa osobiste szablony i zaufanych nadawców, a firmowe szablony i podpis firmy zostawia", async () => {
    await addTemplates(jan);
    expect(await templatesOf(jan)).toEqual({ templates: ["Firmowy", "Osobisty"], signature: 1, senders: 1 });
    await removeInCore(jan);
    expect(await templatesOf(jan)).toEqual({ templates: ["Firmowy"], signature: 1, senders: 0 });
    expect(await templatesOf(anna)).toEqual({ templates: ["Firmowy"], signature: 1, senders: 0 });
  });

  it("osoba bez konta też dostaje potwierdzenie", async () => {
    const { event } = await removeInCore(jan);
    const requestId = uuidv7();
    await createCoreEventConsumer(getDb()).handle({
      ...event,
      id: uuidv7(),
      resourceId: uuidv7(),
      data: { requestId, accountId: null },
    });
    expect((await createPersonRemovalStore(getDb()).listUnconfirmed()).map((row) => row.requestId)).toContain(
      requestId,
    );
  });

  it("skrzynka podłączana w chwili usuwania nie zostaje w bazie", async () => {
    // Serwer poczty odpowiada dopiero po usunięciu danych Jana
    verifyMailbox.mockImplementationOnce(async () => {
      await removeInCore(jan);
    });
    await expect(createAccount(jan, mailboxInput)).rejects.toMatchObject({ code: "PRODUCT_ACCESS_REQUIRED" });
    expect((await recordsOf(jan)).mailboxes).toBe(0);
    // Anna z tej samej firmy podłącza skrzynki jak dotychczas
    await createAccount(anna, mailboxInput);
    expect((await recordsOf(anna)).mailboxes).toBe(2);
  });
});

/** Zbiera tabele do pamięci w kształcie pliku JSON. */
async function collect(organizationId: string, options: Partial<CollectOptions> = {}) {
  const tables = new Map<string, Row[]>();
  const writer: ExportWriter = {
    addTable: async ({ name, columns, rows }) => {
      const list: Row[] = [];
      for await (const row of rows) list.push(Object.fromEntries(columns.map(({ key, value }) => [key, value(row)])));
      tables.set(name, list);
    },
    addFile: () => Promise.reject(new Error("AvenMail nie ma plików")),
    describeFolder: () => {},
  };
  const job = { organizationId, organizationName: "Acme", exportId: uuidv7(), attempt: 1 };
  await collectCompanyData(writer, job, new AbortController().signal, {
    db: getDb(),
    core: getMachineCoreClient(),
    ...options,
  });
  return tables;
}

describe("eksport danych firmy", () => {
  it("odbiera zlecenie z Core, wysyła archiwum i potwierdza swoją część", async () => {
    const { id } = fakeCore.requestDataExport(acme.id);
    await createAvenMailDataExports().runOnce();
    expect(fakeCore.dataExports(acme.id)).toMatchObject([
      {
        id,
        parts: [
          { product: null, completedAt: null },
          { product: "avenmail", completedAt: expect.any(String), files: [{ name: "avenmail-1.zip" }] },
        ],
      },
    ]);
  });

  it("oddaje skrzynki wszystkich osób z firmy, bez haseł i bez danych innej firmy", async () => {
    // Małe strony, żeby sprawdzić przejście między nimi
    const tables = await collect(acme.id, { pageSize: 1 });
    expect([...tables.keys()]).toEqual(["skrzynki", "szablony", "podpis-firmowy", "zaufani-nadawcy"]);
    expect(tables.get("skrzynki")).toMatchObject([
      {
        employee: "Anna Nowak",
        employeeId: anna.employeeId,
        accountId: anna.userId,
        email: "anna@acme.test",
        signature: "<p>Pozdrawiam</p>",
        imapHost: "imap.acme.test",
        imapSecurity: "SSL/TLS",
        smtpPort: 587,
        smtpSecurity: "STARTTLS",
      },
      { employee: "Jan Kowalski", email: "jan@acme.test" },
    ]);
    const content = JSON.stringify([...tables.values()]);
    expect(content).not.toContain(CIPHERTEXT);
    expect(content).not.toMatch(/password|beta\.test/i);
  });

  it("oddaje szablony z autorem, podpis firmowy i zaufanych nadawców, bez danych innej firmy", async () => {
    await addTemplates(jan);
    await addTemplates(ola);
    const tables = await collect(acme.id, { pageSize: 1 });
    expect(tables.get("szablony")).toMatchObject([
      { name: "Osobisty", scope: "osobisty", employee: "Jan Kowalski", accountId: jan.userId, subject: "Oferta" },
      { name: "Firmowy", scope: "firmowy", employee: undefined, accountId: null, content: "<p>Dzień dobry</p>" },
    ]);
    expect(tables.get("podpis-firmowy")).toMatchObject([{ content: "<p>Podpis firmy</p>" }]);
    expect(tables.get("zaufani-nadawcy")).toMatchObject([{ employee: "Jan Kowalski", address: "biuro@bilans.test" }]);
  });

  it("po końcu dostępu oddaje dane bez nazwisk, a przy awarii Core przerywa próbę", async () => {
    const failing = (status: number) => ({
      listProductDirectoryEmployees: () =>
        Promise.reject(new CoreApiError({ status, code: "X", message: "Odmowa", details: [], requestId: "r" })),
    });
    expect((await collect(acme.id, { core: failing(403) })).get("skrzynki")).toMatchObject([
      { employee: undefined, accountId: anna.userId },
      { employee: undefined, accountId: jan.userId },
    ]);
    await expect(collect(acme.id, { core: failing(503) })).rejects.toThrow("Odmowa");
  });

  it("w transakcji eksportu nie da się nic zapisać", async () => {
    await expect(withCompanyRead(getDb(), acme.id, (tx) => tx.mailAccount.deleteMany())).rejects.toThrow(
      /read-only transaction/,
    );
  });
});

/** Liczba wierszy firmy w każdej tabeli bazy z kolumną `organization_id`, widziana w trybie usuwania. */
async function removedCompanyRows(organizationId: string): Promise<Record<string, number>> {
  const tables = await getDb().$queryRaw<{ schema: string; name: string }[]>`
    SELECT c.table_schema AS "schema", c.table_name AS "name"
    FROM information_schema.columns c
    WHERE c.column_name = 'organization_id' AND c.table_schema IN ('public', 'auth')
    ORDER BY c.table_name`;
  return withCompanyRemoval(getDb(), organizationId, async (tx: Tx) => {
    const counts: Record<string, number> = {};
    for (const { schema, name } of tables) {
      const [row] = await tx.$queryRawUnsafe<{ count: number }[]>(
        `SELECT count(*)::int AS "count" FROM "${schema}"."${name}" WHERE "organization_id" = $1::uuid`,
        organizationId,
      );
      counts[name] = row!.count;
    }
    return counts;
  });
}

const EMPTY_COMPANY = {
  company_removals: 1,
  company_signatures: 0,
  mail_accounts: 0,
  mail_templates: 0,
  person_removals: 0,
  sessions: 0,
  trusted_senders: 0,
};

describe("usunięcie danych firmy", () => {
  it("usuwa wszystko, co AvenMail ma o firmie, i potwierdza to w Core, a dane innej firmy zostawia", async () => {
    await removeInCore(jan);
    await addTemplates(anna);
    await addTemplates(ola);
    const { id } = fakeCore.requestDataDeletion(acme.id);
    await createAvenMailDataDeletions().runOnce();
    expect(await removedCompanyRows(acme.id)).toEqual(EMPTY_COMPANY);
    expect(fakeCore.dataRequests(acme.id).find((request) => request.id === id)?.products).toMatchObject([
      { product: "avenmail", status: "COMPLETED", retention: null },
    ]);
    expect(await recordsOf(ola)).toEqual({ mailboxes: 1, sessions: 1 });
    expect(await templatesOf(ola)).toEqual({ templates: ["Firmowy", "Osobisty"], signature: 1, senders: 1 });
  });

  it("powtórzone zlecenie się udaje, a spóźniony zapis i spóźnione zdarzenie niczego nie odtwarzają", async () => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await deleteCompanyData(getDb(), { organizationId: acme.id, requestId: uuidv7() });
    }
    await removeInCore(jan);
    await expect(createAccount(anna, mailboxInput)).rejects.toMatchObject({ code: "PRODUCT_ACCESS_REQUIRED" });
    expect(await removedCompanyRows(acme.id)).toEqual(EMPTY_COMPANY);
  });

  it("czeka na zapis, który już trwa", async () => {
    let finishWrite = () => {};
    const writePaused = new Promise<void>((resolve) => (finishWrite = resolve));
    let writeStarted = () => {};
    const started = new Promise<void>((resolve) => (writeStarted = resolve));
    const write = getDb().$transaction(async (tx) => {
      expect(await isCompanyRemoved(tx, acme.id)).toBe(false);
      writeStarted();
      await writePaused;
    });
    await started;
    let marked = false;
    const marking = markCompanyRemoved(getDb(), { organizationId: acme.id, requestId: uuidv7() }).then(() => {
      marked = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(marked).toBe(false);
    finishWrite();
    await Promise.all([write, marking]);
    expect(await getDb().$transaction((tx) => isCompanyRemoved(tx, acme.id))).toBe(true);
  });

  it("baza nie usuwa danych firmy bez zlecenia ani danych innej firmy", async () => {
    await removeInCore(jan);
    // Bez wpisu w company_removals tryb usuwania nie widzi skrzynek i nie usuwa zleceń
    expect(await withCompanyRemoval(getDb(), acme.id, (tx) => tx.mailAccount.deleteMany())).toEqual({ count: 0 });
    await expect(
      withCompanyRemoval(getDb(), acme.id, (tx) => tx.personRemoval.deleteMany({ where: { organizationId: acme.id } })),
    ).rejects.toThrow(/znika tylko razem z firmą/);

    await markCompanyRemoved(getDb(), { organizationId: acme.id, requestId: uuidv7() });
    await withCompanyRemoval(getDb(), acme.id, async (tx) => {
      expect(await tx.mailAccount.updateMany({ data: { displayName: "zmiana" } })).toEqual({ count: 0 });
      expect(await tx.mailAccount.deleteMany({ where: { organizationId: beta.id } })).toEqual({ count: 0 });
    });
    // Zwykły odczyt osoby z oznaczonej firmy nie zyskuje nowych praw
    expect(await withUser(getDb(), jan, (tx) => tx.mailAccount.count())).toBe(0);
    expect(await recordsOf(ola)).toEqual({ mailboxes: 1, sessions: 1 });
  });
});

describe("nowe tabele", () => {
  it("eksport i usuwanie znają każdą tabelę, a każda tabela z RLS pozwala na usunięcie firmy", async () => {
    const models = Object.keys(Prisma.ModelName).sort();
    expect([...EXPORTED_MODELS, ...Object.keys(NOT_EXPORTED_MODELS)].sort()).toEqual(models);
    expect([...DELETED_MODELS, ...Object.keys(KEPT_MODELS)].sort()).toEqual(models);
    const unprotected = await getDb().$queryRaw<{ name: string }[]>`
      SELECT c.relname AS "name" FROM pg_class c
      WHERE c.relrowsecurity
        AND (SELECT count(*) FROM pg_policy p
             WHERE p.polrelid = c.oid AND p.polname IN ('company_removal_select', 'company_removal_delete')) <> 2`;
    expect(unprotected).toEqual([]);
  });
});
