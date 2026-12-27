/** Okienko czytania, oznaczanie jako przeczytane, domyślna odpowiedź i filtr nieprzeczytanych. */
import type { AvenClient } from "@aven/client";
import type { Folder, MailAccount, Me, Message, MessagePage, MessageSummary } from "@aven/contracts";
import { ThemeProvider } from "@monorise-team/ui";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
  { path: "INBOX", name: "INBOX", role: "inbox", unread: 1, total: 2, delimiter: "/" },
  { path: "Archive", name: "Archive", role: "archive", unread: 0, total: 0, delimiter: "/" },
];

const summary = (uid: number, subject: string, seen = true): MessageSummary => ({
  uid,
  messageId: `<${uid}@acme.test>`,
  inReplyTo: null,
  references: [],
  subject,
  from: { name: "Jan Kowalski", address: "jan@acme.test" },
  to: [
    { name: null, address: "anna@acme.test" },
    { name: null, address: "piotr@acme.test" },
  ],
  date: "2026-12-20T10:00:00.000Z",
  seen,
  flagged: false,
  answered: false,
  draft: false,
  hasAttachments: false,
  preview: `Podgląd: ${subject}`,
  size: 100,
});

const detail = (item: MessageSummary): Message => ({
  ...item,
  cc: [{ name: null, address: "kasia@acme.test" }],
  bcc: [],
  replyTo: [],
  html: null,
  text: `Treść: ${item.subject}`,
  attachments: [],
});

const page = (folder: string, messages: MessageSummary[]): MessagePage => ({
  folder,
  messages,
  total: messages.length,
  page: 1,
  pageSize: 50,
});

const change = vi.fn<AvenClient["mail"]["change"]>();
const search = vi.fn<AvenClient["mail"]["search"]>();

const inboxMessages = [summary(1, "Nowa umowa", false), summary(2, "Stare notatki", true)];

function createClient(): AvenClient {
  return {
    session: { me: () => Promise.resolve(anna) },
    accounts: { list: () => Promise.resolve([account]) },
    mail: {
      folders: () => Promise.resolve(folders),
      messages: (_: string, folder: string) => Promise.resolve(page(folder, folder === "INBOX" ? inboxMessages : [])),
      message: (_: string, _folder: string, uid: number) =>
        Promise.resolve(detail(inboxMessages.find((item) => item.uid === uid) ?? summary(uid, "Inna", false))),
      search,
      change,
      contacts: () => Promise.resolve([]),
    },
  } as unknown as AvenClient;
}

function renderApp() {
  return render(
    <ThemeProvider>
      <MailApp client={createClient()} platform="web" />
    </ThemeProvider>,
  );
}

beforeEach(() => {
  window.location.hash = "";
  window.localStorage.clear();
  changePreferences(DEFAULT_PREFERENCES);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  change.mockReset().mockResolvedValue({ moved: null, permanently: false });
  search.mockReset().mockResolvedValue(page("INBOX", []));
});

afterEach(() => {
  vi.useRealTimers();
  window.localStorage.clear();
  changePreferences(DEFAULT_PREFERENCES);
});

describe("ustawienia czytania i filtr nieprzeczytanych", () => {
  it("przyjmuje stary zapis i cofa nieznane wartości do domyślnych", () => {
    window.localStorage.setItem("avenmail.preferences", JSON.stringify({ undoSeconds: 10, notifications: true }));
    expect(readPreferences()).toEqual({
      undoSeconds: 10,
      notifications: true,
      readingPane: "right",
      markRead: "instant",
      defaultReply: "sender",
      groupThreads: true,
      listGrouping: "date",
      starredFirst: false,
      allMailboxes: false,
      filesLayout: "grid",
    });

    window.localStorage.setItem(
      "avenmail.preferences",
      JSON.stringify({
        undoSeconds: 99,
        notifications: "tak",
        readingPane: "left",
        markRead: "never",
        defaultReply: "nobody",
        groupThreads: "tak",
        listGrouping: "subject",
        starredFirst: "tak",
      }),
    );
    expect(readPreferences()).toEqual(DEFAULT_PREFERENCES);

    window.localStorage.setItem("avenmail.preferences", "{broken");
    expect(readPreferences()).toEqual(DEFAULT_PREFERENCES);
  });

  it("pokazuje sekcję „Czytanie” nad „Pisanie i powiadomienia” i zapisuje wybory", async () => {
    window.location.hash = "#ustawienia/poczta";
    renderApp();

    const reading = await screen.findByRole("heading", { name: "Czytanie" });
    const writing = screen.getByRole("heading", { name: "Pisanie i powiadomienia" });
    expect(reading.compareDocumentPosition(writing) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Okienko czytania/), { target: { value: "bottom" } });
    fireEvent.change(screen.getByLabelText(/Oznaczanie jako przeczytane/), { target: { value: "manual" } });
    fireEvent.change(screen.getByLabelText(/Domyślna odpowiedź/), { target: { value: "all" } });
    fireEvent.click(screen.getByRole("switch", { name: /Grupuj w rozmowy/ }));

    expect(readPreferences()).toMatchObject({
      readingPane: "bottom",
      markRead: "manual",
      defaultReply: "all",
      groupThreads: false,
    });
  });

  it("przy ręcznym oznaczaniu nie oznacza sam i pozwala oznaczyć przyciskiem", async () => {
    changePreferences({ markRead: "manual" });
    renderApp();

    fireEvent.click(await screen.findByText("Nowa umowa"));
    await screen.findByText("Treść: Nowa umowa");
    expect(change).not.toHaveBeenCalled();

    // Zmiana ustawienia na otwartej wiadomości nie oznacza jej wstecz
    act(() => changePreferences({ markRead: "instant" }));
    expect(change).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Oznacz jako przeczytane" }));
    await waitFor(() =>
      expect(change).toHaveBeenCalledExactlyOnceWith("box-1", {
        folder: "INBOX",
        uids: [1],
        action: { type: "flags", seen: true },
      }),
    );
  });

  it("przy opóźnieniu oznacza po 2 sekundach i anuluje po wcześniejszym zamknięciu", async () => {
    vi.useFakeTimers();
    const settle = (ms = 0) =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });
    changePreferences({ markRead: "delayed" });
    renderApp();
    await settle(100);

    fireEvent.click(screen.getByText("Nowa umowa"));
    await settle(100);
    expect(screen.getByText("Treść: Nowa umowa")).toBeInTheDocument();
    expect(change).not.toHaveBeenCalled();

    await settle(1_800);
    expect(change).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "Escape" });
    await settle(1_000);
    expect(change).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("Nowa umowa"));
    await settle(1_000);
    expect(change).not.toHaveBeenCalled();

    // Ręczna zmiana stanu przeczytania przed upływem 2 s anuluje czekający timer
    fireEvent.keyDown(window, { key: "u" });
    await settle();
    expect(change).toHaveBeenCalledTimes(1);
    change.mockClear();

    await settle(1_500);
    expect(change).not.toHaveBeenCalled();

    // Oznaczamy z powrotem jako nieprzeczytane, żeby sprawdzić pełne odliczanie po ponownym otwarciu
    fireEvent.keyDown(window, { key: "u" });
    await settle();
    expect(change).toHaveBeenCalledTimes(1);
    change.mockClear();

    fireEvent.keyDown(window, { key: "Escape" });
    await settle();
    fireEvent.click(screen.getByText("Nowa umowa"));
    await settle(1_900);
    expect(change).not.toHaveBeenCalled();

    await settle(200);
    expect(change).toHaveBeenCalledExactlyOnceWith("box-1", {
      folder: "INBOX",
      uids: [1],
      action: { type: "flags", seen: true },
    });
  });

  it("przy domyślnej odpowiedzi wszystkim klawisz R odpowiada wszystkim", async () => {
    changePreferences({ defaultReply: "all" });
    renderApp();

    fireEvent.click(await screen.findByText("Stare notatki"));
    await screen.findByText("Treść: Stare notatki");
    const toolbar = screen.getByRole("toolbar", { name: "Działania na wiadomości" });
    const replyAll = within(toolbar).getByRole("button", { name: "Odpowiedz wszystkim" });
    const reply = within(toolbar).getByRole("button", { name: "Odpowiedz" });
    expect(replyAll.compareDocumentPosition(reply) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    fireEvent.keyDown(window, { key: "r" });
    const dialog = await screen.findByRole("region", { name: "Re: Stare notatki" });
    expect(within(dialog).getByRole("button", { name: "Usuń adres jan@acme.test" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Usuń adres piotr@acme.test" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Usuń adres kasia@acme.test" })).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Usuń adres anna@acme.test" })).toBeNull();
  });

  it("filtr nieprzeczytanych pyta z jest:nieprzeczytane, łączy się z wyszukiwaniem i znika po zmianie folderu", async () => {
    search
      .mockResolvedValueOnce(page("INBOX", []))
      .mockResolvedValueOnce(page("INBOX", [summary(1, "Faktura nieprzeczytana", false)]));
    renderApp();

    expect(await screen.findByText("Nowa umowa")).toBeInTheDocument();
    const viewMenu = screen.getByRole("button", { name: "Widok listy" });

    fireEvent.pointerDown(viewMenu, { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole("menuitemcheckbox", { name: "Nieprzeczytane" }));
    expect(await screen.findByRole("button", { name: "Widok listy: Nieprzeczytane" })).toBeInTheDocument();
    expect(await screen.findByText("Wszystko przeczytane")).toBeInTheDocument();
    expect(search).toHaveBeenLastCalledWith("box-1", "INBOX", "jest:nieprzeczytane", 1, 50);
    expect(screen.getByRole("status")).toHaveTextContent("Nieprzeczytane: 0 wiadomości");
    expect(screen.getByRole("button", { name: "Pokaż wszystkie" })).toBeInTheDocument();

    const input = screen.getByRole("searchbox", { name: "Szukaj w folderze Odebrane" });
    expect(input).toHaveValue("");
    fireEvent.change(input, { target: { value: "faktura" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(await screen.findByText("Faktura nieprzeczytana")).toBeInTheDocument();
    expect(search).toHaveBeenLastCalledWith("box-1", "INBOX", "jest:nieprzeczytane faktura", 1, 50);
    expect(screen.getByRole("status")).toHaveTextContent("Nieprzeczytane: 1 wiadomość");

    fireEvent.click(screen.getByRole("button", { name: "Archiwum" }));
    expect(await screen.findByRole("button", { name: "Widok listy" })).toBeInTheDocument();
  });

  it("bez okienka czytania chowa pustą kartę i otwiera wiadomość z przyciskiem „Wróć do listy”", async () => {
    changePreferences({ readingPane: "hidden" });
    renderApp();

    expect(await screen.findByText("Nowa umowa")).toBeInTheDocument();
    expect(screen.queryByText("Wybierz wiadomość")).toBeNull();

    const listCard = screen.getByRole("list", { name: "Wiadomości" }).closest(".mr-card");
    expect(listCard).not.toHaveClass("hidden");

    fireEvent.click(screen.getByText("Nowa umowa"));
    expect(await screen.findByText("Treść: Nowa umowa")).toBeInTheDocument();
    expect(listCard).toHaveClass("hidden");

    const back = screen.getByRole("button", { name: "Wróć do listy" });
    expect(back).not.toHaveClass("min-[901px]:hidden");
    fireEvent.click(back);

    expect(await screen.findByRole("list", { name: "Wiadomości" })).toBeVisible();
    expect(listCard).not.toHaveClass("hidden");
    expect(screen.queryByText("Wybierz wiadomość")).toBeNull();
  });
});
