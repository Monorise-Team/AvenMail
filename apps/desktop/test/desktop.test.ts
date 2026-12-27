/** Logowanie i profil w aplikacji na komputer: powłoka Tauri i Core są sztuczne, reszta prawdziwa. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const CORE = "http://localhost:3100";
const CORE_API = "http://localhost:3200";
const API = "http://aven.localhost:3000";

/** Stan poza aplikacją, więc przetrwa jej ponowne uruchomienie. */
const world = {
  keychain: null as string | null,
  /** Jedyny ważny token odświeżania; Core wydaje nowy przy każdym użyciu. */
  refreshToken: null as string | null,
  issued: 0,
  revoked: [] as string[],
  offline: false,
  /** Co robi osoba w przeglądarce z adresem logowania; `null` to brak powrotu do aplikacji. */
  browser: (url: URL): string | null | Promise<string | null> => callback(url),
  /** Kończy czekanie powłoki na powrót z przeglądarki. */
  cancel: () => {},
  opened: null as URL | null,
  nonce: "",
};

const callback = (url: URL, overrides: Record<string, string> = {}): string =>
  `/oauth/callback?${new URLSearchParams({ code: "kod", state: url.searchParams.get("state") ?? "", iss: CORE, ...overrides })}`;

const json = (body: unknown, status = 200) => Response.json(body, { status });
const envelope = (data: unknown) => json({ data, meta: { requestId: "req-1" }, error: null });
const base64url = (value: unknown) => btoa(JSON.stringify(value)).replace(/=+$/, "");

/** Adres żądania i token, którego użyła aplikacja. */
async function core(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  if (world.offline) throw "error sending request";
  const request = new Request(input, init);
  if (request.url === `${CORE_API}/core/v1/me`) {
    if (!request.headers.get("Authorization")?.startsWith(`Bearer ${CORE_API}#`)) return json({}, 401);
    return envelope({
      account: { id: "acc-1", email: "anna@acme.test", status: "ACTIVE" },
      employee: { id: "emp-1", firstName: "Anna", lastName: "Nowak", jobTitle: null },
      organization: { id: "org-1", name: "Acme" },
      apps: { products: ["avenmail"], portal: true },
    });
  }
  const form = new URLSearchParams(await request.text());
  if (request.url.endsWith("/oauth2/revoke")) {
    world.revoked.push(form.get("token") ?? "");
    return json({});
  }
  if (form.get("grant_type") === "refresh_token" && form.get("refresh_token") !== world.refreshToken) {
    return json({ error: "invalid_grant" }, 400);
  }
  world.refreshToken = `odswiezanie-${++world.issued}`;
  return json({
    access_token: `${form.get("resource")}#${world.issued}`,
    refresh_token: world.refreshToken,
    id_token: `x.${base64url({ iss: CORE, aud: "avenmail-desktop", nonce: world.nonce })}.x`,
    token_type: "Bearer",
    expires_in: 300,
  });
}

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (command: string, args?: { value: string }) => {
    switch (command) {
      case "oauth_listen":
        return Promise.resolve(51234);
      case "oauth_wait":
        return Promise.resolve(world.browser(world.opened!));
      case "oauth_cancel":
        world.cancel();
        return Promise.resolve();
      case "tokens_get":
        return Promise.resolve(world.keychain);
      case "tokens_set":
        world.keychain = args!.value;
        return Promise.resolve();
      case "tokens_delete":
        world.keychain = null;
        return Promise.resolve();
      default:
        return Promise.reject(new Error(command));
    }
  },
}));
vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: (url: string) => {
    world.opened = new URL(url);
    world.nonce = world.opened.searchParams.get("nonce") ?? "";
    return Promise.resolve();
  },
}));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: core }));

/** Świeżo uruchomiona aplikacja: pamięć jest pusta, sejf i Core zostają. */
async function launch() {
  vi.resetModules();
  const [{ session, signIn }, { client }] = await Promise.all([import("../src/session"), import("../src/client")]);
  return {
    session,
    signIn: (cancelled = new AbortController().signal) => signIn(cancelled),
    me: () => client.session.me(),
  };
}

beforeEach(() => {
  Object.assign(world, { keychain: null, refreshToken: null, issued: 0, revoked: [], offline: false, opened: null });
  world.browser = (url) => callback(url);
  // Serwer AvenMail: profil jest tylko dla przeglądarki, możliwości także dla aplikacji
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    const token = new Headers(init.headers).get("Authorization");
    if (!token?.startsWith(`Bearer ${API}#`)) return Promise.resolve(json({ data: null, meta: {}, error: null }, 401));
    if (url !== `${API}/api/v1/me/capabilities`) return Promise.resolve(json({}, 403));
    return Promise.resolve(
      envelope({
        hasProductAccess: true,
        readMail: true,
        sendMail: true,
        manageMailboxes: false,
        manageTemplates: false,
      }),
    );
  });
});

describe("aplikacja na komputer", () => {
  it("po zalogowaniu czyta profil z Core, a możliwości z AvenMail", async () => {
    const app = await launch();
    await expect(app.me()).rejects.toMatchObject({ status: 401 });
    expect(await app.signIn()).toBeNull();
    expect(await app.me()).toEqual({
      account: { id: "acc-1", email: "anna@acme.test" },
      employee: { id: "emp-1", firstName: "Anna", lastName: "Nowak", fullName: "Anna Nowak", jobTitle: null },
      organization: { id: "org-1", name: "Acme" },
      apps: { products: ["avenmail"], portal: true },
      capabilities: {
        hasProductAccess: true,
        readMail: true,
        sendMail: true,
        manageMailboxes: false,
        manageTemplates: false,
      },
      support: null,
    });
    const query = world.opened!.searchParams;
    expect(query.get("redirect_uri")).toBe("http://127.0.0.1:51234/oauth/callback");
    expect(query.get("prompt")).toBe("select_account");
    expect(query.getAll("resource")).toEqual([API, CORE_API]);
  });

  it("pamięta osobę po ponownym uruchomieniu, a w sejfie trzyma tylko token odświeżania", async () => {
    await (await launch()).signIn();
    expect(world.keychain).toBe("odswiezanie-1");
    const app = await launch();
    expect(await app.me()).toMatchObject({ employee: { fullName: "Anna Nowak" } });
    expect(world.keychain).toBe(world.refreshToken);
  });

  it("po wylogowaniu czyści sejf i unieważnia token w Core", async () => {
    const app = await launch();
    await app.signIn();
    await app.session.signOut();
    await expect(app.me()).rejects.toMatchObject({ status: 401 });
    expect(world.keychain).toBeNull();
    expect(world.revoked).toEqual(["odswiezanie-1"]);
  });

  it("wraca do logowania, gdy Core zakończył sesję albo w sejfie jest stary zapis", async () => {
    world.keychain = JSON.stringify({ accessToken: "a", refreshToken: "b", expiresAt: 1 });
    const app = await launch();
    await expect(app.me()).rejects.toMatchObject({ status: 401 });
    expect(world.keychain).toBeNull();
  });

  it("bez internetu nie wylogowuje, tylko mówi o braku połączenia", async () => {
    await (await launch()).signIn();
    world.offline = true;
    const app = await launch();
    await expect(app.me()).rejects.toMatchObject({ name: "ApiError", status: 0 });
    expect(world.keychain).toBe("odswiezanie-1");
  });
});

describe("nieudane logowanie na komputerze", () => {
  it("przerwane przez osobę nie pokazuje błędu", async () => {
    const app = await launch();
    world.browser = () => null;
    expect(await app.signIn()).toBeNull();
    world.browser = (url) => callback(url, { error: "access_denied" });
    expect(await app.signIn()).toBeNull();
    expect(await app.session.isSignedIn()).toBe(false);
  });

  it("„Anuluj” kończy czekanie na przeglądarkę, a następne logowanie działa", async () => {
    const app = await launch();
    world.browser = () => new Promise((resolve) => (world.cancel = () => resolve(null)));
    const attempt = new AbortController();
    const result = app.signIn(attempt.signal);
    await vi.waitFor(() => expect(world.opened).not.toBeNull());
    attempt.abort();
    expect(await result).toBeNull();
    world.browser = (url) => callback(url);
    expect(await app.signIn()).toBeNull();
    expect(await app.session.isSignedIn()).toBe(true);
  });

  it("odrzuca odpowiedź z innego logowania i mówi o braku połączenia", async () => {
    const app = await launch();
    world.browser = (url) => callback(url, { state: "obcy" });
    expect(await app.signIn()).toBe("Odpowiedź nie pasuje do tego logowania. Spróbuj ponownie.");
    world.browser = (url) => callback(url);
    world.offline = true;
    expect(await app.signIn()).toBe("Brak połączenia z Monorise. Sprawdź internet i spróbuj ponownie.");
    expect(world.keychain).toBeNull();
  });
});
