/** Adresy e-mail kliknięte na innych stronach: okno pisania, logowanie po drodze i przycisk w „Ustawieniach”. */
import { ApiError, type AvenClient } from "@aven/client";
import type { MailAccount, Me } from "@aven/contracts";
import { ThemeProvider } from "@monorise-team/ui";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MailApp } from "../src/index.js";
import { takeMailLink } from "../src/lib/mail-links.js";

const anna: Me = {
  account: { id: "acc-1", email: "anna@acme.test" },
  employee: { id: "emp-1", firstName: "Anna", lastName: "Nowak", fullName: "Anna Nowak", jobTitle: null },
  organization: { id: "org-1", name: "Acme" },
  capabilities: {
    hasProductAccess: true,
    readMail: true,
    sendMail: true,
    manageMailboxes: true,
    manageTemplates: true,
  },
  apps: { products: ["avenmail"], portal: false },
  support: null,
};

const link = (href: string) => `#napisz=${encodeURIComponent(href)}`;

function openApp(me: () => Promise<Me>, platform: "web" | "desktop" = "web") {
  const client = {
    session: { me },
    accounts: { list: async () => [{ id: "box-1", email: "anna@acme.test", displayName: null }] as MailAccount[] },
    mail: {
      folders: async () => [{ path: "INBOX", name: "INBOX", role: "inbox", total: 0, unread: 0, delimiter: "/" }],
      messages: async (_: string, folder: string) => ({ folder, messages: [], total: 0, page: 1, pageSize: 50 }),
    },
  } as unknown as AvenClient;
  return render(
    <ThemeProvider>
      <MailApp client={client} platform={platform} signIn={async () => null} />
    </ThemeProvider>,
  );
}

const registerProtocolHandler = vi.fn();

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  registerProtocolHandler.mockReset();
  Object.defineProperty(navigator, "registerProtocolHandler", { value: registerProtocolHandler, configurable: true });
});
afterEach(() => {
  Reflect.deleteProperty(navigator, "registerProtocolHandler");
  vi.unstubAllGlobals();
});

it("otwiera nową wiadomość z adresem i tematem z linku, a z paska adresu go usuwa", async () => {
  window.history.replaceState(null, "", link("mailto:jan@acme.test?subject=Oferta%20na%20luty&attach=/etc/passwd"));
  openApp(async () => anna);
  expect(await screen.findByLabelText("Temat")).toHaveValue("Oferta na luty");
  expect(screen.getByText("jan@acme.test")).toBeInTheDocument();
  expect(window.location.hash).toBe("#poczta");
  expect(takeMailLink()).toBeNull();
});

it("otwiera link kliknięty przy otwartej poczcie", async () => {
  openApp(async () => anna);
  await screen.findByRole("button", { name: "Napisz" });
  act(() => {
    window.location.hash = link("mailto:ewa@acme.test?subject=Faktura");
  });
  expect(await screen.findByLabelText("Temat")).toHaveValue("Faktura");
});

it("bez prawa do wysyłania pokazuje samą pocztę", async () => {
  window.history.replaceState(null, "", link("mailto:jan@acme.test"));
  openApp(async () => ({ ...anna, capabilities: { ...anna.capabilities, sendMail: false } }));
  await waitFor(() => expect(window.location.hash).toBe("#poczta"));
  expect(screen.queryByLabelText("Temat")).toBeNull();
});

it("pamięta link przez logowanie i otwiera go tylko raz", async () => {
  const assign = vi.fn();
  window.history.replaceState(null, "", link("mailto:jan@acme.test?subject=Oferta"));
  vi.stubGlobal("location", { ...window.location, hash: window.location.hash, pathname: "/", search: "", assign });
  const signedOut = new ApiError(401, { code: "UNAUTHENTICATED", message: "Brak sesji", details: [] });
  const { unmount } = openApp(async () => Promise.reject(signedOut));
  fireEvent.click(await screen.findByRole("button", { name: "Zaloguj się kontem Monorise" }));
  // Adres i temat nie trafiają na serwer
  expect(assign).toHaveBeenCalledExactlyOnceWith("/api/auth/sign-in?returnTo=%2F");
  unmount();
  vi.unstubAllGlobals();
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));

  window.history.replaceState(null, "", "/");
  openApp(async () => anna);
  expect(await screen.findByLabelText("Temat")).toHaveValue("Oferta");
  expect(takeMailLink()).toBeNull();
});

it("pomija inne adresy, uszkodzony zapis i zbyt długi link", () => {
  for (const hash of [
    link("https://acme.test"),
    link("javascript:alert(1)"),
    "#napisz=mailto%3Ajan%",
    link(`mailto:${"a".repeat(20_000)}`),
  ]) {
    window.history.replaceState(null, "", hash);
    expect(takeMailLink()).toBeNull();
    expect(window.location.hash).toBe("#poczta");
  }
});

it("prosi przeglądarkę o zgodę z „Ustawień”, a w aplikacji na komputer tego nie pokazuje", async () => {
  window.history.replaceState(null, "", "#ustawienia/poczta");
  const { unmount } = openApp(async () => anna);
  fireEvent.click(await screen.findByRole("button", { name: "Otwieraj w AvenMail" }));
  expect(registerProtocolHandler).toHaveBeenCalledExactlyOnceWith("mailto", `${window.location.origin}/#napisz=%s`);
  expect(screen.getAllByText("Potwierdź zgodę przy pasku adresu").length).toBeGreaterThan(0);
  unmount();

  openApp(async () => anna, "desktop");
  expect(await screen.findByText("Pisanie i powiadomienia")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Otwieraj w AvenMail" })).toBeNull();
});
