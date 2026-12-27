/**
 * Tryb wsparcia (ADR-0119): operator Monorise za zgodą Ownera ogląda ustawienia skrzynek firmy, bez haseł, folderów
 * i wiadomości. Pełna droga na prawdziwych trasach: logowanie, sesja w PostgreSQL, odczyt z wpisem w dzienniku firmy
 * i odmowa wszystkiego innego. Core udaje `createFakeCore`.
 *
 * Wymaga uruchomionej bazy testowej PostgreSQL (`pnpm db:up && pnpm db:migrate`), bez GreenMail.
 */
import type * as MailEngine from "@aven/mail-engine";
import { uuidv7, withCompanyRead, withUser, type Actor } from "@aven/db";
import { checkSupportMode, createFakeCore, type FakeCore, type FakeOrganizationBuilder } from "@monorise-team/testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import * as callback from "@/app/api/auth/callback/route";
import * as signIn from "@/app/api/auth/sign-in/route";
import { resetAuthForTests } from "@/server/auth";
import { config } from "@/server/config";
import { resetMachineCoreTokenCache, setCoreRetryForTests } from "@/server/core";
import { CORE_AUDIT_WRITE_SCOPE, CORE_MACHINE_SCOPES, CORE_PERMISSIONS_REGISTER_SCOPE } from "@/server/core-machine";
import { registerWithCore } from "@/server/core-registration";
import { deleteCompanyData } from "@/server/data-deletions";
import { getDb } from "@/server/db";
import { invalidatePermissionCache } from "@/server/permissions";
import { ROUTE_LIST, ROUTES, SUPPORT_ROUTES } from "@/server/routes";
import { SUPPORT_ONLY_MESSAGE } from "@/server/support-mailboxes";
import { dispatchNextRoute } from "./helpers/api-routes";

/** Każde użycie silnika poczty przez operatora byłoby błędem, więc test liczy wywołania. */
const mailEngine = vi.hoisted(() => ({
  withImap: vi.fn(),
  verifyMailbox: vi.fn(),
  sendMessage: vi.fn(),
  searchMessages: vi.fn(),
  listFiles: vi.fn(),
  listNewsletters: vi.fn(),
  listContacts: vi.fn(),
  getMessageDetails: vi.fn(),
  getMessageSource: vi.fn(),
  unsubscribe: vi.fn(),
  answerInvitation: vi.fn(),
  getThread: vi.fn(),
  saveDraft: vi.fn(),
  deleteDraft: vi.fn(),
  createFolder: vi.fn(),
  updateFolder: vi.fn(),
  deleteFolder: vi.fn(),
  changeFolderMessages: vi.fn(),
}));
vi.mock("@aven/mail-engine", async (original) => ({ ...(await original<typeof MailEngine>()), ...mailEngine }));

const API = "http://aven.localhost:3000";
const FAKE_CORE_URL = "http://core.support.test";
const CLIENT = { clientId: "avenmail-web", clientSecret: "sekret-klienta-tylko-do-testow" };
const CIPHERTEXT = "v1.zaszyfrowane-haslo";
const SIGNATURE = "<p>Podpis osoby</p>";

let fakeCore: FakeCore;
let acme: FakeOrganizationBuilder;
let beta: FakeOrganizationBuilder;
let jan: Actor;
let janMailbox: string;
/** Firmy z tych testów, także założone przez `checkSupportMode`, żeby usunąć tylko ich sesje. */
let organizationSpy: MockInstance<FakeCore["organization"]>;

async function handler(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname === "/api/auth/sign-in") return signIn.GET(request);
  if (pathname === "/api/auth/callback") return callback.GET(request);
  return dispatchNextRoute(request);
}

const cookiesOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((header) => header.split(";")[0] ?? "")
    .filter((pair) => !pair.endsWith("="))
    .join("; ");

/** Zwykłe logowanie AvenMail, które w Core kończy operator z ważnym wejściem. */
async function signInAsOperator(entryId: string): Promise<string> {
  const started = await handler(new Request(`${API}/api/auth/sign-in`));
  const callbackUrl = fakeCore.approveSupportSignIn(entryId, started.headers.get("location") ?? "");
  return cookiesOf(await handler(new Request(callbackUrl, { headers: { cookie: cookiesOf(started) } })));
}

const senderFor = (headers: Record<string, string>) => async (method: string, path: string, body?: unknown) => {
  const { origin, host } = new URL(config.appUrl);
  const response = await handler(
    new Request(`${origin}${path}`, {
      method,
      headers: { ...headers, origin, host, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- w testach czytamy odpowiedzi API swobodnie
  const { data, error } = (await response.json()) as { data: any; error: any };
  return { status: response.status, data, error };
};

async function enterAsOperator(organization = acme) {
  const grant = fakeCore.grantSupportAccess(organization.id, { products: ["avenmail"], durationHours: 48 });
  const entry = fakeCore.enterSupport(grant.id, { product: "avenmail" });
  return { grant, entry, send: senderFor({ cookie: await signInAsOperator(entry.id) }) };
}

const entriesOf = (grantId: string) =>
  fakeCore.auditEntries().filter(({ supportAccessGrantId }) => supportAccessGrantId === grantId);

function addPerson(organization: FakeOrganizationBuilder, firstName: string, lastName: string, isOwner = false): Actor {
  const { accountId } = organization.addEmployee({ firstName, lastName, isOwner, products: ["avenmail"] });
  return { organizationId: organization.id, userId: accountId };
}

const addMailbox = async (actor: Actor, email: string) => {
  const { id } = await withUser(getDb(), actor, (tx) =>
    tx.mailAccount.create({
      data: {
        id: uuidv7(),
        ...actor,
        email,
        displayName: "Biuro",
        signatureHtml: SIGNATURE,
        imapHost: "imap.acme.test",
        imapPort: 993,
        imapSecurity: "ssl",
        smtpHost: "smtp.acme.test",
        smtpPort: 25,
        smtpSecurity: "starttls",
        passwordCiphertext: CIPHERTEXT,
      },
    }),
  );
  return id;
};

/** Adres trasy z prawdziwą skrzynką Jana, żeby odmowa nie wynikała z braku skrzynki. */
const urlOf = (path: string) => path.replace("{id}", janMailbox).replace("{uid}", "1");

const CLOSED_ROUTES = ROUTE_LIST.filter(
  (route) => route.path !== ROUTES.getHealth.path && !SUPPORT_ROUTES.includes(route),
);

beforeAll(async () => {
  vi.stubEnv("CORE_AUTH_URL", FAKE_CORE_URL);
  vi.stubEnv("CORE_API_URL", FAKE_CORE_URL);
  delete process.env.AVEN_CORE_JWKS;
  resetAuthForTests();
  fakeCore = await createFakeCore({
    issuer: FAKE_CORE_URL,
    coreApiUrl: FAKE_CORE_URL,
    products: [
      {
        key: "avenmail",
        ...CLIENT,
        scopes: [CORE_PERMISSIONS_REGISTER_SCOPE, CORE_AUDIT_WRITE_SCOPE, ...CORE_MACHINE_SCOPES.split(" ")],
      },
    ],
  });
  vi.spyOn(globalThis, "fetch").mockImplementation(fakeCore.fetch as typeof fetch);
  // Prawdziwy manifest: operator dostaje tylko uprawnienia z `support: true`
  await registerWithCore({
    coreAuthUrl: FAKE_CORE_URL,
    coreApiUrl: FAKE_CORE_URL,
    ...CLIENT,
    fetch: fakeCore.fetch,
  });
  organizationSpy = vi.spyOn(fakeCore, "organization");

  acme = fakeCore.organization({ name: "Acme", domain: "acme.test" });
  acme.grantEntitlement("avenmail");
  addPerson(acme, "Anna", "Nowak", true);
  jan = addPerson(acme, "Jan", "Kowalski");
  janMailbox = await addMailbox(jan, "jan@acme.test");
  // Konta spoza katalogu Core, np. osoby, która straciła dostęp do AvenMail
  await addMailbox({ organizationId: acme.id, userId: uuidv7() }, "biuro@acme.test");

  beta = fakeCore.organization({ name: "Beta", domain: "beta.test" });
  beta.grantEntitlement("avenmail");
  await addMailbox(addPerson(beta, "Ola", "Obca", true), "ola@beta.test");
});

beforeEach(() => {
  // Jedna awaria dziennika ma dojść do AvenMail, a nie zniknąć w ponowieniu
  setCoreRetryForTests(false);
  invalidatePermissionCache();
  resetMachineCoreTokenCache();
});

afterAll(async () => {
  for (const { id } of [acme, beta]) await deleteCompanyData(getDb(), { organizationId: id, requestId: uuidv7() });
  const organizationIds = organizationSpy.mock.results.map(({ value }) => (value as FakeOrganizationBuilder).id);
  await getDb().session.deleteMany({ where: { organizationId: { in: organizationIds } } });
  setCoreRetryForTests();
  resetAuthForTests();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await getDb().$disconnect();
});

describe("tryb wsparcia w AvenMail", () => {
  it("spełnia kontrakt: sam odczyt, dziennik przed danymi i odmowa tokenu w nagłówku", async () => {
    const changes = ROUTE_LIST.filter(({ method }) => method !== "GET");
    const result = await checkSupportMode({
      productKey: "avenmail",
      audience: API,
      baseUrl: API,
      fakeCore,
      handler,
      // Pozostałe odczyty odpowiadają 403 bez wpisu w dzienniku; sprawdza je osobny test niżej
      routes: [...SUPPORT_ROUTES, ...changes].map(({ method, path }) => ({ method, path: urlOf(path) })),
      support: { skip: [ROUTES.getMe.path] },
    });
    expect(result).toEqual({ passed: true, violations: [] });
  });

  it("`/me` pokazuje firmę, termin i ani jednej możliwości z poczty", async () => {
    const { entry, send } = await enterAsOperator();
    const { status, data } = await send("GET", ROUTES.getMe.path);
    expect(status).toBe(200);
    // Zgoda trwa 48 godzin, ale jedno wejście kończy się po 12 godzinach. Token zna termin co do sekundy
    const accessUntil = Date.parse(entry.enteredAt) + 12 * 60 * 60_000;
    expect(data).toMatchObject({
      account: { email: null },
      employee: { fullName: "Zespół Monorise" },
      organization: { id: acme.id, name: "Acme" },
      apps: { products: [], portal: false },
      capabilities: {
        hasProductAccess: true,
        readMail: false,
        sendMail: false,
        manageMailboxes: false,
        manageTemplates: false,
      },
      support: { expiresAt: new Date(Math.floor(accessUntil / 1000) * 1000).toISOString() },
    });
  });

  it("pokazuje skrzynki tylko tej firmy, bez haseł, a Owner widzi to w dzienniku", async () => {
    const { grant, send } = await enterAsOperator();
    const { status, data } = await send("GET", ROUTES.listSupportMailboxes.path);
    expect(status).toBe(200);
    expect(data.map(({ email, ownerName }: Record<string, unknown>) => ({ email, ownerName }))).toEqual([
      { email: "biuro@acme.test", ownerName: null },
      { email: "jan@acme.test", ownerName: "Jan Kowalski" },
    ]);
    expect(Object.keys(data[1]).sort()).toEqual(
      ["id", "email", "displayName", "username", "ownerName", "imap", "smtp", "createdAt", "updatedAt"].sort(),
    );
    expect(data[1].smtp).toEqual({ host: "smtp.acme.test", port: 25, security: "starttls" });
    expect(JSON.stringify(data)).not.toContain(CIPHERTEXT);
    expect(JSON.stringify(data)).not.toContain(SIGNATURE);

    expect(entriesOf(grant.id)).toMatchObject([
      {
        action: "avenmail.support.viewed",
        actorType: "OPERATOR",
        resourceId: ROUTES.listSupportMailboxes.path,
        metadata: { view: "Podłączone skrzynki firmy, bez haseł i wiadomości" },
      },
    ]);
  });

  it("zamyka pocztę, zwykłe skrzynki i każdą zmianę, bez połączenia z serwerem poczty", async () => {
    const { grant, send } = await enterAsOperator();
    expect(CLOSED_ROUTES).toHaveLength(ROUTE_LIST.length - 3);
    for (const { method, path } of CLOSED_ROUTES) {
      const { status, data, error } = await send(method, urlOf(path), method === "GET" ? undefined : {});
      expect({ method, path, status, data, message: error?.message }).toEqual({
        method,
        path,
        status: 403,
        data: null,
        message:
          method === "GET"
            ? "Ten widok nie jest dostępny w trybie wsparcia"
            : "Tryb wsparcia pozwala tylko oglądać dane",
      });
    }
    expect(entriesOf(grant.id)).toEqual([]);
    for (const call of Object.values(mailEngine)) expect(call).not.toHaveBeenCalled();
  });

  it("osoba z firmy nie dostanie skrzynek innych osób, nawet Owner", async () => {
    const anna = acme.addEmployee({ firstName: "Anna", lastName: "Druga", isOwner: true, products: ["avenmail"] });
    const token = await acme.signUserToken(anna.accountId, { audience: API });
    const answer = await senderFor({ authorization: `Bearer ${token}` })("GET", ROUTES.listSupportMailboxes.path);
    expect(answer).toMatchObject({ status: 403, data: null, error: { message: SUPPORT_ONLY_MESSAGE } });
  });

  it("po odwołaniu zgody nie zaczyna nowej sesji", async () => {
    const { grant, entry } = await enterAsOperator();
    fakeCore.revokeSupportAccess(grant.id);
    expect(await signInAsOperator(entry.id)).toBe("");
  });
});

describe("baza w trybie wsparcia", () => {
  it("odrzuca zapis operatora, nawet gdyby trasa go przepuściła", async () => {
    await expect(
      withUser(getDb(), { ...jan, readOnly: true }, (tx) =>
        tx.mailAccount.updateMany({ data: { displayName: "zmiana operatora" } }),
      ),
    ).rejects.toThrow(/read-only transaction/);
    await expect(
      withCompanyRead(getDb(), acme.id, (tx) => tx.mailAccount.updateMany({ data: { displayName: "zmiana" } })),
    ).rejects.toThrow(/read-only transaction/);
  });

  it("odczyt całej firmy nie wychodzi poza nią", async () => {
    const rows = await withCompanyRead(getDb(), beta.id, (tx) => tx.mailAccount.findMany({ select: { email: true } }));
    expect(rows).toEqual([{ email: "ola@beta.test" }]);
  });
});
