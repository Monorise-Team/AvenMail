/**
 * Testy integracyjne API poczty z prawdziwą bazą PostgreSQL (RLS) i serwerem poczty GreenMail.
 * Tokeny i migawki uprawnień dostarcza atrapa `createFakeCore` z `@monorise-team/testing`.
 * Część z GreenMail pomija się bez zmiennej `AVEN_TEST_IMAP_HOST`.
 */
import { randomUUID } from "node:crypto";
import { AVENMAIL_PERMISSIONS, MAX_SIGNATURE_LENGTH } from "@aven/contracts";
import { uuidv7, withUser } from "@aven/db";
import { createFakeCore, type FakeCore, type FakeOrganizationBuilder } from "@monorise-team/testing";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as drafts from "@/app/api/v1/accounts/[id]/drafts/route";
import * as draftByUid from "@/app/api/v1/accounts/[id]/drafts/[uid]/route";
import * as folderMessages from "@/app/api/v1/accounts/[id]/folders/messages/route";
import * as folders from "@/app/api/v1/accounts/[id]/folders/route";
import * as messages from "@/app/api/v1/accounts/[id]/messages/route";
import * as batch from "@/app/api/v1/accounts/[id]/messages/batch/route";
import * as attachment from "@/app/api/v1/accounts/[id]/messages/[uid]/attachments/[attachmentId]/route";
import * as messageThread from "@/app/api/v1/accounts/[id]/messages/[uid]/thread/route";
import * as one from "@/app/api/v1/accounts/[id]/messages/[uid]/route";
import * as mailbox from "@/app/api/v1/accounts/[id]/route";
import * as send from "@/app/api/v1/accounts/[id]/send/route";
import * as accounts from "@/app/api/v1/accounts/route";
import { resetAuthForTests } from "@/server/auth";
import { resetMachineCoreTokenCache } from "@/server/core";
import {
  CORE_DIRECTORY_READ_SCOPE,
  CORE_EVENTS_READ_SCOPE,
  CORE_NOTIFICATIONS_SEND_SCOPE,
  CORE_PERMISSIONS_READ_SCOPE,
  CORE_PERMISSIONS_REGISTER_SCOPE,
} from "@/server/core-machine";
import { getDb } from "@/server/db";
import { invalidatePermissionCache } from "@/server/permissions";

const API = "http://aven.localhost:3000";
const BASE = `${API}/api/v1`;
const FAKE_CORE_URL = "http://core.mail-integration.test";
const CLIENT_ID = "avenmail-web";
const CLIENT_SECRET = "sekret-klienta-tylko-do-testow";

function call<P>(
  handler: (request: NextRequest, context: { params: Promise<P> }) => Promise<Response>,
  path: string,
  init: { method?: string; body?: unknown; token?: string; headers?: Record<string, string> } = {},
  params = {} as P,
) {
  const headers: Record<string, string> = { host: "aven.localhost:3000", ...init.headers };
  const form = init.body instanceof FormData ? init.body : null;
  if (init.body !== undefined && !form) headers["content-type"] = "application/json";
  if (init.token) headers.authorization = `Bearer ${init.token}`;
  const request = new NextRequest(`${BASE}${path}`, {
    method: init.method ?? "GET",
    headers,
    body: form ?? (init.body === undefined ? undefined : JSON.stringify(init.body)),
  });
  return handler(request, { params: Promise.resolve(params) }).then(async (response) => ({
    status: response.status,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- w testach czytamy odpowiedzi API swobodnie
    body: (await response.json()) as { data: any; meta: { requestId: string }; error: any },
    response,
  }));
}

let fakeCore: FakeCore;
let acme: FakeOrganizationBuilder;
let adminRoleId: string;

async function signInAsAdmin(org = acme) {
  const roleId =
    org === acme
      ? adminRoleId
      : org.addRole({
          name: "Administrator AvenMail",
          product: "avenmail",
          permissions: [
            AVENMAIL_PERMISSIONS.keys["mail.read"],
            AVENMAIL_PERMISSIONS.keys["mail.send"],
            AVENMAIL_PERMISSIONS.keys["mailboxes.manage"],
          ],
        }).id;
  const person = org.addEmployee({
    firstName: "Osoba",
    lastName: randomUUID().slice(0, 6),
    products: ["avenmail"],
  });
  org.assignRole({ accountId: person.accountId, roleId, scope: { type: "ORGANIZATION" } });
  const token = await org.signUserToken(person.accountId, { audience: API });
  return { ...person, token };
}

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
  fakeCore.reset();
  acme = fakeCore.organization({ name: "Acme", domain: "acme.test" });
  acme.grantEntitlement("avenmail");
  adminRoleId = acme.addRole({
    name: "Administrator AvenMail",
    product: "avenmail",
    permissions: [
      AVENMAIL_PERMISSIONS.keys["mail.read"],
      AVENMAIL_PERMISSIONS.keys["mail.send"],
      AVENMAIL_PERMISSIONS.keys["mailboxes.manage"],
    ],
  }).id;
  invalidatePermissionCache();
  resetMachineCoreTokenCache();
});

afterAll(async () => {
  vi.restoreAllMocks();
  await getDb().$disconnect();
});

describe("API z PostgreSQL (skrzynki i RLS)", () => {
  it("nowa osoba nie ma podłączonych skrzynek", async () => {
    const { token } = await signInAsAdmin();
    const list = await call(accounts.GET, "/accounts", { token });
    expect(list.status).toBe(200);
    expect(list.body.data).toEqual([]);
  });

  it("nazwę nadawcy i podpis zmienia tylko osoba, do której należy skrzynka, i tylko z prawem pisania", async () => {
    const anna = await signInAsAdmin();
    const jan = await signInAsAdmin();
    const id = uuidv7();
    await withUser(getDb(), { organizationId: acme.id, userId: anna.accountId }, (tx) =>
      tx.mailAccount.create({
        data: {
          id,
          organizationId: acme.id,
          userId: anna.accountId,
          email: `anna-${id}@acme.test`,
          displayName: "Ana Nowak",
          imapHost: "imap.acme.test",
          imapPort: 993,
          imapSecurity: "ssl",
          smtpHost: "smtp.acme.test",
          smtpPort: 465,
          smtpSecurity: "ssl",
          passwordCiphertext: "v1.zaszyfrowane",
        },
      }),
    );
    const change = (token: string, body: unknown, mailboxId = id) =>
      call(mailbox.PATCH, `/accounts/${mailboxId}`, { method: "PATCH", token, body }, { id: mailboxId });

    const signature = "<p>Anna Nowak</p><p><strong>Acme</strong></p>";
    const signed = await change(anna.token, { displayName: " Anna Nowak ", signature });
    expect(signed.status).toBe(200);
    expect(signed.body.data).toMatchObject({ id, displayName: "Anna Nowak", signature });
    expect(JSON.stringify(signed.body)).not.toMatch(/password|zaszyfrowane/i);

    // Pominięte pole zostaje, a puste usuwa wartość
    expect((await change(anna.token, { signature: " " })).body.data).toMatchObject({
      displayName: "Anna Nowak",
      signature: null,
    });
    expect((await change(anna.token, { signature: "a".repeat(MAX_SIGNATURE_LENGTH + 1) })).status).toBe(422);

    expect((await change(jan.token, { signature })).status).toBe(404);
    expect((await change(jan.token, { signature }, "nie-uuid")).status).toBe(404);

    const reader = acme.addEmployee({ firstName: "Ewa", lastName: "Maj", products: ["avenmail"] });
    const { id: roleId } = acme.addRole({
      name: "Tylko odczyt",
      product: "avenmail",
      permissions: [AVENMAIL_PERMISSIONS.keys["mail.read"]],
    });
    acme.assignRole({ accountId: reader.accountId, roleId, scope: { type: "ORGANIZATION" } });
    const readerToken = await acme.signUserToken(reader.accountId, { audience: API });
    expect((await change(readerToken, { signature })).body.error).toMatchObject({ code: "PERMISSION_DENIED" });

    await call(mailbox.DELETE, `/accounts/${id}`, { method: "DELETE", token: anna.token }, { id });
  });
});

const host = process.env.AVEN_TEST_IMAP_HOST;

describe.skipIf(!host)("API z prawdziwym serwerem poczty (GreenMail)", () => {
  it("dodaje skrzynkę, wysyła, listuje, czyta, oznacza i usuwa", { timeout: 60_000 }, async () => {
    const { token } = await signInAsAdmin();
    const email = `marek-${randomUUID().slice(0, 6)}@acme.test`;
    const created = await call(accounts.POST, "/accounts", {
      method: "POST",
      token,
      body: {
        email,
        displayName: "Marek Nowak",
        password: "dowolne",
        imap: { host, port: 3143, security: "none" },
        smtp: { host, port: 3025, security: "none" },
      },
    });
    expect(created.status).toBe(201);
    expect(created.body.data).not.toHaveProperty("password");
    const id = created.body.data.id as string;

    const subject = `Plan wdrożenia ${randomUUID().slice(0, 6)}`;
    const sent = await call(
      send.POST,
      `/accounts/${id}/send`,
      {
        method: "POST",
        token,
        body: { to: [{ name: null, address: email }], subject, text: "Szkolenie w poniedziałek, start w środę." },
      },
      { id },
    );
    expect(sent.status).toBe(200);

    let uid = 0;
    for (let i = 0; i < 20 && !uid; i++) {
      const page = await call(messages.GET, `/accounts/${id}/messages?folder=INBOX`, { token }, { id });
      uid = page.body.data.messages.find((m: { subject: string }) => m.subject === subject)?.uid ?? 0;
      if (!uid) await new Promise((resolve) => setTimeout(resolve, 250));
    }
    expect(uid).toBeGreaterThan(0);

    const list = await call(folders.GET, `/accounts/${id}/folders`, { token }, { id });
    expect(list.body.data[0].role).toBe("inbox");

    const opened = await call(
      one.GET,
      `/accounts/${id}/messages/${uid}?folder=INBOX`,
      { token },
      { id, uid: String(uid) },
    );
    expect(opened.body.data.text).toContain("start w środę");

    const replySent = await call(
      send.POST,
      `/accounts/${id}/send`,
      {
        method: "POST",
        token,
        body: {
          to: [{ name: null, address: email }],
          subject: `Re: ${subject}`,
          text: "Potwierdzam termin.",
          inReplyTo: opened.body.data.messageId,
          references: opened.body.data.messageId ? [opened.body.data.messageId] : [],
        },
      },
      { id },
    );
    expect(replySent.status).toBe(200);

    let replyUid = 0;
    for (let i = 0; i < 20 && !replyUid; i++) {
      const page = await call(messages.GET, `/accounts/${id}/messages?folder=INBOX`, { token }, { id });
      replyUid = page.body.data.messages.find((m: { subject: string }) => m.subject === `Re: ${subject}`)?.uid ?? 0;
      if (!replyUid) await new Promise((resolve) => setTimeout(resolve, 250));
    }
    expect(replyUid).toBeGreaterThan(0);

    const thread = await call(
      messageThread.GET,
      `/accounts/${id}/messages/${replyUid}/thread?folder=INBOX`,
      { token },
      { id, uid: String(replyUid) },
    );
    expect(thread.status).toBe(200);
    expect(thread.body.data.map((m: { uid: number; folder: string }) => ({ uid: m.uid, folder: m.folder }))).toEqual([
      { uid, folder: "INBOX" },
      { uid: replyUid, folder: "INBOX" },
    ]);

    const { token: threadStranger } = await signInAsAdmin();
    const foreignThread = await call(
      messageThread.GET,
      `/accounts/${id}/messages/${replyUid}/thread?folder=INBOX`,
      { token: threadStranger },
      { id, uid: String(replyUid) },
    );
    expect(foreignThread.status).toBe(404);

    const flagged = await call(
      one.PATCH,
      `/accounts/${id}/messages/${uid}?folder=INBOX`,
      {
        method: "PATCH",
        token,
        body: { seen: true, flagged: true },
      },
      { id, uid: String(uid) },
    );
    expect(flagged.status).toBe(200);

    const change = (body: unknown, as = token) =>
      call(batch.POST, `/accounts/${id}/messages/batch`, { method: "POST", token: as, body }, { id });
    const starred = await change({ folder: "INBOX", uids: [uid], action: { type: "flags", flagged: false } });
    expect(starred.body.data).toEqual({ moved: null, permanently: false });
    const empty = await change({ folder: "INBOX", uids: [], action: { type: "archive" } });
    expect(empty.status).toBe(422);
    const { token: stranger } = await signInAsAdmin();
    const foreign = await change({ folder: "INBOX", uids: [uid], action: { type: "delete" } }, stranger);
    expect(foreign.status).toBe(404);

    const removed = await call(
      one.DELETE,
      `/accounts/${id}/messages/${uid}?folder=INBOX`,
      {
        method: "DELETE",
        token,
      },
      { id, uid: String(uid) },
    );
    expect(removed.body.data.permanently).toBe(true);
  });

  it("wysyła plik, pobiera go i przekazuje dalej bez ponownego wysyłania", { timeout: 60_000 }, async () => {
    const { token } = await signInAsAdmin();
    const email = `ewa-${randomUUID().slice(0, 6)}@acme.test`;
    const created = await call(accounts.POST, "/accounts", {
      method: "POST",
      token,
      body: {
        email,
        password: "dowolne",
        imap: { host, port: 3143, security: "none" },
        smtp: { host, port: 3025, security: "none" },
      },
    });
    const id = created.body.data.id as string;
    const sendMail = (body: unknown) =>
      call(send.POST, `/accounts/${id}/send`, { method: "POST", token, body }, { id });
    const received = async (subject: string) => {
      for (let i = 0; i < 20; i++) {
        const page = await call(messages.GET, `/accounts/${id}/messages?folder=INBOX`, { token }, { id });
        const uid = page.body.data.messages.find((m: { subject: string }) => m.subject === subject)?.uid;
        if (uid) return uid as number;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      throw new Error(`Nie przyszło: ${subject}`);
    };
    const download = async (uid: number, attachmentId: string, headers: Record<string, string> = {}) =>
      attachment.GET(
        new NextRequest(`${BASE}/accounts/${id}/messages/${uid}/attachments/${attachmentId}?folder=INBOX`, {
          headers: { authorization: `Bearer ${token}`, ...headers },
        }),
        { params: Promise.resolve({ id, uid: String(uid), attachmentId }) },
      );

    const page = "<script>alert(1)</script>";
    const form = new FormData();
    form.append("message", JSON.stringify({ to: [{ name: null, address: email }], subject: "Pliki", text: "Dwa" }));
    form.append("files", new File([page], "../Żółty “plan”.html", { type: "text/html" }));
    form.append("files", new File(["b"], "b.txt", { type: "multipart/mixed; boundary=x" }));
    expect((await sendMail(form)).status).toBe(200);

    const uid = await received("Pliki");
    const opened = await call(
      one.GET,
      `/accounts/${id}/messages/${uid}?folder=INBOX`,
      { token },
      {
        id,
        uid: String(uid),
      },
    );
    expect(opened.body.data.attachments).toMatchObject([
      { id: "2", filename: "Żółty “plan”.html", contentType: "text/html", size: page.length },
      { id: "3", filename: "b.txt" },
    ]);

    // Cudzy HTML tylko do pobrania; aplikacja na komputer czyta go z innego adresu (CORS)
    const file = await download(uid, "2", { origin: "tauri://localhost" });
    expect(await file.text()).toBe(page);
    expect(Object.fromEntries(file.headers)).toMatchObject({
      "content-type": "text/html",
      "content-disposition": `attachment; filename="___ty _plan_.html"; filename*=UTF-8''${encodeURIComponent("Żółty “plan”.html")}`,
      "content-security-policy": "default-src 'none'; sandbox",
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
      "access-control-allow-origin": "tauri://localhost",
    });
    expect((await download(uid, "7")).status).toBe(404);
    expect((await download(uid, "..")).status).toBe(422);

    const to = [{ name: null, address: email }];
    const attachments = [{ folder: "INBOX", uid, id: "3" }];
    expect((await sendMail({ to, subject: "Dalej", text: "Plik", attachments })).status).toBe(200);
    expect(await (await download(await received("Dalej"), "2")).text()).toBe("b");
    expect((await sendMail({ to, subject: "x", text: "", attachments: [{ ...attachments[0], id: "9" }] })).status).toBe(
      404,
    );

    const heavy = new FormData();
    heavy.append("message", JSON.stringify({ to, subject: "Za duże", text: "" }));
    heavy.append("files", new File([new Uint8Array(26 * 1024 * 1024)], "film.mov"));
    expect(await sendMail(heavy)).toMatchObject({ status: 413, body: { error: { code: "PAYLOAD_TOO_LARGE" } } });
  });

  it("zakłada, zmienia, opróżnia i usuwa foldery", { timeout: 60_000 }, async () => {
    const { token } = await signInAsAdmin();
    const created = await call(accounts.POST, "/accounts", {
      method: "POST",
      token,
      body: {
        email: `foldery-${randomUUID().slice(0, 6)}@acme.test`,
        password: "dowolne",
        imap: { host, port: 3143, security: "none" },
        smtp: { host, port: 3025, security: "none" },
      },
    });
    const id = created.body.data.id as string;
    const path = `/accounts/${id}/folders`;
    const change = (method: "POST" | "PATCH", body: unknown) =>
      call(folders[method], path, { method, token, body }, { id });
    const names = async () =>
      ((await call(folders.GET, path, { token }, { id })).body.data as { path: string }[]).map((item) => item.path);

    expect(await change("POST", { name: "Klienci", parent: null })).toMatchObject({
      status: 201,
      body: { data: { path: "Klienci" } },
    });
    const nested = (await change("POST", { name: "Żółty Dom", parent: "Klienci" })).body.data.path as string;
    expect(await names()).toEqual(expect.arrayContaining(["Klienci", nested]));

    const taken = await change("POST", { name: "Klienci", parent: null });
    expect(taken).toMatchObject({ status: 409, body: { error: { code: "CONFLICT" } } });
    expect(JSON.stringify(taken.body)).not.toContain("Klienci");
    expect((await change("POST", { name: "a".repeat(101), parent: null })).status).toBe(422);

    const renamed = (await change("PATCH", { path: nested, name: "Dom" })).body.data.path as string;
    expect(await names()).toEqual(expect.arrayContaining(["Klienci", renamed]));
    expect(await change("PATCH", { path: "INBOX", name: "Skrzynka" })).toMatchObject({ status: 422 });

    const all = (body: unknown) =>
      call(folderMessages.POST, `${path}/messages`, { method: "POST", token, body }, { id });
    expect((await all({ folder: "INBOX", action: "read" })).status).toBe(200);
    expect((await all({ folder: "INBOX", action: "empty" })).status).toBe(422);

    const remove = (folder: string) =>
      call(folders.DELETE, `${path}?folder=${encodeURIComponent(folder)}`, { method: "DELETE", token }, { id });
    expect((await remove("INBOX")).status).toBe(422);
    expect((await remove("Klienci")).status).toBe(200);
    expect(await names()).not.toContain("Klienci");
    expect((await remove("Klienci")).status).toBe(404);
  });

  it("skrzynki Anny nie widzi ani nie usunie Bartek z jej firmy ani nikt z innej firmy", async () => {
    const anna = await signInAsAdmin();
    const created = await call(accounts.POST, "/accounts", {
      method: "POST",
      token: anna.token,
      body: {
        email: `anna-${randomUUID().slice(0, 6)}@acme.test`,
        password: "dowolne",
        imap: { host, port: 3143, security: "none" },
        smtp: { host, port: 3025, security: "none" },
      },
    });
    expect(created.status).toBe(201);
    const id = created.body.data.id as string;

    const globex = fakeCore.organization({ name: "Globex", domain: "globex.test" });
    globex.grantEntitlement("avenmail");

    for (const other of [await signInAsAdmin(acme), await signInAsAdmin(globex)]) {
      expect((await call(accounts.GET, "/accounts", { token: other.token })).body.data).toEqual([]);
      expect((await call(folders.GET, `/accounts/${id}/folders`, { token: other.token }, { id })).status).toBe(404);
      const removed = await call(mailbox.DELETE, `/accounts/${id}`, { method: "DELETE", token: other.token }, { id });
      expect(removed.status).toBe(404);
    }
    expect((await call(accounts.GET, "/accounts", { token: anna.token })).body.data).toHaveLength(1);
  });

  it("zły port daje MAIL_CONNECTION_FAILED i nie zapisuje skrzynki", async () => {
    const { token } = await signInAsAdmin();
    const result = await call(accounts.POST, "/accounts", {
      method: "POST",
      token,
      body: {
        email: "ola@acme.test",
        password: "x",
        imap: { host, port: 3999, security: "none" },
        smtp: { host, port: 3025, security: "none" },
      },
    });
    expect(result.status).toBe(502);
    expect(result.body.error.code).toBe("MAIL_CONNECTION_FAILED");
  });

  it("zapisuje, zastępuje, usuwa wersję roboczą i usuwa ją po wysyłce", { timeout: 60_000 }, async () => {
    const { token } = await signInAsAdmin();
    const email = `szkice-${randomUUID().slice(0, 6)}@acme.test`;
    const created = await call(accounts.POST, "/accounts", {
      method: "POST",
      token,
      body: {
        email,
        password: "dowolne",
        imap: { host, port: 3143, security: "none" },
        smtp: { host, port: 3025, security: "none" },
      },
    });
    const id = created.body.data.id as string;

    const firstForm = new FormData();
    firstForm.append(
      "message",
      JSON.stringify({
        bcc: [{ name: "Ewa", address: "ewa@acme.test" }],
        subject: "Oferta robocza",
        text: "Pierwsza wersja",
      }),
    );
    firstForm.append("files", new File(["zalacznik"], "oferta.txt", { type: "text/plain" }));
    const first = await call(drafts.POST, `/accounts/${id}/drafts`, { method: "POST", token, body: firstForm }, { id });
    expect(first.status).toBe(200);
    expect(first.body.data.attachments).toHaveLength(1);

    const second = await call(
      drafts.POST,
      `/accounts/${id}/drafts`,
      {
        method: "POST",
        token,
        body: {
          to: [{ name: null, address: email }],
          bcc: [{ name: "Ewa", address: "ewa@acme.test" }],
          subject: "Oferta robocza",
          text: "Druga wersja",
          attachments: [
            { folder: first.body.data.folder, uid: first.body.data.uid, id: first.body.data.attachments[0].id },
          ],
          replaces: { folder: first.body.data.folder, uid: first.body.data.uid },
        },
      },
      { id },
    );
    expect(second.status).toBe(200);
    expect(second.body.data.attachments).toHaveLength(1);

    const draftsPage = await call(
      messages.GET,
      `/accounts/${id}/messages?folder=${encodeURIComponent(second.body.data.folder)}`,
      { token },
      { id },
    );
    expect(draftsPage.body.data.messages.filter((m: { draft: boolean }) => m.draft)).toHaveLength(1);

    const sent = await call(
      send.POST,
      `/accounts/${id}/send`,
      {
        method: "POST",
        token,
        body: {
          to: [{ name: null, address: email }],
          subject: "Oferta finalna",
          text: "Wysłano",
          draft: { folder: second.body.data.folder, uid: second.body.data.uid },
        },
      },
      { id },
    );
    expect(sent.status).toBe(200);

    const afterSend = await call(
      messages.GET,
      `/accounts/${id}/messages?folder=${encodeURIComponent(second.body.data.folder)}`,
      { token },
      { id },
    );
    expect(afterSend.body.data.messages.filter((m: { draft: boolean }) => m.draft)).toHaveLength(0);

    // Próba usunięcia zwykłej wiadomości z INBOX przez DELETE /drafts zwraca 404
    let inboxUid = 0;
    for (let i = 0; i < 20 && !inboxUid; i++) {
      const inbox = await call(messages.GET, `/accounts/${id}/messages?folder=INBOX`, { token }, { id });
      inboxUid = inbox.body.data.messages.find((m: { subject: string }) => m.subject === "Oferta finalna")?.uid ?? 0;
      if (!inboxUid) await new Promise((resolve) => setTimeout(resolve, 250));
    }
    expect(inboxUid).toBeGreaterThan(0);
    const refused = await call(
      draftByUid.DELETE,
      `/accounts/${id}/drafts/${inboxUid}?folder=INBOX`,
      { method: "DELETE", token },
      { id, uid: String(inboxUid) },
    );
    expect(refused.status).toBe(404);

    // Zapis i jawne usunięcie wersji roboczej
    const third = await call(
      drafts.POST,
      `/accounts/${id}/drafts`,
      { method: "POST", token, body: { subject: "Do usunięcia", text: "Test" } },
      { id },
    );
    expect(third.status).toBe(200);
    const removed = await call(
      draftByUid.DELETE,
      `/accounts/${id}/drafts/${third.body.data.uid}?folder=${encodeURIComponent(third.body.data.folder)}`,
      { method: "DELETE", token },
      { id, uid: String(third.body.data.uid) },
    );
    expect(removed.status).toBe(200);
  });
});
