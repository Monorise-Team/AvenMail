/** Wyszukiwanie w folderze w przeglądarce i na komputerze. */
import type { AvenClient } from "@aven/client";
import type { MailAccount, Me, MessagePage, MessageSummary } from "@aven/contracts";
import { ThemeProvider } from "@monorise-team/ui";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MailApp } from "../src/index.js";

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

const account: MailAccount = {
  id: "box-1",
  email: "anna@acme.test",
  displayName: null,
  signature: null,
  username: null,
  imap: { host: "imap.acme.test", port: 993, security: "ssl" },
  smtp: { host: "smtp.acme.test", port: 465, security: "ssl" },
  createdAt: "2026-12-01T08:00:00.000Z",
};

const summary = (uid: number, subject: string): MessageSummary => ({
  uid,
  messageId: `<${uid}@acme.test>`,
  inReplyTo: null,
  references: [],
  subject,
  from: { name: "Jan Kowalski", address: "jan@acme.test" },
  to: [{ name: null, address: "anna@acme.test" }],
  date: "2026-12-20T10:00:00.000Z",
  seen: true,
  flagged: false,
  answered: false,
  draft: false,
  hasAttachments: false,
  preview: `Treść: ${subject}`,
  size: 100,
});

const page = (messages: MessageSummary[]): MessagePage => ({
  folder: "INBOX",
  messages,
  total: messages.length,
  page: 1,
  pageSize: 50,
});

const search = vi.fn<AvenClient["mail"]["search"]>();

beforeEach(() => {
  window.location.hash = "";
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  search.mockReset().mockResolvedValue(page([summary(2, "Faktura listopad")]));
});

describe("wyszukiwanie wiadomości w folderze", () => {
  it("szuka po Enter, skupia pole po / i wraca do listy po Escape", async () => {
    render(
      <ThemeProvider>
        <MailApp
          client={
            {
              session: { me: () => Promise.resolve(anna) },
              accounts: { list: () => Promise.resolve([account]) },
              mail: {
                folders: () =>
                  Promise.resolve([
                    { path: "INBOX", name: "INBOX", role: "inbox", unread: 0, total: 1, delimiter: "/" },
                  ]),
                messages: () => Promise.resolve(page([summary(1, "Powitanie")])),
                search,
              },
            } as unknown as AvenClient
          }
          platform="web"
        />
      </ThemeProvider>,
    );

    expect(await screen.findByText("Powitanie")).toBeInTheDocument();
    const input = screen.getByRole("searchbox", { name: "Szukaj w folderze Odebrane" });

    fireEvent.keyDown(window, { key: "/" });
    expect(input).toHaveFocus();

    fireEvent.change(input, { target: { value: "  faktura  " } });
    expect(search).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: "Enter" });
    expect(await screen.findByText("Faktura listopad")).toBeInTheDocument();
    expect(search).toHaveBeenCalledExactlyOnceWith("box-1", "INBOX", "faktura", 1, 50);
    expect(screen.getByRole("status")).toHaveTextContent("1 wiadomość");

    fireEvent.keyDown(input, { key: "Escape" });
    expect(input).toHaveValue("");
    expect(await screen.findByText("Powitanie")).toBeInTheDocument();
  });

  it("pokazuje podpowiedzi warunków, wstawia je kliknięciem lub Enter i zamyka panel pierwszym Escape", async () => {
    render(
      <ThemeProvider>
        <MailApp
          client={
            {
              session: { me: () => Promise.resolve(anna) },
              accounts: { list: () => Promise.resolve([account]) },
              mail: {
                folders: () =>
                  Promise.resolve([
                    { path: "INBOX", name: "INBOX", role: "inbox", unread: 0, total: 1, delimiter: "/" },
                  ]),
                messages: () => Promise.resolve(page([summary(1, "Powitanie")])),
                search,
              },
            } as unknown as AvenClient
          }
          platform="web"
        />
      </ThemeProvider>,
    );

    expect(await screen.findByText("Powitanie")).toBeInTheDocument();
    const input = screen.getByRole("searchbox", { name: "Szukaj w folderze Odebrane" });

    fireEvent.focus(input);
    const list = screen.getByRole("listbox", { name: "Warunki wyszukiwania" });
    expect(list).toBeInTheDocument();

    fireEvent.click(screen.getByRole("option", { name: /od:/ }));
    expect(input).toHaveValue("od:");
    expect(input).toHaveFocus();

    fireEvent.change(input, { target: { value: "ma:za" } });
    expect(screen.getByRole("option", { name: /ma:załącznik/ })).toBeInTheDocument();
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input).toHaveValue("ma:załącznik");
    expect(input).toHaveFocus();
    expect(search).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "te" } });
    expect(screen.getByRole("listbox", { name: "Warunki wyszukiwania" })).toBeInTheDocument();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("listbox", { name: "Warunki wyszukiwania" })).toBeNull();
    expect(input).toHaveValue("te");

    fireEvent.keyDown(input, { key: "Escape" });
    expect(input).toHaveValue("");
  });
});
