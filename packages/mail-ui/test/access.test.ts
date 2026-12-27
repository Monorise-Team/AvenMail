import { MONORISE_APP_URLS } from "@monorise-team/config/apps";
import { describe, expect, it } from "vitest";
import { normalizeMailPathname, readAccountParam, sanitizeReturnTo, switchAccountHref } from "../src/lib/access.js";
import { appSwitchHref } from "../src/lib/app-links.js";
import {
  APPEARANCE_SECTION,
  MAILBOXES_SECTION,
  parseSettingsSection,
  parseView,
  SHORTCUTS_SECTION,
} from "../src/lib/views.js";

describe("bezpieczny powrót po logowaniu", () => {
  it("normalizuje prefiks /mail, czyści auth_error i chroni returnTo przed otwartym przekierowaniem", () => {
    expect(normalizeMailPathname("/mail")).toBe("/");
    expect(normalizeMailPathname("/mail/")).toBe("/");
    expect(normalizeMailPathname("/mail/inbox")).toBe("/inbox");
    expect(sanitizeReturnTo("/mail", "?account=acc-1&auth_error=expired")).toBe("/?account=acc-1");
    expect(sanitizeReturnTo("//evil.test/login")).toBe("/");
    expect(readAccountParam("?account=019a-1")).toBe("019a-1");
    expect(readAccountParam("?account=   ")).toBeNull();
  });
});

describe("przełączenie konta i aplikacji", () => {
  const returnTo = (href: string) => new URL(href, "https://aven-mail.test").searchParams.get("returnTo");

  it("otwiera wybór konta i wraca na ten sam widok, bez skrzynki poprzedniej osoby", () => {
    const href = switchAccountHref("/mail", "?account=acc-1&auth_error=expired&x=1", "#ustawienia/wyglad");
    expect(href.startsWith("/api/auth/sign-in?prompt=select_account&")).toBe(true);
    expect(returnTo(href)).toBe("/?x=1#ustawienia/wyglad");
    expect(returnTo(switchAccountHref("//evil.test/login", "", "javascript:alert(1)"))).toBe("/");
  });

  it("prowadzi do aplikacji z tego samego środowiska, z podpowiedzią konta", () => {
    const url = new URL(appSwitchHref("timotime", "anna@acme.test", MONORISE_APP_URLS.staging.avenmail)!);
    expect(url.origin).toBe(MONORISE_APP_URLS.staging.timotime);
    expect(url.pathname).toBe("/api/auth/sign-in");
    expect(url.searchParams.get("login_hint")).toBe("anna@acme.test");
    expect(appSwitchHref("timotime", "anna@acme.test", "https://avenmail-podglad.vercel.app")).toBeUndefined();
  });
});

describe("adresy widoków", () => {
  it("nieznany fragment otwiera pocztę, a nieznana albo ukryta sekcja „Wygląd”", () => {
    expect(["", "#poczta", "#ustawieniax", "#cokolwiek"].map(parseView)).toEqual(["mail", "mail", "mail", "mail"]);
    expect(["#ustawienia", "#Ustawienia/skrzynki"].map(parseView)).toEqual(["settings", "settings"]);
    expect(["#zalaczniki", "#newslettery"].map(parseView)).toEqual(["files", "newsletters"]);
    const all = [APPEARANCE_SECTION, SHORTCUTS_SECTION, MAILBOXES_SECTION];
    expect(parseSettingsSection("#ustawienia/skroty", all)).toBe(SHORTCUTS_SECTION);
    expect(parseSettingsSection("#ustawienia/skrzynki", all)).toBe(MAILBOXES_SECTION);
    expect(parseSettingsSection("#ustawienia/skrzynki", [APPEARANCE_SECTION])).toBe(APPEARANCE_SECTION);
    expect(parseSettingsSection("#ustawienia/nic", all)).toBe(APPEARANCE_SECTION);
  });
});
