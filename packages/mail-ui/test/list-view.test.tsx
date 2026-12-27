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

const folders: Folder[] = [
  { path: "INBOX", name: "INBOX", role: "inbox", unread: 2, total: 4, delimiter: "/" },
  { path: "Sent", name: "Sent", role: "sent", unread: 0, total: 1, delimiter: "/" },
  { path: "Junk", name: "Junk", role: "junk", unread: 0, total: 0, delimiter: "/" },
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
const change = vi.fn<AvenClient["mail"]["change"]>();

function renderApp(extraMessages: readonly MessageSummary[] = []) {
  const allMessages = [...inboxMessages, ...extraMessages];
  const client = {
    session: { me: () => Promise.resolve(anna) },
    accounts: { list: () => Promise.resolve([account]) },
    mail: {
      folders: () => Promise.resolve(folders),
      messages: (_: string, path: string) =>
        Promise.resolve(page(path, path === "Sent" ? sentMessages : path === "Junk" ? [] : inboxMessages)),
      message: (_: string, path: string, uid: number) => {
        const list = path === "Sent" ? sentMessages : allMessages;
        return Promise.resolve(full(list.find((item) => item.uid === uid) ?? inboxMessages[0]!));
      },
      search,
      change,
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
  change.mockReset().mockResolvedValue({ moved: null, permanently: false });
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

  it("włącza „Z gwiazdką na górze”, pokazuje starą wiadomość, prowadzi J/K po ekranie i trzyma otwartą wiadomość po zdjęciu gwiazdki", async () => {
    const oldStarred = summary(99, "Stara ważna sprawa", {
      date: "2025-05-01T10:00:00.000Z",
      flagged: true,
      from: { name: "Marek Kłos", address: "marek@acme.test" },
    });
    search.mockResolvedValue(page("INBOX", [oldStarred]));
    renderApp([oldStarred]);
    expect(await screen.findByText("Pierwsza od Jana")).toBeInTheDocument();
    expect(search).not.toHaveBeenCalled();

    const menu = await openViewMenu();
    fireEvent.click(within(menu).getByRole("menuitemcheckbox", { name: "Z gwiazdką na górze" }));
    expect(readPreferences().starredFirst).toBe(true);
    await waitFor(() => expect(search).toHaveBeenCalledWith("box-1", "INBOX", "jest:gwiazdka", 1, 50));

    const starredGroup = await screen.findByRole("group", { name: "Z gwiazdką" });
    expect(within(starredGroup).getByText("Stara ważna sprawa")).toBeInTheDocument();

    // Skrót J zaczyna od grupy „Z gwiazdką”, a kolejny przechodzi do następnego wiersza na ekranie
    fireEvent.keyDown(window, { key: "j" });
    expect(await screen.findByText("Treść: Stara ważna sprawa")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "j" });
    expect(await screen.findByText("Treść: Pierwsza od Jana")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "k" });
    expect(await screen.findByText("Treść: Stara ważna sprawa")).toBeInTheDocument();

    // Usunięcie gwiazdki na otwartej wiadomości zabiera ją z grupy „Z gwiazdką”, ale zostawia wiadomość otwartą
    fireEvent.keyDown(window, { key: "s" });
    await waitFor(() =>
      expect(change).toHaveBeenCalledWith("box-1", {
        folder: "INBOX",
        uids: [99],
        action: { type: "flags", flagged: false },
      }),
    );
    await waitFor(() => expect(screen.queryByRole("group", { name: "Z gwiazdką" })).toBeNull());
    expect(screen.getByText("Treść: Stara ważna sprawa")).toBeInTheDocument();
  });

  it("nie pyta o gwiazdki w Spamie i chowa tam opcję, a przy błędzie wyszukiwania pokazuje zwykłą listę", async () => {
    changePreferences({ starredFirst: true });
    search.mockRejectedValue(new Error("boom"));
    renderApp();

    expect(await screen.findByText("Pierwsza od Jana")).toBeInTheDocument();
    expect(screen.queryByText("Nie udało się pobrać wiadomości")).toBeNull();
    expect(search).toHaveBeenCalledWith("box-1", "INBOX", "jest:gwiazdka", 1, 50);

    search.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Spam" }));
    expect(await screen.findByText("Pusto")).toBeInTheDocument();
    expect(search).not.toHaveBeenCalled();

    const menu = await openViewMenu();
    expect(within(menu).queryByRole("menuitemcheckbox", { name: "Z gwiazdką na górze" })).toBeNull();
  });
});
