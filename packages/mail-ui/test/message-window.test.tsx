/** Wiadomość w osobnym oknie: adres, otwieranie, zakres działań i zmiany między oknami. */
import { ApiError, type AvenClient } from "@aven/client";
import type { Folder, MailAccount, Me, Message, MessagePage, MessageSummary } from "@aven/contracts";
import { ThemeProvider } from "@monorise-team/ui";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MailApp } from "../src/index.js";
import type { Platform } from "../src/lib/context.js";
import { messageWindowHash, parseMessageWindow } from "../src/lib/message-window.js";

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

const box = (id: string, email: string): MailAccount => ({
  id,
  email,
  displayName: null,
  signature: null,
  username: null,
  imap: { host: "imap.acme.test", port: 993, security: "ssl" },
  smtp: { host: "smtp.acme.test", port: 465, security: "ssl" },
  createdAt: "2026-12-01T08:00:00.000Z",
});

const folders: Folder[] = [
  { path: "INBOX", name: "INBOX", role: "inbox", unread: 1, total: 2, delimiter: "/" },
  { path: "Archive", name: "Archive", role: "archive", unread: 0, total: 0, delimiter: "/" },
];

const summary = (uid: number, subject: string): MessageSummary => ({
  uid,
  messageId: `<${uid}@acme.test>`,
  inReplyTo: null,
  references: [],
  subject,
  from: { name: "Jan Kowalski", address: "jan@acme.test" },
  to: [{ name: "Anna Nowak", address: "anna@acme.test" }],
  date: "2026-12-20T10:00:00.000Z",
  seen: true,
  flagged: false,
  answered: false,
  draft: false,
  hasAttachments: false,
  preview: `Podgląd: ${subject}`,
  size: 100,
});

const inbox = [summary(1, "Umowa najmu"), summary(2, "Obiad w piątek")];
const page = (messages: MessageSummary[]): MessagePage => ({
  folder: "INBOX",
  messages,
  total: messages.length,
  page: 1,
  pageSize: 50,
});

const me = vi.fn<AvenClient["session"]["me"]>();
const signOut = vi.fn<AvenClient["session"]["signOut"]>();
const list = vi.fn<AvenClient["mail"]["messages"]>();
const message = vi.fn<AvenClient["mail"]["message"]>();
const change = vi.fn<AvenClient["mail"]["change"]>();
const open = vi.fn<typeof window.open>();

/** Kanał między oknami; jak w przeglądarce nadawca nie dostaje własnej wiadomości. */
class FakeChannel {
  static all: FakeChannel[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  constructor() {
    FakeChannel.all.push(this);
  }
  postMessage = vi.fn((data: unknown) => {
    for (const other of FakeChannel.all) if (other !== this) other.onmessage?.({ data });
  });
  close() {
    FakeChannel.all = FakeChannel.all.filter((other) => other !== this);
  }
}

function renderApp(platform: Platform = "web") {
  const client = {
    session: { me, signOut },
    accounts: { list: () => Promise.resolve([box("box-1", "anna@acme.test"), box("box-2", "biuro@acme.test")]) },
    mail: {
      folders: () => Promise.resolve(folders),
      messages: list,
      message,
      change,
      contacts: () => Promise.resolve([]),
    },
  } as unknown as AvenClient;
  return render(
    <ThemeProvider>
      <MailApp client={client} platform={platform} />
    </ThemeProvider>,
  );
}

const openMenu = async (name: string) => {
  fireEvent.pointerDown(await screen.findByRole("button", { name }), {
    button: 0,
    ctrlKey: false,
    pointerType: "mouse",
  });
  return screen.findByRole("menu");
};

const WINDOW = messageWindowHash({ accountId: "box-2", folder: "INBOX", uid: 1 });

beforeEach(() => {
  window.location.hash = "";
  window.localStorage.clear();
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("BroadcastChannel", FakeChannel);
  vi.stubGlobal("open", open);
  FakeChannel.all = [];
  open.mockReset().mockReturnValue({ focus: vi.fn() } as unknown as Window);
  me.mockReset().mockResolvedValue(anna);
  signOut.mockReset();
  list.mockReset().mockResolvedValue(page(inbox));
  message.mockReset().mockImplementation((_, __, uid) =>
    Promise.resolve({
      ...inbox.find((item) => item.uid === uid)!,
      cc: [],
      bcc: [],
      replyTo: [],
      html: null,
      text: "Treść",
      attachments: [],
    } as Message),
  );
  change.mockReset().mockResolvedValue({ moved: { folder: "Archive", uids: [7] }, permanently: false });
});

afterEach(() => {
  window.location.hash = "";
  vi.unstubAllGlobals();
});

describe("adres osobnego okna", () => {
  it("wraca do tej samej wiadomości, także z folderu z ukośnikiem i polskimi znakami", () => {
    const target = { accountId: "box-1", folder: "Klienci/Łódź 50%", uid: 42 };
    const hash = messageWindowHash(target);
    expect(hash).toBe("#wiadomosc/box-1/42/Klienci%2F%C5%81%C3%B3d%C5%BA%2050%25");
    expect(parseMessageWindow(hash)).toEqual(target);
  });

  it.each(["", "#poczta", "#wiadomosc/", "#wiadomosc/box-1/0/INBOX", "#wiadomosc/box-1/x/INBOX", "#wiadomosc/a/1/%E0"])(
    "zwykły albo uszkodzony adres „%s” otwiera pocztę",
    (hash) => expect(parseMessageWindow(hash)).toBeNull(),
  );
});

describe("otwieranie z poczty", () => {
  it("otwiera wiadomość z menu czytnika, bez tematu i adresu e-mail w adresie okna", async () => {
    renderApp();
    fireEvent.click(await screen.findByText("Umowa najmu"));
    await screen.findByRole("heading", { name: "Umowa najmu" });
    await openMenu("Więcej działań");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Otwórz w osobnym oknie" }));

    const hash = messageWindowHash({ accountId: "box-1", folder: "INBOX", uid: 1 });
    expect(open).toHaveBeenCalledExactlyOnceWith(`/${hash}`, `avenmail${hash}`, expect.stringContaining("popup"));
  });

  it("mówi, że przeglądarka zablokowała okno", async () => {
    open.mockReturnValue(null);
    renderApp();
    fireEvent.contextMenu(await screen.findByText("Obiad w piątek"));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Otwórz w osobnym oknie" }));
    expect(await screen.findByText("Przeglądarka zablokowała nowe okno")).toBeInTheDocument();
  });

  it("nie proponuje okna w aplikacji na komputer", async () => {
    renderApp("desktop");
    fireEvent.contextMenu(await screen.findByText("Obiad w piątek"));
    expect(await screen.findByRole("menuitem", { name: /^Odpowiedz wszystkim/ })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Otwórz w osobnym oknie" })).not.toBeInTheDocument();
  });
});

describe("samo okno", () => {
  beforeEach(() => {
    window.location.hash = WINDOW;
  });

  it("pokazuje tylko wiadomość z właściwej skrzynki i jej temat w tytule", async () => {
    renderApp();
    expect(await screen.findByRole("heading", { name: "Umowa najmu" })).toBeInTheDocument();
    expect(message).toHaveBeenCalledWith("box-2", "INBOX", 1);
    expect(document.title).toBe("Umowa najmu");
    expect(screen.queryByRole("button", { name: /^Napisz/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Obiad w piątek")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Wróć do listy" })).not.toBeInTheDocument();
    await openMenu("Więcej działań");
    expect(screen.queryByRole("menuitem", { name: "Otwórz w osobnym oknie" })).not.toBeInTheDocument();
  });

  it("ma skróty do tej wiadomości, a nie do listy i folderów", async () => {
    renderApp();
    await screen.findByRole("heading", { name: "Umowa najmu" });
    for (const key of ["j", "Escape", "n", "/"]) fireEvent.keyDown(document.body, { key });
    fireEvent.keyDown(document.body, { key: "g" });
    fireEvent.keyDown(document.body, { key: "o" });
    expect(screen.getByRole("heading", { name: "Umowa najmu" })).toBeInTheDocument();
    expect(window.location.hash).toBe(WINDOW);

    fireEvent.keyDown(document.body, { key: "e" });
    expect(await screen.findByText("Tej wiadomości już tu nie ma")).toBeInTheDocument();
    expect(change).toHaveBeenCalledWith("box-2", { folder: "INBOX", uids: [1], action: { type: "archive" } });
    expect(await screen.findByRole("button", { name: "Cofnij" })).toBeInTheDocument();
  });

  it("nie szuka tej wiadomości w innej skrzynce", async () => {
    window.location.hash = messageWindowHash({ accountId: "box-9", folder: "INBOX", uid: 1 });
    renderApp();
    expect(await screen.findByText("Nie można otworzyć wiadomości")).toBeInTheDocument();
    expect(message).not.toHaveBeenCalled();
  });
});

describe("zmiany między oknami", () => {
  const other = () => new FakeChannel();

  it("mówi innym oknom o zmianie i odświeża pocztę po zmianie w innym", async () => {
    window.location.hash = WINDOW;
    renderApp();
    await screen.findByRole("heading", { name: "Umowa najmu" });
    const main = other();
    const heard = vi.fn();
    main.onmessage = ({ data }) => heard(data);

    fireEvent.click(screen.getByRole("button", { name: "Oznacz gwiazdką" }));
    await waitFor(() => expect(heard).toHaveBeenCalledWith({ type: "mail", accountId: "box-2" }));

    message.mockRejectedValue(new ApiError(404, { code: "NOT_FOUND", message: "Nie ma", details: [] }));
    act(() => main.postMessage({ type: "mail", accountId: "box-1" }));
    expect(screen.getByRole("heading", { name: "Umowa najmu" })).toBeInTheDocument();
    act(() => main.postMessage({ type: "mail", accountId: "box-2" }));
    expect(await screen.findByText("Tej wiadomości już tu nie ma")).toBeInTheDocument();
  });

  it("po wylogowaniu w innym oknie zabiera pocztę z ekranu", async () => {
    window.location.hash = WINDOW;
    renderApp();
    await screen.findByRole("heading", { name: "Umowa najmu" });
    me.mockRejectedValue(new ApiError(401, { code: "UNAUTHENTICATED", message: "Brak sesji", details: [] }));
    act(() => other().postMessage({ type: "signed-out" }));
    expect(await screen.findByRole("button", { name: /Zaloguj się/ })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Umowa najmu" })).not.toBeInTheDocument();
  });
});
