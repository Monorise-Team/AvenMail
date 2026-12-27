/** Pasek boczny i „Ustawienia” osoby z firmy (ADR-0116, ADR-0118). */
import type { AvenClient } from "@aven/client";
import type { MailAccount, Me } from "@aven/contracts";
import { ThemeProvider } from "@monorise-team/ui";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MailApp, type Platform } from "../src/index.js";

const jan: Me = {
  account: { id: "acc-1", email: "jan@acme.test" },
  employee: { id: "emp-1", firstName: "Jan", lastName: "Kowalski", fullName: "Jan Kowalski", jobTitle: null },
  organization: { id: "org-1", name: "Acme" },
  capabilities: {
    hasProductAccess: true,
    readMail: true,
    sendMail: true,
    manageMailboxes: true,
    manageTemplates: true,
  },
  apps: { products: ["avenmail", "timotime"], portal: false },
  support: null,
};

const mailbox = (id: string, email: string): MailAccount => ({
  id,
  email,
  displayName: null,
  signature: null,
  username: null,
  imap: { host: "imap.acme.test", port: 993, security: "ssl" },
  smtp: { host: "smtp.acme.test", port: 465, security: "ssl" },
  createdAt: "2026-12-01T08:00:00.000Z",
});

let connected: MailAccount[] = [];
const me = vi.fn<() => Promise<Me>>();
const folders = vi.fn();
const remove = vi.fn<(id: string) => Promise<null>>();

const renderApp = (platform: Platform = "web") =>
  render(
    <ThemeProvider>
      <MailApp
        client={
          {
            session: { me },
            accounts: { list: () => Promise.resolve(connected), remove },
            mail: {
              folders,
              messages: () => Promise.resolve({ folder: "INBOX", messages: [], total: 0, page: 1, pageSize: 50 }),
            },
          } as unknown as AvenClient
        }
        platform={platform}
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
  connected = [mailbox("box-1", "jan@acme.test"), mailbox("box-2", "biuro@acme.test")];
  me.mockReset().mockResolvedValue(jan);
  folders
    .mockReset()
    .mockResolvedValue([{ path: "INBOX", name: "INBOX", role: "inbox", unread: 3, total: 10, delimiter: "/" }]);
  remove.mockReset().mockImplementation((id) => {
    connected = connected.filter((item) => item.id !== id);
    return Promise.resolve(null);
  });
});

describe("pasek boczny AvenMail", () => {
  it("ma przełącznik aplikacji, konto, ustawienia i foldery", async () => {
    renderApp();
    expect(await screen.findByRole("button", { name: "Odebrane, nieprzeczytane: 3" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    for (const name of ["Aplikacje", "Skrzynka jan@acme.test", "Napisz", "Przełącz konto", "Wyloguj"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
  });

  it("chowa przełącznik osobie z jedną aplikacją", async () => {
    me.mockResolvedValue({ ...jan, apps: { products: ["avenmail"], portal: false } });
    renderApp();
    await screen.findByRole("button", { name: "Wyloguj" });
    expect(screen.queryByRole("button", { name: "Aplikacje" })).not.toBeInTheDocument();
  });

  it("w aplikacji na komputer nie ma przejść, które działają tylko w przeglądarce", async () => {
    renderApp("desktop");
    expect(await screen.findByRole("link", { name: "Ustawienia" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aplikacje" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Przełącz konto" })).not.toBeInTheDocument();
  });

  it("osoba bez dostępu może przełączyć konto", async () => {
    me.mockResolvedValue({ ...jan, capabilities: { ...jan.capabilities, hasProductAccess: false } });
    renderApp();
    expect(await screen.findByText("Brak dostępu do AvenMail")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Przełącz konto" })).toBeInTheDocument();
  });
});

describe("„Ustawienia” AvenMail", () => {
  it("otwierają się także bez skrzynki, a skrót `g o` działa", async () => {
    connected = [];
    renderApp();
    await screen.findByText("Witaj, Jan Kowalski");
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "o" });
    expect(await screen.findByRole("heading", { name: "Ustawienia" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Wygląd" })).toBeInTheDocument();
  });

  it("odłącza skrzynkę dopiero po potwierdzeniu, a poczta przechodzi na drugą", async () => {
    window.location.hash = "#ustawienia/skrzynki";
    renderApp();
    const list = await screen.findByRole("list", { name: "Skrzynki" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Odłącz jan@acme.test" }));
    const dialog = await screen.findByRole("dialog", { name: "Odłączyć skrzynkę?" });
    expect(dialog).toHaveTextContent("Wiadomości zostaną u dostawcy poczty");
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Odłącz" }));
    await waitFor(() => expect(within(list).getAllByRole("listitem")).toHaveLength(1));
    expect(remove).toHaveBeenCalledExactlyOnceWith("box-1");
    expect(await screen.findByRole("button", { name: "Skrzynka biuro@acme.test" })).toBeInTheDocument();
  });

  it("bez uprawnienia pokazują skrzynki, ale nie dają ich zmieniać", async () => {
    me.mockResolvedValue({ ...jan, capabilities: { ...jan.capabilities, manageMailboxes: false } });
    window.location.hash = "#ustawienia/skrzynki";
    renderApp();
    await screen.findByRole("list", { name: "Skrzynki" });
    expect(screen.queryByRole("button", { name: /Odłącz|Dodaj/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Twoja rola nie pozwala/)).toBeInTheDocument();
  });
});
