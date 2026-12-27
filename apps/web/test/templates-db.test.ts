/**
 * Szablony, podpis firmowy i zaufani nadawcy (ADR-0129) na prawdziwych trasach i prawdziwym PostgreSQL z RLS. W Acme
 * pracują Jan (użytkownik), Piotr (administrator tylko w Krakowie) i Ewa (administratorka całej firmy), a w firmie Beta
 * Ola, jej Ownerka. Core udaje `createFakeCore`.
 */
import { AVENMAIL_PERMISSIONS, MAX_TEMPLATES, MAX_TRUSTED_SENDERS } from "@aven/contracts";
import { uuidv7, withUser, type Actor } from "@aven/db";
import { createFakeCore, type FakeCore, type FakeOrganizationBuilder } from "@monorise-team/testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAuthForTests } from "@/server/auth";
import { resetMachineCoreTokenCache } from "@/server/core";
import { CORE_MACHINE_SCOPES } from "@/server/core-machine";
import { deleteCompanyData } from "@/server/data-deletions";
import { getDb } from "@/server/db";
import { COMPANY_TEMPLATES_DENIED_MESSAGE, invalidatePermissionCache } from "@/server/permissions";
import { dispatchNextRoute } from "./helpers/api-routes";

const API = "http://aven.localhost:3000";
const FAKE_CORE_URL = "http://core.templates.test";
const CLIENT = { clientId: "avenmail-web", clientSecret: "sekret-klienta-tylko-do-testow" };
const { "mail.read": MAIL_READ, "mail.send": MAIL_SEND, "templates.manage": TEMPLATES } = AVENMAIL_PERMISSIONS.keys;

interface Person extends Actor {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- w testach czytamy odpowiedzi API swobodnie
  send: (method: string, path: string, body?: unknown) => Promise<{ status: number; data: any; error: any }>;
}

let fakeCore: FakeCore;
let acme: FakeOrganizationBuilder;
let beta: FakeOrganizationBuilder;
let jan: Person;
let piotr: Person;
let ewa: Person;
let ola: Person;

async function addPerson(
  organization: FakeOrganizationBuilder,
  firstName: string,
  access: { permissions: string[]; unitId?: string } | "owner",
): Promise<Person> {
  const { accountId } = organization.addEmployee({
    firstName,
    lastName: "Testowa",
    isOwner: access === "owner",
    products: ["avenmail"],
  });
  if (access !== "owner") {
    const { id: roleId } = organization.addRole({
      name: `Rola ${firstName}`,
      product: "avenmail",
      permissions: access.permissions,
    });
    const scope = access.unitId ? { type: "UNIT" as const, unitId: access.unitId } : { type: "ORGANIZATION" as const };
    organization.assignRole({ accountId, roleId, scope });
  }
  const token = await organization.signUserToken(accountId, { audience: API });
  return {
    organizationId: organization.id,
    userId: accountId,
    send: async (method, path, body) => {
      const response = await dispatchNextRoute(
        new Request(`${API}/api/v1${path}`, {
          method,
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
      );
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- w testach czytamy odpowiedzi API swobodnie
      const { data, error } = (await response.json()) as { data: any; error: any };
      return { status: response.status, data, error };
    },
  };
}

const personal = { scope: "personal", name: "Odpowiedź", subject: "Re: oferta", content: "<p>Dziękuję</p>" };
const company = { scope: "company", name: "Oferta", content: "<p>Dzień dobry</p>" };
const namesFor = async (person: Person) =>
  (await person.send("GET", "/templates")).data.map(({ name }: { name: string }) => name);

beforeAll(async () => {
  vi.stubEnv("CORE_AUTH_URL", FAKE_CORE_URL);
  vi.stubEnv("CORE_API_URL", FAKE_CORE_URL);
  delete process.env.AVEN_CORE_JWKS;
  resetAuthForTests();
  resetMachineCoreTokenCache();
  fakeCore = await createFakeCore({
    issuer: FAKE_CORE_URL,
    coreApiUrl: FAKE_CORE_URL,
    products: [{ key: "avenmail", ...CLIENT, scopes: CORE_MACHINE_SCOPES.split(" ") }],
  });
  vi.spyOn(globalThis, "fetch").mockImplementation(fakeCore.fetch as typeof fetch);
});

beforeEach(async () => {
  invalidatePermissionCache();
  acme = fakeCore.organization({ name: "Acme", domain: `acme-${uuidv7()}.test` });
  acme.grantEntitlement("avenmail");
  beta = fakeCore.organization({ name: "Beta", domain: `beta-${uuidv7()}.test` });
  beta.grantEntitlement("avenmail");
  const { id: unitId } = acme.addUnit({ name: "Oddział Kraków", type: "BRANCH" });
  jan = await addPerson(acme, "Jan", { permissions: [MAIL_READ, MAIL_SEND] });
  piotr = await addPerson(acme, "Piotr", { permissions: [MAIL_READ, MAIL_SEND, TEMPLATES], unitId });
  ewa = await addPerson(acme, "Ewa", { permissions: [TEMPLATES] });
  ola = await addPerson(beta, "Ola", "owner");
  return async () => {
    for (const { id } of [acme, beta]) await deleteCompanyData(getDb(), { organizationId: id, requestId: uuidv7() });
  };
});

afterAll(async () => {
  resetAuthForTests();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await getDb().$disconnect();
});

describe("szablony", () => {
  it("osobisty widzi i zmienia tylko autor, a firmowy widzi cała firma", async () => {
    const own = await jan.send("POST", "/templates", personal);
    expect(own).toMatchObject({ status: 201, data: { ...personal, id: expect.any(String) } });
    expect(own.data).not.toHaveProperty("userId");
    expect(await ewa.send("POST", "/templates", company)).toMatchObject({ status: 201, data: { subject: "" } });
    expect(await namesFor(jan)).toEqual(["Odpowiedź", "Oferta"].sort((a, b) => a.localeCompare(b, "pl")));
    expect(await namesFor(piotr)).toEqual(["Oferta"]);
    expect(await namesFor(ola)).toEqual([]);

    const path = `/templates/${own.data.id}`;
    // Cudzy osobisty szablon wygląda tak, jakby go nie było
    for (const stranger of [piotr, ewa, ola]) {
      expect(await stranger.send("PATCH", path, { name: "Mój" })).toMatchObject({ status: 404 });
      expect(await stranger.send("DELETE", path)).toMatchObject({ status: 404 });
    }
    expect(await jan.send("PATCH", path, { name: "Podziękowanie" })).toMatchObject({
      status: 200,
      data: { ...personal, name: "Podziękowanie" },
    });
    expect(await jan.send("DELETE", path)).toMatchObject({ status: 200, data: null });
    expect(await namesFor(jan)).toEqual(["Oferta"]);
  });

  it("firmowe zmienia tylko osoba z uprawnieniem w zakresie całej firmy", async () => {
    const { data } = await ewa.send("POST", "/templates", company);
    const path = `/templates/${data.id}`;
    const denied = { status: 403, error: { code: "PERMISSION_DENIED", message: COMPANY_TEMPLATES_DENIED_MESSAGE } };
    for (const person of [jan, piotr]) {
      expect(await person.send("POST", "/templates", company)).toMatchObject(denied);
      expect(await person.send("PATCH", path, { content: "<p>Podmiana</p>" })).toMatchObject(denied);
      expect(await person.send("DELETE", path)).toMatchObject(denied);
    }
    expect(await ola.send("PATCH", path, { content: "<p>Obca</p>" })).toMatchObject({ status: 404 });
    expect(await ewa.send("PATCH", path, { content: "<p>Nowa treść</p>" })).toMatchObject({
      status: 200,
      data: { name: "Oferta", content: "<p>Nowa treść</p>" },
    });
    expect(await ewa.send("DELETE", path)).toMatchObject({ status: 200 });
  });

  it("osoba bez prawa wysyłania dba o firmowe, ale nie ma osobistych", async () => {
    expect(await ewa.send("POST", "/templates", personal)).toMatchObject({ status: 403 });
    const reader = await addPerson(acme, "Marek", { permissions: [MAIL_READ] });
    expect(await reader.send("GET", "/templates")).toMatchObject({ status: 403 });
    expect(await reader.send("GET", "/company-signature")).toMatchObject({ status: 403 });
  });

  it("odrzuca pustą nazwę i zły identyfikator, a limit liczy osobno", async () => {
    expect(await jan.send("POST", "/templates", { ...personal, name: "  " })).toMatchObject({ status: 422 });
    expect(await jan.send("PATCH", "/templates/nie-uuid", { name: "X" })).toMatchObject({ status: 404 });
    await withUser(getDb(), jan, (tx) =>
      tx.mailTemplate.createMany({
        data: Array.from({ length: MAX_TEMPLATES }, (_, index) => ({
          id: uuidv7(),
          organizationId: jan.organizationId,
          userId: jan.userId,
          name: `Szablon ${index}`,
          subject: "",
          contentHtml: "<p>Tekst</p>",
        })),
      }),
    );
    expect(await jan.send("POST", "/templates", personal)).toMatchObject({
      status: 409,
      error: { code: "CONFLICT", message: "Można mieć najwyżej 100 szablonów osobistych" },
    });
    expect(await piotr.send("POST", "/templates", personal)).toMatchObject({ status: 201 });
    expect(await ewa.send("POST", "/templates", company)).toMatchObject({ status: 201 });
  });
});

describe("podpis firmowy", () => {
  it("czyta go każda osoba, która pisze wiadomości, a zmienia i usuwa tylko osoba z uprawnieniem", async () => {
    expect(await jan.send("GET", "/company-signature")).toMatchObject({ status: 200, data: { content: null } });
    const content = "<p>Pozdrawiamy, Acme</p>";
    for (const person of [jan, piotr]) {
      expect(await person.send("PUT", "/company-signature", { content })).toMatchObject({ status: 403 });
    }
    expect(await ewa.send("PUT", "/company-signature", { content: "<p>Pierwszy</p>" })).toMatchObject({ status: 200 });
    expect(await ewa.send("PUT", "/company-signature", { content })).toMatchObject({ status: 200, data: { content } });
    expect((await jan.send("GET", "/company-signature")).data).toEqual({ content });
    expect((await ola.send("GET", "/company-signature")).data).toEqual({ content: null });
    expect((await ewa.send("PUT", "/company-signature", { content: " " })).data).toEqual({ content: null });
    expect((await jan.send("GET", "/company-signature")).data).toEqual({ content: null });
  });
});

describe("zaufani nadawcy", () => {
  it("lista jest prywatna, bez powtórzeń i da się ją wyczyścić", async () => {
    const added = await jan.send("POST", "/trusted-senders", { address: "Biuro@Bilans.test" });
    expect(added).toMatchObject({ status: 200, data: { address: "biuro@bilans.test" } });
    expect(await jan.send("POST", "/trusted-senders", { address: "biuro@bilans.test" })).toEqual(added);
    await jan.send("POST", "/trusted-senders", { address: "anna@acme.test" });
    const addresses = async (person: Person) =>
      (await person.send("GET", "/trusted-senders")).data.map(({ address }: { address: string }) => address);
    expect(await addresses(jan)).toEqual(["anna@acme.test", "biuro@bilans.test"]);
    expect(await addresses(piotr)).toEqual([]);

    expect(await piotr.send("DELETE", `/trusted-senders/${added.data.id}`)).toMatchObject({ status: 404 });
    expect(await jan.send("DELETE", `/trusted-senders/${added.data.id}`)).toMatchObject({ status: 200 });
    expect(await addresses(jan)).toEqual(["anna@acme.test"]);
    await piotr.send("DELETE", "/trusted-senders");
    expect(await addresses(jan)).toEqual(["anna@acme.test"]);
    await jan.send("DELETE", "/trusted-senders");
    expect(await addresses(jan)).toEqual([]);
  });

  it("odrzuca niepoprawny adres i pilnuje limitu", async () => {
    expect(await jan.send("POST", "/trusted-senders", { address: "bilans" })).toMatchObject({ status: 422 });
    await withUser(getDb(), jan, (tx) =>
      tx.trustedSender.createMany({
        data: Array.from({ length: MAX_TRUSTED_SENDERS }, (_, index) => ({
          id: uuidv7(),
          organizationId: jan.organizationId,
          userId: jan.userId,
          address: `osoba${index}@bilans.test`,
        })),
      }),
    );
    expect(await jan.send("POST", "/trusted-senders", { address: "nowa@bilans.test" })).toMatchObject({ status: 409 });
    expect(await jan.send("POST", "/trusted-senders", { address: "osoba7@bilans.test" })).toMatchObject({
      status: 200,
    });
  });
});
