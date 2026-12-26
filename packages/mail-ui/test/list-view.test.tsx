/** Menu „Widok listy”: filtry, grupowanie, zwijanie grup, nawigacja J/K i zaznaczanie zakresu. */
import type { AvenClient } from "@aven/client";
import type { Folder, MailAccount, Me, Message, MessagePage, MessageSummary } from "@aven/contracts";
import { ThemeProvider } from "@monorise-team/ui";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MailApp } from "../src/index.js";
import { changePreferences, DEFAULT_PREFERENCES, readPreferences } from "../src/lib/preferences.js";

const anna: Me = {
  account: { id: "acc-1", email: "anna@acme.test" },
  employee: { id: "emp-1", firstName: "Anna", lastName: "Nowak", fullName: "Anna Nowak", jobTitle: null },
  organization: { id: "org-1", name: "Acme" },
  capabilities: { hasProductAccess: true, readMail: true, sendMail: true, manageMailboxes: true },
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

const folders: Folder[] = [
  { path: "INBOX", name: "INBOX", role: "inbox", unread: 2, total: 4, delimiter: "/" },
  { path: "Sent", name: "Sent", role: "sent", unread: 0, total: 1, delimiter: "/" },
];

const summary = (uid: number, subject: string, overrides: Partial<MessageSummary> = {}): MessageSummary => ({
  uid,
  messageId: `<${uid}@acme.test>`,
  inReplyTo: null,
  references: [],
  subject,
  from: { name: "Jan Kowalski", address: "jan@acme.test" },
  to: [{ name: "Ewa Maj", address: "ewa@acme.test" }],
  date: "2026-12-20T10:00:00.000Z",
  seen: true,
  flagged: false,
  answered: false,
  draft: false,
  hasAttachments: false,
  preview: `Podgląd: ${subject}`,
  size: 100,
  ...overrides,
});

const full = (item: MessageSummary): Message => ({
  ...item,
  cc: [],
  bcc: [],
  replyTo: [],
  html: null,
  text: `Treść: ${item.subject}`,
  attachments: [],
});

const inboxMessages: MessageSummary[] = [
  summary(1, "Pierwsza od Jana", { from: { name: "Jan Kowalski", address: "jan@acme.test" }, seen: false }),
  summary(2, "List od Ewy", { from: { name: "Ewa Maj", address: "ewa@acme.test" }, seen: true }),
  summary(3, "Druga od Jana", { from: { name: "Jan Kowalski", address: "jan@acme.test" }, seen: false }),
  summary(4, "Raport Piotra", { from: { name: "Piotr Lis", address: "piotr@acme.test" }, seen: true }),
];

const sentMessages: MessageSummary[] = [
  summary(10, "Wysłana do Ewy", {
    from: { name: "Anna Nowak", address: "anna@acme.test" },
    to: [{ name: "Ewa Maj", address: "ewa@acme.test" }],
  }),
];

const page = (folder: string, messages: MessageSummary[]): MessagePage => ({
  folder,
  messages,
  total: messages.length,
  page: 1,
  pageSize: 50,
});

const search = vi.fn<AvenClient["mail"]["search"]>();

function renderApp() {
  const client = {
    session: { me: () => Promise.resolve(anna) },
    accounts: { list: () => Promise.resolve([account]) },
    mail: {
      folders: () => Promise.resolve(folders),
      messages: (_: string, path: string) =>
        Promise.resolve(page(path, path === "Sent" ? sentMessages : inboxMessages)),
      message: (_: string, path: string, uid: number) => {
        const list = path === "Sent" ? sentMessages : inboxMessages;
        return Promise.resolve(full(list.find((item) => item.uid === uid) ?? inboxMessages[0]!));
      },
      search,
      change: vi.fn().mockResolvedValue({ moved: null, permanently: false }),
      contacts: () => Promise.resolve([]),
    },
  } as unknown as AvenClient;
  return render(
    <ThemeProvider>
      <MailApp client={client} platform="web" />
    </ThemeProvider>,
  );
}

async function openViewMenu() {
  const trigger = await screen.findByRole("button", { name: /^Widok listy/ });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  return screen.findByRole("menu");
}

const box = (subject: string) => screen.getByRole("checkbox", { name: `Zaznacz: ${subject}` });

beforeEach(() => {
  window.location.hash = "";
  window.localStorage.clear();
  changePreferences(DEFAULT_PREFERENCES);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  search.mockReset().mockResolvedValue(page("INBOX", []));
});

afterEach(() => {
  window.localStorage.clear();
  changePreferences(DEFAULT_PREFERENCES);
});

describe("widok listy w mail-ui", () => {
  it("pyta wyszukiwarkę o wybrany filtr, pokazuje pusty stan i wyłącza filtr przyciskiem", async () => {
    renderApp();
    expect(await screen.findByText("Pierwsza od Jana")).toBeInTheDocument();

    let menu = await openViewMenu();
    fireEvent.click(within(menu).getByRole("menuitemcheckbox", { name: "Z gwiazdką" }));
    await waitFor(() => expect(search).toHaveBeenLastCalledWith("box-1", "INBOX", "jest:gwiazdka", 1, 50));
    expect(await screen.findByText("W tym folderze nie ma wiadomości z gwiazdką.")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Z gwiazdką: 0 wiadomości");

    menu = await openViewMenu();
    fireEvent.click(within(menu).getByRole("menuitemcheckbox", { name: "Z załącznikiem" }));
    await waitFor(() => expect(search).toHaveBeenLastCalledWith("box-1", "INBOX", "ma:załącznik", 1, 50));
    expect(await screen.findByText("W tym folderze nie ma wiadomości z załącznikiem.")).toBeInTheDocument();

    menu = await openViewMenu();
    fireEvent.click(within(menu).getByRole("menuitemcheckbox", { name: "Przeczytane" }));
    await waitFor(() => expect(search).toHaveBeenLastCalledWith("box-1", "INBOX", "jest:przeczytane", 1, 50));
    expect(await screen.findByText("W tym folderze nie ma przeczytanych wiadomości.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Pokaż wszystkie" }));
    expect(await screen.findByText("Pierwsza od Jana")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Widok listy" })).toBeInTheDocument();
  });

  it("grupuje według nadawcy, zapisuje wybór, zwija grupy i prowadzi J po widocznych wierszach", async () => {
    renderApp();
    expect(await screen.findByText("Pierwsza od Jana")).toBeInTheDocument();

    const menu = await openViewMenu();
    fireEvent.click(within(menu).getByRole("menuitemcheckbox", { name: "Według nadawcy" }));
    expect(readPreferences().listGrouping).toBe("sender");

    const janHeader = await screen.findByRole("button", { name: /Jan Kowalski/, expanded: true });
    const ewaHeader = screen.getByRole("button", { name: /Ewa Maj/, expanded: true });
    expect(janHeader).toHaveAttribute("aria-expanded", "true");
    expect(within(janHeader).getByLabelText("nieprzeczytane: 2")).toHaveTextContent("2");
    expect(within(ewaHeader).queryByLabelText(/nieprzeczytane/)).toBeNull();

    // Otwarta wiadomość zostaje otwarta po zwinięciu jej grupy, a J przechodzi do następnego widocznego wiersza.
    fireEvent.click(screen.getByText("Pierwsza od Jana"));
    expect(await screen.findByText("Treść: Pierwsza od Jana")).toBeInTheDocument();

    fireEvent.click(janHeader);
    expect(janHeader).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Druga od Jana")).toBeNull();
    expect(screen.getByText("Treść: Pierwsza od Jana")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "j" });
    expect(await screen.findByText("Treść: List od Ewy")).toBeInTheDocument();

    // Zamykamy zwiniętą grupę Ewy i sprawdzamy, że K wraca tylko po widocznych wierszach.
    fireEvent.click(ewaHeader);
    fireEvent.keyDown(window, { key: "j" });
    expect(await screen.findByText("Treść: Raport Piotra")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "k" });
    expect(await screen.findByText("Treść: Raport Piotra")).toBeInTheDocument();
  });

  it("po zmianie filtru J zaczyna od początku listy, choć otwartej wiadomości już na niej nie ma", async () => {
    search.mockResolvedValue(page("INBOX", [inboxMessages[3]!]));
    renderApp();
    fireEvent.click(await screen.findByText("Pierwsza od Jana"));
    expect(await screen.findByText("Treść: Pierwsza od Jana")).toBeInTheDocument();

    const menu = await openViewMenu();
    fireEvent.click(within(menu).getByRole("menuitemcheckbox", { name: "Przeczytane" }));
    expect(await screen.findByText("Raport Piotra")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "j" });
    expect(await screen.findByText("Treść: Raport Piotra")).toBeInTheDocument();
  });

  it("zaznacza zakres z Shift oraz Ctrl+A w kolejności na ekranie bez zwiniętych grup", async () => {
    changePreferences({ listGrouping: "sender" });
    renderApp();
    expect(await screen.findByText("Pierwsza od Jana")).toBeInTheDocument();

    // Kolejność grup: Jan (1, 3), Ewa (2), Piotr (4). Zwijamy Ewę, więc na ekranie zostają 1, 3, 4.
    fireEvent.click(screen.getByRole("button", { name: /Ewa Maj/, expanded: true }));
    expect(screen.queryByText("List od Ewy")).toBeNull();

    fireEvent.click(box("Pierwsza od Jana"));
    fireEvent.click(box("Raport Piotra"), { shiftKey: true });
    expect(box("Pierwsza od Jana")).toHaveAttribute("aria-checked", "true");
    expect(box("Druga od Jana")).toHaveAttribute("aria-checked", "true");
    expect(box("Raport Piotra")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("status")).toHaveTextContent("Zaznaczone: 3");

    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.keyDown(window, { key: "a", ctrlKey: true });
    expect(screen.getByRole("status")).toHaveTextContent("Zaznaczone: 3");
  });

  it("w Wysłanych nazywa opcję „Według odbiorcy” i nie pokazuje zwijanych grup w „Bez grup”", async () => {
    renderApp();
    expect(await screen.findByText("Pierwsza od Jana")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Wysłane" }));
    expect(await screen.findByText("Wysłana do Ewy")).toBeInTheDocument();

    const menu = await openViewMenu();
    expect(within(menu).getByRole("menuitemcheckbox", { name: "Według odbiorcy" })).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole("menuitemcheckbox", { name: "Bez grup" }));
    expect(readPreferences().listGrouping).toBe("none");
    expect(screen.queryByRole("group")).toBeNull();
  });
});
