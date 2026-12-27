/**
 * Testy zgodności AvenMail z kontraktem produktu Monorise (ADR-0046, ADR-0075) za pomocą
 * `defineProductContractTests` z `@monorise-team/testing` oraz kontrola spójności opisu OpenAPI 3.1.
 *
 * Testy działają bez bazy PostgreSQL, bez GreenMail i bez gniazd TCP (atrapa `createFakeCore` podpięta pod
 * `globalThis.fetch`; wszystkie odmowy uwierzytelnienia, dostępu do produktu i uprawnień
 * kończą się przed warstwą bazy danych i serwera poczty).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createFakeCore, defineProductContractTests, type FakeCore } from "@monorise-team/testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAuthForTests } from "@/server/auth";
import { resetMachineCoreTokenCache } from "@/server/core";
import {
  CORE_DIRECTORY_READ_SCOPE,
  CORE_EVENTS_READ_SCOPE,
  CORE_NOTIFICATIONS_SEND_SCOPE,
  CORE_PERMISSIONS_READ_SCOPE,
  CORE_PERMISSIONS_REGISTER_SCOPE,
} from "@/server/core-machine";
import { buildOpenApiDocument, serializeOpenApiDocument } from "@/server/openapi";
import { invalidatePermissionCache } from "@/server/permissions";
import { ROUTE_LIST } from "@/server/routes";
import { dispatchNextRoute, ROUTE_HANDLERS } from "./helpers/api-routes";

const API = "http://aven.localhost:3000";
const FAKE_CORE_URL = "http://core.contract.test";
const CLIENT_ID = "avenmail-web";
const CLIENT_SECRET = "sekret-klienta-tylko-do-testow";
const API_ROUTES_DIR = resolve(import.meta.dirname, "../src/app/api/v1");
const COMMITTED_OPENAPI_PATH = resolve(import.meta.dirname, "../../../openapi/avenmail-api.json");

const DUMMY_UUID_1 = "019a0000-0000-7000-8000-000000000001";

function listRoutePathsOnDisk(dir: string, prefix = "/api/v1"): string[] {
  const paths: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      const openApiSegment = entry.name.replace(/^\[(.+)\]$/, "{$1}");
      paths.push(...listRoutePathsOnDisk(full, `${prefix}/${openApiSegment}`));
    } else if (entry.isFile() && entry.name === "route.ts") {
      paths.push(prefix);
    }
  }
  return paths.sort();
}

function collectSchemaRefs(value: unknown, refs: Set<string>): void {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) collectSchemaRefs(item, refs);
    return;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (key === "$ref" && typeof entry === "string") {
      refs.add(entry);
    } else {
      collectSchemaRefs(entry, refs);
    }
  }
}

let fakeCore: FakeCore;

beforeAll(async () => {
  fakeCore = await createFakeCore({
    issuer: FAKE_CORE_URL,
    coreApiUrl: FAKE_CORE_URL,
    products: [
      {
        key: "avenmail",
        clientId: CLIENT_ID,
        clientSecret: CLIENT_SECRET,
        scopes: [
          CORE_PERMISSIONS_REGISTER_SCOPE,
          CORE_PERMISSIONS_READ_SCOPE,
          CORE_DIRECTORY_READ_SCOPE,
          CORE_EVENTS_READ_SCOPE,
          CORE_NOTIFICATIONS_SEND_SCOPE,
        ],
      },
    ],
  });
  process.env.CORE_AUTH_URL = FAKE_CORE_URL;
  process.env.CORE_API_URL = FAKE_CORE_URL;
  delete process.env.AVEN_CORE_JWKS;
  resetAuthForTests();
  vi.spyOn(globalThis, "fetch").mockImplementation(fakeCore.fetch as typeof fetch);
});

beforeEach(() => {
  process.env.CORE_AUTH_URL = FAKE_CORE_URL;
  process.env.CORE_API_URL = FAKE_CORE_URL;
  invalidatePermissionCache();
  resetMachineCoreTokenCache();
});

afterAll(() => {
  vi.restoreAllMocks();
});

const SAMPLE_ACCOUNT_INPUT = {
  email: "anna@acme.test",
  password: "haslo",
  imap: { host: "imap.acme.test", port: 993, security: "ssl" },
  smtp: { host: "smtp.acme.test", port: 465, security: "ssl" },
};

await defineProductContractTests({
  productKey: "avenmail",
  baseUrl: API,
  audience: API,
  fakeCore: () => fakeCore,
  handler: dispatchNextRoute,
  routes: [
    // Trasa BFF `/me` zwraca profil i capabilities nawet przed włączeniem AvenMail i nie wymaga osobnego uprawnienia
    { method: "GET", path: "/api/v1/me", skipPermissionCheck: true, skipProductAccessCheck: true },
    // Tylko dla operatora w trybie wsparcia: osoba z firmy dostaje 403 z każdą rolą (support-mode-db.test.ts)
    { method: "GET", path: "/api/v1/support/mailboxes", skipProductAccessCheck: true },
    { method: "GET", path: "/api/v1/accounts" },
    { method: "POST", path: "/api/v1/accounts", body: SAMPLE_ACCOUNT_INPUT },
    { method: "POST", path: "/api/v1/accounts/test", body: SAMPLE_ACCOUNT_INPUT },
    { method: "PATCH", path: `/api/v1/accounts/${DUMMY_UUID_1}`, body: { signature: "<p>Anna</p>" } },
    { method: "DELETE", path: `/api/v1/accounts/${DUMMY_UUID_1}` },
    { method: "GET", path: "/api/v1/templates" },
    { method: "POST", path: "/api/v1/templates", body: { scope: "personal", name: "Oferta", content: "<p>Hej</p>" } },
    { method: "PATCH", path: `/api/v1/templates/${DUMMY_UUID_1}`, body: { name: "Oferta" } },
    { method: "DELETE", path: `/api/v1/templates/${DUMMY_UUID_1}` },
    { method: "GET", path: "/api/v1/company-signature" },
    { method: "PUT", path: "/api/v1/company-signature", body: { content: "<p>Acme</p>" } },
    { method: "GET", path: "/api/v1/trusted-senders" },
    { method: "POST", path: "/api/v1/trusted-senders", body: { address: "biuro@bilans.test" } },
    { method: "DELETE", path: "/api/v1/trusted-senders" },
    { method: "DELETE", path: `/api/v1/trusted-senders/${DUMMY_UUID_1}` },
    { method: "GET", path: `/api/v1/accounts/${DUMMY_UUID_1}/messages/1/attachments/2?folder=INBOX` },
    { method: "GET", path: `/api/v1/accounts/${DUMMY_UUID_1}/contacts` },
    { method: "GET", path: `/api/v1/accounts/${DUMMY_UUID_1}/messages/1/details?folder=INBOX` },
    { method: "GET", path: `/api/v1/accounts/${DUMMY_UUID_1}/messages/1/source?folder=INBOX` },
    { method: "POST", path: `/api/v1/accounts/${DUMMY_UUID_1}/messages/1/unsubscribe?folder=INBOX` },
    {
      method: "POST",
      path: `/api/v1/accounts/${DUMMY_UUID_1}/messages/1/invitation?folder=INBOX`,
      body: { answer: "accepted" },
    },
    { method: "GET", path: `/api/v1/accounts/${DUMMY_UUID_1}/messages/1/thread?folder=INBOX` },
    { method: "GET", path: `/api/v1/accounts/${DUMMY_UUID_1}/folders` },
    { method: "POST", path: `/api/v1/accounts/${DUMMY_UUID_1}/folders`, body: { name: "Klienci", parent: null } },
    { method: "PATCH", path: `/api/v1/accounts/${DUMMY_UUID_1}/folders`, body: { path: "Klienci", name: "Acme" } },
    { method: "DELETE", path: `/api/v1/accounts/${DUMMY_UUID_1}/folders?folder=Klienci` },
    {
      method: "POST",
      path: `/api/v1/accounts/${DUMMY_UUID_1}/folders/messages`,
      body: { folder: "INBOX", action: "read" },
    },
    { method: "GET", path: `/api/v1/accounts/${DUMMY_UUID_1}/attachments?since=2026-01-01` },
    { method: "GET", path: `/api/v1/accounts/${DUMMY_UUID_1}/newsletters` },
    { method: "GET", path: `/api/v1/accounts/${DUMMY_UUID_1}/messages?folder=INBOX` },
    {
      method: "POST",
      path: `/api/v1/accounts/${DUMMY_UUID_1}/messages/search`,
      body: { folder: "INBOX", query: "faktura" },
    },
    {
      method: "POST",
      path: `/api/v1/accounts/${DUMMY_UUID_1}/messages/batch`,
      body: { folder: "INBOX", uids: [1, 2], action: { type: "archive" } },
    },
    { method: "GET", path: `/api/v1/accounts/${DUMMY_UUID_1}/messages/1?folder=INBOX` },
    { method: "PATCH", path: `/api/v1/accounts/${DUMMY_UUID_1}/messages/1?folder=INBOX`, body: { seen: true } },
    { method: "DELETE", path: `/api/v1/accounts/${DUMMY_UUID_1}/messages/1?folder=INBOX` },
    { method: "POST", path: `/api/v1/accounts/${DUMMY_UUID_1}/messages/1/move?folder=INBOX`, body: { to: "Archive" } },
    { method: "POST", path: `/api/v1/accounts/${DUMMY_UUID_1}/drafts`, body: {} },
    { method: "DELETE", path: `/api/v1/accounts/${DUMMY_UUID_1}/drafts/1?folder=Drafts` },
    {
      method: "POST",
      path: `/api/v1/accounts/${DUMMY_UUID_1}/send`,
      body: { to: [{ name: null, address: "anna@acme.test" }], subject: "Test", text: "Cześć" },
    },
  ],
  openApi: () => buildOpenApiDocument(),
  openApiOptions: {
    rawResponseOperations: ["getAttachment", "getMessageSource"],
    nonPaginatedOperations: [
      "getMessageThread",
      "listAccounts",
      "listContacts",
      "listFolders",
      "listSupportMailboxes",
      "listTemplates",
      "listTrustedSenders",
    ],
  },
});

describe("OpenAPI AvenMail API", () => {
  it("pokrywa dokładnie wszystkie pliki route.ts pod /api/v1 i wszystkie trasy w katalogu", () => {
    const document = buildOpenApiDocument();
    const diskPaths = listRoutePathsOnDisk(API_ROUTES_DIR);
    const openApiPaths = Object.keys(document.paths).sort();
    expect(openApiPaths).toEqual(diskPaths);

    const catalogOps = ROUTE_LIST.map((route) => `${route.method} ${route.path}`).sort();
    const dispatchedOps = Object.keys(ROUTE_HANDLERS).sort();
    expect(catalogOps).toEqual(dispatchedOps);
  });

  it("deklaruje schematy bezpieczeństwa bearerAuth i sessionCookie", () => {
    const document = buildOpenApiDocument();
    expect(Object.keys(document.components.securitySchemes).sort()).toEqual(["bearerAuth", "sessionCookie"]);
    expect(document.paths["/api/v1/health"]?.get?.security).toBeUndefined();
    expect(document.paths["/api/v1/me"]?.get?.security).toEqual([{ sessionCookie: [] }]);
    expect(document.paths["/api/v1/accounts"]?.get?.security).toEqual([{ bearerAuth: [] }, { sessionCookie: [] }]);
    expect(document.paths["/api/v1/accounts/{id}/send"]?.post?.security).toEqual([
      { bearerAuth: [] },
      { sessionCookie: [] },
    ]);
  });

  it("nie ma zerwanych ani nieużywanych schematów w components.schemas i zgadza się z openapi/avenmail-api.json", () => {
    const document = buildOpenApiDocument();
    const schemaNames = new Set(Object.keys(document.components.schemas));
    const usedRefs = new Set<string>();
    collectSchemaRefs(document.paths, usedRefs);
    collectSchemaRefs(document.components.schemas, usedRefs);

    for (const ref of usedRefs) {
      expect(ref.startsWith("#/components/schemas/")).toBe(true);
      expect(schemaNames.has(ref.slice("#/components/schemas/".length)), `Brakujący schemat ${ref}`).toBe(true);
    }
    for (const name of schemaNames) {
      expect(usedRefs.has(`#/components/schemas/${name}`), `Nieużywany schemat ${name}`).toBe(true);
    }

    const committed = readFileSync(COMMITTED_OPENAPI_PATH, "utf8");
    expect(JSON.parse(committed)).toEqual(document);
    expect(committed).toBe(serializeOpenApiDocument(document));
    expect(serializeOpenApiDocument(buildOpenApiDocument())).toBe(committed);
  });
});
