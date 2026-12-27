import { describe, expect, it, vi } from "vitest";
import { ApiError, createClient } from "../src/index.js";

function fakeFetch(status: number, body: unknown, seen: { url?: string; init?: RequestInit } = {}) {
  return (async (url: string, init?: RequestInit) => {
    seen.url = url;
    seen.init = init;
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  }) as unknown as typeof fetch;
}

describe("klient API", () => {
  it("dokleja /api/v1, token aplikacji i koduje folder", async () => {
    const seen: { url?: string; init?: RequestInit } = {};
    const client = createClient({
      baseUrl: "https://aven.monorise.studio",
      getToken: () => "tajny-token",
      fetch: fakeFetch(
        200,
        { data: { folder: "INBOX/Klienci", messages: [], total: 0, page: 1, pageSize: 50 }, meta: {}, error: null },
        seen,
      ),
    });
    const page = await client.mail.messages("acc_1", "INBOX/Klienci");
    expect(page.total).toBe(0);
    expect(seen.url).toBe(
      "https://aven.monorise.studio/api/v1/accounts/acc_1/messages?folder=INBOX%2FKlienci&page=1&pageSize=50",
    );
    expect((seen.init?.headers as Record<string, string>).Authorization).toBe("Bearer tajny-token");
    expect(seen.init?.credentials).toBe("omit");
  });

  it("wysyła wyszukiwanie jako POST bez frazy w adresie URL", async () => {
    const seen: { url?: string; init?: RequestInit } = {};
    const client = createClient({
      baseUrl: "https://aven.monorise.studio",
      fetch: fakeFetch(
        200,
        { data: { folder: "INBOX", messages: [], total: 0, page: 1, pageSize: 50 }, meta: {}, error: null },
        seen,
      ),
    });
    await client.mail.search("acc_1", "INBOX", "tajna faktura");
    expect(seen.init?.method).toBe("POST");
    expect(seen.url).toBe("https://aven.monorise.studio/api/v1/accounts/acc_1/messages/search");
    expect(seen.url).not.toContain("tajna");
    expect(JSON.parse(seen.init?.body as string)).toEqual({
      folder: "INBOX",
      query: "tajna faktura",
      page: 1,
      pageSize: 50,
    });
    await client.mail.search("acc_1", "Archive", "umowa", 2, 20);
    expect(JSON.parse(seen.init?.body as string)).toEqual({
      folder: "Archive",
      query: "umowa",
      page: 2,
      pageSize: 20,
    });
  });

  it("aplikacja na telefon podaje swoją wersję, a przeglądarka nie", async () => {
    const seen: { url?: string; init?: RequestInit } = {};
    const answer = fakeFetch(200, { data: { status: "ok", version: null }, meta: {}, error: null }, seen);
    await createClient({ mobileVersion: "1.2.0", fetch: answer }).health();
    expect(seen.url).toBe("/api/v1/health");
    expect((seen.init?.headers as Record<string, string>)["X-Monorise-Client"]).toBe("avenmail-mobile/1.2.0");
    await createClient({ fetch: answer }).session.capabilities();
    expect(seen.url).toBe("/api/v1/me/capabilities");
    expect((seen.init?.headers as Record<string, string>)["X-Monorise-Client"]).toBeUndefined();
  });

  it("w przeglądarce używa ciasteczka zamiast tokenu", async () => {
    const seen: { url?: string; init?: RequestInit } = {};
    const client = createClient({ fetch: fakeFetch(200, { data: [], meta: {}, error: null }, seen) });
    await client.accounts.list();
    expect(seen.init?.credentials).toBe("same-origin");
    expect((seen.init?.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it("zamienia błąd API na ApiError z kodem", async () => {
    const client = createClient({
      fetch: fakeFetch(422, {
        data: null,
        meta: {},
        error: { code: "MAIL_AUTH_FAILED", message: "IMAP: serwer odrzucił login albo hasło", details: [] },
      }),
    });
    const error = await client.accounts.list().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: "MAIL_AUTH_FAILED", status: 422 });
  });

  it("wysyła nowe pliki jako formularz, a bez nich zwykły JSON", async () => {
    const seen: { url?: string; init?: RequestInit } = {};
    const answer = { data: { messageId: null, sentCopy: true }, meta: {}, error: null };
    const client = createClient({ fetch: fakeFetch(200, answer, seen) });
    const input = { to: [{ name: null, address: "jan@acme.test" }], subject: "Umowa", text: "" };
    await client.mail.send("acc_1", input, [new File(["%PDF"], "umowa.pdf", { type: "application/pdf" })]);
    const form = seen.init?.body as FormData;
    expect(JSON.parse(form.get("message") as string)).toEqual(input);
    expect(form.getAll("files")).toMatchObject([{ name: "umowa.pdf", type: "application/pdf" }]);
    // Granicę części zna tylko `fetch`, więc klient nie podaje typu sam
    expect((seen.init?.headers as Record<string, string>)["Content-Type"]).toBeUndefined();

    await client.mail.send("acc_1", input);
    expect(JSON.parse(seen.init?.body as string)).toEqual(input);
  });

  it("zapisuje wersję roboczą jako JSON albo formularz i usuwa ją po folderze oraz UID", async () => {
    const seen: { url?: string; init?: RequestInit } = {};
    const draftAnswer = { data: { folder: "Drafts", uid: 4, attachments: [] }, meta: {}, error: null };
    const client = createClient({ fetch: fakeFetch(200, draftAnswer, seen) });
    const input = { subject: "Szkic", text: "Treść", replaces: { folder: "Drafts", uid: 3 } };
    const saved = await client.mail.saveDraft("acc_1", input);
    expect(saved).toEqual({ folder: "Drafts", uid: 4, attachments: [] });
    expect(seen.url).toBe("/api/v1/accounts/acc_1/drafts");
    expect(seen.init?.method).toBe("POST");
    expect(JSON.parse(seen.init?.body as string)).toEqual(input);

    await client.mail.saveDraft("acc_1", input, [new File(["abc"], "szkic.txt", { type: "text/plain" })]);
    const form = seen.init?.body as FormData;
    expect(JSON.parse(form.get("message") as string)).toEqual(input);
    expect(form.getAll("files")).toMatchObject([{ name: "szkic.txt", type: "text/plain" }]);
    expect((seen.init?.headers as Record<string, string>)["Content-Type"]).toBeUndefined();

    await client.mail.deleteDraft("acc_1", { folder: "INBOX/Drafts", uid: 4 });
    expect(seen.init?.method).toBe("DELETE");
    expect(seen.url).toBe("/api/v1/accounts/acc_1/drafts/4?folder=INBOX%2FDrafts");
  });

  it("pobiera podpowiedzi kontaktów dla wskazanej skrzynki", async () => {
    const seen: { url?: string; init?: RequestInit } = {};
    const contacts = [{ name: "Ewa Księgowa", address: "ewa@biuro.test" }];
    const client = createClient({ fetch: fakeFetch(200, { data: contacts, meta: {}, error: null }, seen) });
    expect(await client.mail.contacts("acc_1")).toEqual(contacts);
    expect(seen.url).toBe("/api/v1/accounts/acc_1/contacts");
    expect(seen.init?.method).toBe("GET");
  });

  it("pobiera plik z wiadomości, a błąd zamienia na ApiError", async () => {
    const urls: string[] = [];
    const file = new Uint8Array([0, 255, 13, 10]);
    const client = createClient({
      fetch: (async (url: string) => {
        urls.push(url);
        return urls.length === 1
          ? new Response(file)
          : Response.json(
              { data: null, meta: {}, error: { code: "NOT_FOUND", message: "Brak", details: [] } },
              { status: 404 },
            );
      }) as unknown as typeof fetch,
    });
    expect(new Uint8Array(await client.mail.attachment("acc_1", "INBOX/Umowy", 7, "2.1"))).toEqual(file);
    expect(urls[0]).toBe("/api/v1/accounts/acc_1/messages/7/attachments/2.1?folder=INBOX%2FUmowy");
    await expect(client.mail.attachment("acc_1", "INBOX", 7, "9")).rejects.toMatchObject({
      code: "NOT_FOUND",
      status: 404,
    });
  });

  it("pobiera szczegóły i surowe źródło wiadomości, a błąd zamienia na ApiError", async () => {
    const detailsPayload = {
      from: { name: "Bank", address: "noreply@bank.test" },
      sender: null,
      replyTo: [],
      returnPath: null,
      to: [{ name: null, address: "piotr@acme.test" }],
      cc: [],
      date: "2026-12-20T10:00:00.000Z",
      receivedAt: "2026-12-20T10:00:05.000Z",
      messageId: "<1@bank.test>",
      size: 512,
      authentication: null,
      mailer: null,
    };
    const seen: { url?: string; init?: RequestInit } = {};
    const detailsClient = createClient({
      fetch: fakeFetch(200, { data: detailsPayload, meta: {}, error: null }, seen),
    });
    expect(await detailsClient.mail.messageDetails("acc_1", "INBOX/Bank", 12)).toEqual(detailsPayload);
    expect(seen.url).toBe("/api/v1/accounts/acc_1/messages/12/details?folder=INBOX%2FBank");

    const threadSeen: { url?: string; init?: RequestInit } = {};
    const threadClient = createClient({
      fetch: fakeFetch(200, { data: [], meta: {}, error: null }, threadSeen),
    });
    expect(await threadClient.mail.thread("acc_1", "INBOX/Bank", 12)).toEqual([]);
    expect(threadSeen.url).toBe("/api/v1/accounts/acc_1/messages/12/thread?folder=INBOX%2FBank");
    expect(threadSeen.init?.method).toBe("GET");

    const raw = new TextEncoder().encode("From: noreply@bank.test\r\n\r\nCześć");
    const urls: string[] = [];
    const sourceClient = createClient({
      fetch: (async (url: string) => {
        urls.push(url);
        return urls.length === 1
          ? new Response(raw)
          : Response.json(
              { data: null, meta: {}, error: { code: "PAYLOAD_TOO_LARGE", message: "Za duża", details: [] } },
              { status: 413 },
            );
      }) as unknown as typeof fetch,
    });
    expect(new Uint8Array(await sourceClient.mail.messageSource("acc_1", "INBOX/Bank", 12))).toEqual(raw);
    expect(urls[0]).toBe("/api/v1/accounts/acc_1/messages/12/source?folder=INBOX%2FBank");
    await expect(sourceClient.mail.messageSource("acc_1", "INBOX", 13)).rejects.toMatchObject({
      code: "PAYLOAD_TOO_LARGE",
      status: 413,
    });
  });

  it("nieudane odświeżenie tokenu w aplikacji to brak połączenia, bez wysyłania żądania", async () => {
    const send = vi.fn<typeof fetch>();
    const client = createClient({ getToken: () => Promise.reject(new Error("offline")), fetch: send });
    await expect(client.accounts.list()).rejects.toMatchObject({ name: "ApiError", status: 0 });
    expect(send).not.toHaveBeenCalled();
  });

  it("wysyła odpowiedź na zaproszenie na spotkanie", async () => {
    const seen: { url?: string; init?: RequestInit } = {};
    const client = createClient({
      fetch: fakeFetch(200, { data: { answer: "accepted", savedToSent: true }, meta: {}, error: null }, seen),
    });
    expect(await client.mail.answerInvitation("acc_1", "INBOX/Spotkania", 42, "accepted")).toEqual({
      answer: "accepted",
      savedToSent: true,
    });
    expect(seen.url).toBe("/api/v1/accounts/acc_1/messages/42/invitation?folder=INBOX%2FSpotkania");
    expect(seen.init?.method).toBe("POST");
    expect(JSON.parse(seen.init?.body as string)).toEqual({ answer: "accepted" });
  });

  it("zwraca INTERNAL_ERROR przy błędzie sieci lub nie-JSON z serwera", async () => {
    const networkClient = createClient({
      fetch: (async () => {
        throw new TypeError("fetch failed");
      }) as unknown as typeof fetch,
    });
    const networkError = await networkClient.accounts.list().catch((e: unknown) => e);
    expect(networkError).toBeInstanceOf(ApiError);
    expect(networkError).toMatchObject({ code: "INTERNAL_ERROR", status: 0 });

    const htmlClient = createClient({
      fetch: (async () =>
        new Response("Bad Gateway", {
          status: 502,
          headers: { "Content-Type": "text/plain" },
        })) as unknown as typeof fetch,
    });
    const serverError = await htmlClient.accounts.list().catch((e: unknown) => e);
    expect(serverError).toBeInstanceOf(ApiError);
    expect(serverError).toMatchObject({ code: "INTERNAL_ERROR", status: 502 });
  });
});
