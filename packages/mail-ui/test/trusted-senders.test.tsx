/** Zaufani nadawcy: przycisk nad wiadomością, obrazy bez pytania, podszywanie się, drukowanie i lista w ustawieniach. */
import { ApiError, type AvenClient } from "@aven/client";
import type { MailAccount, Me, Message, MessageAuthentication, TrustedSender } from "@aven/contracts";
import { ThemeProvider } from "@monorise-team/ui";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MailApp } from "../src/index.js";
import { printMessage } from "../src/lib/print.js";

vi.mock("../src/lib/print.js", () => ({ printMessage: vi.fn() }));

const anna: Me = {
  account: { id: "acc-1", email: "anna@acme.test" },
  employee: { id: "emp-1", firstName: "Anna", lastName: "Nowak", fullName: "Anna Nowak", jobTitle: null },
  organization: { id: "org-1", name: "Acme" },
  capabilities: {
    hasProductAccess: true,
    readMail: true,
    sendMail: true,
    manageMailboxes: true,
    manageTemplates: false,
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

const SENDER = "biuro@bilans.test";
const IMAGE = "https://obrazy.bilans.test/logo.png";
const pass = { result: "pass" as const, domain: "bilans.test" };
const confirmed: MessageAuthentication = { spf: pass, dkim: pass, dmarc: pass, server: "mx.acme.test", trusted: true };

const letter = (uid: number, subject: string, authentication: MessageAuthentication): Message => ({
  uid,
  messageId: `<${uid}@bilans.test>`,
  inReplyTo: null,
  references: [],
  subject,
  from: { name: "Biuro Bilans", address: SENDER },
  to: [{ name: "Anna Nowak", address: "anna@acme.test" }],
  date: `2026-12-2${uid}T10:00:00.000Z`,
  seen: true,
  flagged: false,
  answered: false,
  draft: false,
  hasAttachments: false,
  preview: `Podgląd ${uid}`,
  size: 100,
  cc: [],
  bcc: [],
  replyTo: [],
  html: `<p>${subject}</p><img src="${IMAGE}" alt="Logo">`,
  text: null,
  attachments: [],
  authentication,
});

const letters = [
  letter(1, "Faktura za listopad", confirmed),
  letter(2, "Faktura za grudzień", confirmed),
  letter(3, "Zmiana numeru konta", { ...confirmed, dmarc: { result: "fail", domain: "bilans.test" } }),
];

const entry = (id: string, address: string): TrustedSender => ({ id, address, createdAt: "2026-12-20T10:00:00.000Z" });

let onServer: TrustedSender[];
const add = vi.fn<AvenClient["trustedSenders"]["add"]>();
const remove = vi.fn<AvenClient["trustedSenders"]["remove"]>();
const clear = vi.fn<AvenClient["trustedSenders"]["clear"]>();

function renderApp() {
  const client = {
    session: { me: () => Promise.resolve(anna) },
    accounts: { list: () => Promise.resolve([account]) },
    trustedSenders: { list: () => Promise.resolve([...onServer]), add, remove, clear },
    mail: {
      folders: () =>
        Promise.resolve([{ path: "INBOX", name: "INBOX", role: "inbox", unread: 0, total: 3, delimiter: "/" }]),
      messages: () => Promise.resolve({ folder: "INBOX", messages: letters, total: 3, page: 1, pageSize: 50 }),
      message: (_: string, __: string, uid: number) => Promise.resolve(letters.find((item) => item.uid === uid)),
      contacts: () => Promise.resolve([]),
    },
  } as unknown as AvenClient;
  render(
    <ThemeProvider>
      <MailApp client={client} platform="web" />
    </ThemeProvider>,
  );
}

const openLetter = async (subject: string) => {
  fireEvent.click(await screen.findByText(subject));
  await screen.findByRole("heading", { level: 1, name: subject });
};
const page = () => screen.getByTitle("Treść wiadomości").getAttribute("srcdoc") ?? "";
const button = (name: string) => screen.queryByRole("button", { name });

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  window.location.hash = "";
  onServer = [];
  add.mockReset().mockImplementation((address) => Promise.resolve(entry("new", address)));
  remove.mockReset().mockResolvedValue(null);
  clear.mockReset().mockResolvedValue(null);
  vi.mocked(printMessage).mockReset();
});

describe("obrazy od zaufanych nadawców", () => {
  it("„Zawsze od tego nadawcy” pokazuje obrazy tu i w następnej wiadomości, a „Cofnij” znowu je ukrywa", async () => {
    renderApp();
    await openLetter("Faktura za listopad");
    expect(page()).not.toContain(IMAGE);

    fireEvent.click(await screen.findByRole("button", { name: "Zawsze od tego nadawcy" }));
    expect(await screen.findByText("Obrazy od tego nadawcy będą widoczne od razu")).toBeVisible();
    expect(add).toHaveBeenCalledExactlyOnceWith(SENDER);
    expect(page()).toContain(IMAGE);

    await openLetter("Faktura za grudzień");
    expect(page()).toContain(IMAGE);
    expect(button("Pokaż obrazy")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Cofnij" }));
    await waitFor(() => expect(page()).not.toContain(IMAGE));
    expect(remove).toHaveBeenCalledExactlyOnceWith("new");
  });

  it("wiadomość podszywająca się pod zaufany adres nie pokazuje obrazów i mówi dlaczego", async () => {
    onServer = [entry("s-1", SENDER)];
    renderApp();
    await openLetter("Zmiana numeru konta");
    expect(await screen.findByText(/serwer poczty nie potwierdził nadawcy/)).toBeVisible();
    expect(page()).not.toContain(IMAGE);
    expect(button("Zawsze od tego nadawcy")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Pokaż obrazy" }));
    expect(page()).toContain(IMAGE);
  });

  it("gdy nadawcy nie da się zapamiętać, obrazy zostają ukryte, a osoba widzi powód", async () => {
    add.mockRejectedValue(
      new ApiError(409, { code: "CONFLICT", message: "Na liście może być najwyżej 500 nadawców", details: [] }),
    );
    renderApp();
    await openLetter("Faktura za listopad");
    fireEvent.click(await screen.findByRole("button", { name: "Zawsze od tego nadawcy" }));
    expect(await screen.findByText("Na liście może być najwyżej 500 nadawców")).toBeVisible();
    expect(page()).not.toContain(IMAGE);
  });

  it("wydruk ma obrazy od zaufanego nadawcy bez klikania", async () => {
    onServer = [entry("s-1", SENDER)];
    renderApp();
    await openLetter("Faktura za listopad");
    await waitFor(() => expect(page()).toContain(IMAGE));
    fireEvent.keyDown(window, { key: "p", ctrlKey: true });
    expect(printMessage).toHaveBeenCalledExactlyOnceWith(letters[0], { remoteImages: true });
  });
});

describe("lista zaufanych nadawców w ustawieniach", () => {
  it("usuwa jednego nadawcę i czyści całą listę po pytaniu", async () => {
    onServer = [entry("s-1", "sklep@farby.test"), entry("s-2", SENDER)];
    window.location.hash = "#ustawienia/poczta";
    renderApp();
    fireEvent.click(await screen.findByRole("button", { name: "Pokaż listę (2)" }));
    let dialog = await screen.findByRole("dialog", { name: "Zaufani nadawcy" });
    const addresses = () => within(dialog).getAllByRole("listitem");
    expect(addresses().map((item) => item.querySelector("span")?.textContent)).toEqual([SENDER, "sklep@farby.test"]);

    fireEvent.click(within(dialog).getByRole("button", { name: "Usuń sklep@farby.test z listy" }));
    await waitFor(() => expect(addresses()).toHaveLength(1));
    expect(remove).toHaveBeenCalledExactlyOnceWith("s-1");

    fireEvent.click(within(dialog).getByRole("button", { name: "Wyczyść listę" }));
    const question = await screen.findByRole("dialog", { name: "Wyczyścić listę?" });
    expect(clear).not.toHaveBeenCalled();
    fireEvent.click(within(question).getByRole("button", { name: "Wyczyść" }));
    dialog = await screen.findByRole("dialog", { name: "Zaufani nadawcy" });
    expect(await within(dialog).findByText(/^Lista jest pusta\. Nadawcę dodasz/)).toBeVisible();
    expect(clear).toHaveBeenCalledOnce();
  });
});
