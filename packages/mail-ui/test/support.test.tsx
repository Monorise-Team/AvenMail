/** Tryb wsparcia (ADR-0119): co operator Monorise widzi w AvenMail i co się dzieje po końcu zgody. */
import { ApiError, type AvenClient, type SupportMailbox } from "@aven/client";
import type { Me } from "@aven/contracts";
import { ThemeProvider } from "@monorise-team/ui";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MailApp } from "../src/index.js";
import { matchesMailbox } from "../src/lib/support.js";

const mailbox = (values: Partial<SupportMailbox>): SupportMailbox => ({
  id: "019a0000-0000-7000-8000-000000000001",
  email: "jan@acme.test",
  displayName: null,
  username: null,
  ownerName: "Jan Kowalski",
  imap: { host: "imap.acme.test", port: 993, security: "ssl" },
  smtp: { host: "smtp.acme.test", port: 587, security: "starttls" },
  createdAt: "2026-12-01T08:00:00.000Z",
  updatedAt: "2026-12-20T08:00:00.000Z",
  ...values,
});

const operator: Me = {
  account: { id: "entry-1", email: null },
  employee: { id: "entry-1", firstName: "Zespół", lastName: "Monorise", fullName: "Zespół Monorise", jobTitle: null },
  organization: { id: "org-1", name: "Acme" },
  capabilities: {
    hasProductAccess: true,
    readMail: false,
    sendMail: false,
    manageMailboxes: false,
    manageTemplates: false,
  },
  apps: { products: [], portal: false },
  support: { expiresAt: "2026-12-28T12:00:00.000Z" },
};

const signedOut = () => new ApiError(401, { code: "UNAUTHENTICATED", message: "Zaloguj się", details: [] });

const me = vi.fn<() => Promise<Me>>();
const mailboxes = vi.fn<() => Promise<SupportMailbox[]>>();
const signOut = vi.fn<() => Promise<void>>();
const accounts = vi.fn();

const renderApp = () =>
  render(
    <ThemeProvider>
      <MailApp
        client={
          { session: { me, signOut }, support: { mailboxes }, accounts: { list: accounts } } as unknown as AvenClient
        }
        platform="web"
      />
    </ThemeProvider>,
  );

beforeEach(() => {
  window.location.hash = "";
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  for (const mock of [me, mailboxes, signOut, accounts]) mock.mockReset();
  me.mockResolvedValue(operator);
  signOut.mockResolvedValue();
  mailboxes.mockResolvedValue([
    mailbox({}),
    mailbox({
      id: "019a0000-0000-7000-8000-000000000002",
      email: "biuro@acme.test",
      ownerName: null,
      imap: { host: "poczta.acme.test", port: 143, security: "none" },
    }),
  ]);
});

describe("tryb wsparcia w AvenMail", () => {
  it("pokazuje pasek i ustawienia skrzynek, a nie pocztę", async () => {
    renderApp();
    const list = await screen.findByRole("list", { name: "Skrzynki" });
    expect(screen.getByRole("note", { name: "Tryb wsparcia" })).toHaveTextContent("tylko odczyt");
    const [jan, office] = within(list).getAllByRole("listitem");
    expect(jan).toHaveTextContent("Jan Kowalski");
    expect(jan).toHaveTextContent("smtp.acme.test, port 587, STARTTLS");
    expect(office).toHaveTextContent("Osoba, której nie ma już w katalogu firmy");
    expect(office).toHaveTextContent("Bez szyfrowania");
    expect(screen.queryByText("Napisz")).not.toBeInTheDocument();
    expect(accounts).not.toHaveBeenCalled();
  });

  it("zawęża listę do szukanej osoby albo serwera", async () => {
    renderApp();
    fireEvent.change(await screen.findByRole("searchbox"), { target: { value: "poczta.acme" } });
    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(1));
    expect(screen.getByText("biuro@acme.test")).toBeInTheDocument();
    expect(matchesMailbox(mailbox({}), "KOWALSKI smtp")).toBe(true);
    expect(matchesMailbox(mailbox({}), "kowalski gmail")).toBe(false);
  });

  it("w „Ustawieniach” ma tylko „Wygląd”, a innych aplikacji i kont nie widzi", async () => {
    me.mockResolvedValue({ ...operator, apps: { products: ["avenmail", "timotime"], portal: true } });
    renderApp();
    fireEvent.click(await screen.findByRole("link", { name: "Ustawienia" }));
    const sections = await screen.findByRole("navigation", { name: "Sekcje ustawień" });
    expect(within(sections).getAllByRole("link")).toHaveLength(1);
    expect(sections).toHaveTextContent("Wygląd");
    expect(screen.getByRole("note", { name: "Tryb wsparcia" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aplikacje" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Przełącz konto" })).not.toBeInTheDocument();
  });

  it("po końcu zgody zabiera dane i nie proponuje logowania", async () => {
    mailboxes.mockImplementation(() => {
      me.mockRejectedValue(signedOut());
      return Promise.reject(signedOut());
    });
    renderApp();
    expect(await screen.findByText("Tryb wsparcia się skończył")).toBeInTheDocument();
    expect(screen.queryByText("Zaloguj się kontem Monorise")).not.toBeInTheDocument();
  });

  it("wylogowanie operatora też nie prowadzi do logowania", async () => {
    renderApp();
    const button = await screen.findByRole("button", { name: "Wyloguj" });
    me.mockRejectedValue(signedOut());
    fireEvent.click(button);
    expect(await screen.findByText("Tryb wsparcia się skończył")).toBeInTheDocument();
    expect(signOut).toHaveBeenCalledOnce();
  });

  it("osoba z firmy bez sesji dostaje zwykłe logowanie", async () => {
    me.mockRejectedValue(signedOut());
    renderApp();
    expect(await screen.findByText("Zaloguj się do AvenMail")).toBeInTheDocument();
  });
});
