/** „Wszystkie skrzynki”: jedna lista z kilku skrzynek, a działania i odpowiedzi trafiają do właściwej. */
import { ApiError, type AvenClient } from "@aven/client";
import type { BatchRequest, BatchResult, Folder, MailAccount, Me, Message, MessageSummary } from "@aven/contracts";
import { ThemeProvider } from "@monorise-team/ui";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MailApp } from "../src/index.js";
import { changePreferences, readPreferences } from "../src/lib/preferences.js";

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

const account = (id: string, email: string): MailAccount => ({
  id,
  email,
  displayName: null,
  signature: null,
  username: null,
  imap: { host: "imap.acme.test", port: 993, security: "ssl" },
  smtp: { host: "smtp.acme.test", port: 465, security: "ssl" },
  createdAt: "2026-12-01T08:00:00.000Z",
});

const summary = (uid: number, subject: string, day: number): MessageSummary => ({
  uid,
  messageId: `<${subject}@acme.test>`,
  inReplyTo: null,
  references: [],
  subject,
  from: { name: "Jan Kowalski", address: "jan@acme.test" },
  to: [{ name: null, address: "anna@acme.test" }],
  date: `2026-12-${day}T10:00:00.000Z`,
  seen: true,
  flagged: false,
  answered: false,
  draft: false,
  hasAttachments: false,
  preview: null,
  size: 100,
});

let accounts: MailAccount[];
/** Te same UID w obu skrzynkach: tylko razem ze skrzynką wskazują wiadomość. */
let inboxes: Record<string, MessageSummary[]>;
let refused: Set<string>;
const change = vi.fn<AvenClient["mail"]["change"]>();
const search = vi.fn();

function serverChange(id: string, { folder: from, uids, action }: BatchRequest): Promise<BatchResult> {
  if (action.type === "flags" || from !== "INBOX") return Promise.resolve({ moved: null, permanently: false });
  inboxes[id] = inboxes[id]!.filter(({ uid }) => !uids.includes(uid));
  const folder = action.type === "move" ? action.to : action.type === "archive" ? "Archive" : "Trash";
  return Promise.resolve({ moved: { folder, uids: uids.map((uid) => uid + 100) }, permanently: false });
}

const answer = <T,>(id: string, value: () => T): Promise<T> =>
  refused.has(id)
    ? Promise.reject(
        new ApiError(422, { code: "MAIL_AUTH_FAILED", message: "Serwer poczty odrzucił hasło.", details: [] }),
      )
    : Promise.resolve(value());

const folder = (path: string, role: Folder["role"], unread = 0): Folder => ({
  path,
  name: path,
  role,
  unread,
  total: 0,
  delimiter: "/",
});

const page = (messages: MessageSummary[]) => ({
  folder: "INBOX",
  messages,
  total: messages.length,
  page: 1,
  pageSize: 50,
});

async function openMail() {
  const client = {
    session: { me: () => Promise.resolve(anna) },
    accounts: { list: () => Promise.resolve(accounts) },
    mail: {
      folders: (id: string) =>
        answer(id, () => [
          folder("INBOX", "inbox", inboxes[id]!.filter(({ seen }) => !seen).length),
          folder("Archive", "archive"),
          folder("Trash", "trash"),
          folder(id === "box-1" ? "Klienci" : "Faktury", null),
        ]),
      messages: (id: string, path: string) => answer(id, () => page(path === "INBOX" ? inboxes[id]! : [])),
      message: (id: string, _: string, uid: number): Promise<Message> =>
        Promise.resolve({
          ...inboxes[id]!.find((item) => item.uid === uid)!,
          ...{ cc: [], bcc: [], replyTo: [], html: null, text: `Treść z ${id}`, attachments: [] },
        }),
      search,
      change,
    },
  } as unknown as AvenClient;
  render(
    <ThemeProvider>
      <MailApp client={client} platform="web" />
    </ThemeProvider>,
  );
  await screen.findByRole("button", { name: /^(Skrzynka |Wszystkie skrzynki)/ });
}

const listed = () =>
  within(screen.getByRole("list", { name: "Wiadomości" }))
    .queryAllByRole("checkbox")
    .map((item) => item.getAttribute("aria-label")!.slice(9));
const box = (subject: string) => screen.getByRole("checkbox", { name: `Zaznacz: ${subject}` });
const row = (subject: string) => box(subject).parentElement!;
const open = (subject: string) => fireEvent.click(within(row(subject)).getAllByRole("button")[0]!);

async function openAll() {
  changePreferences({ allMailboxes: true });
  await openMail();
  await waitFor(() => expect(listed()).toEqual(["Umowa", "Oferta", "Faktura", "Urlop"]));
}

beforeEach(() => {
  window.location.hash = "";
  window.localStorage.clear();
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  accounts = [account("box-1", "anna@acme.test"), account("box-2", "biuro@acme.test")];
  inboxes = {
    "box-1": [summary(2, "Oferta", 20), summary(1, "Urlop", 10)],
    "box-2": [{ ...summary(2, "Umowa", 22), seen: false }, summary(1, "Faktura", 15)],
  };
  refused = new Set();
  change.mockReset().mockImplementation(serverChange);
  search.mockReset().mockImplementation((id: string) => Promise.resolve(page([inboxes[id]![0]!])));
});

describe("Wszystkie skrzynki", () => {
  it("wybór z menu łączy Odebrane, a wybór skrzynki wraca do jej folderów i zostaje na następny raz", async () => {
    await openMail();
    await waitFor(() => expect(listed()).toEqual(["Oferta", "Urlop"]));
    fireEvent.pointerDown(screen.getByRole("button", { name: "Skrzynka anna@acme.test" }), { button: 0 });
    fireEvent.click(await screen.findByRole("menuitemcheckbox", { name: "Wszystkie skrzynki" }));
    await waitFor(() => expect(listed()).toEqual(["Umowa", "Oferta", "Faktura", "Urlop"]));
    expect(readPreferences().allMailboxes).toBe(true);
    expect(within(row("Umowa")).getByText("biuro")).toHaveTextContent("Skrzynka: biuro");
    expect(within(row("Oferta")).getByText("anna")).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe("(1) AvenMail"));

    const nav = screen.getByRole("navigation", { name: "Skrzynki" });
    expect(within(nav).queryByText("Archiwum")).toBeNull();
    fireEvent.click(within(nav).getByRole("button", { name: /biuro@acme\.test/ }));
    await waitFor(() => expect(listed()).toEqual(["Umowa", "Faktura"]));
    expect(await screen.findByRole("button", { name: "Faktury" })).toBeInTheDocument();
    expect(readPreferences().allMailboxes).toBe(false);
  });

  it("przy jednej skrzynce nie ma wspólnej listy", async () => {
    accounts = accounts.slice(0, 1);
    changePreferences({ allMailboxes: true });
    await openMail();
    await waitFor(() => expect(listed()).toEqual(["Oferta", "Urlop"]));
    fireEvent.pointerDown(screen.getByRole("button", { name: "Skrzynka anna@acme.test" }), { button: 0 });
    expect(await screen.findByRole("menuitemcheckbox", { name: "anna@acme.test" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitemcheckbox", { name: "Wszystkie skrzynki" })).toBeNull();
  });

  it("otwiera wiadomość z jej skrzynki, oznacza ją tam jako przeczytaną i odpowiada z jej adresu", async () => {
    await openAll();
    open("Umowa");
    expect(await screen.findByText("Treść z box-2")).toBeInTheDocument();
    await waitFor(() =>
      expect(change).toHaveBeenCalledWith("box-2", {
        folder: "INBOX",
        uids: [2],
        action: { type: "flags", seen: true },
      }),
    );
    expect(listed()).toHaveLength(4);
    fireEvent.keyDown(window, { key: "r" });
    await screen.findByRole("region", { name: "Re: Umowa" });
    fireEvent.click(screen.getByRole("button", { name: "Otwórz w oknie" }));
    expect(await screen.findByText("Od: biuro@acme.test")).toBeInTheDocument();
  });

  it("jedno działanie zmienia kilka skrzynek, a „Cofnij” dotyczy tej, którą nazywa", async () => {
    await openAll();
    fireEvent.click(box("Umowa"));
    fireEvent.click(box("Oferta"));
    // Foldery obu skrzynek są różne, więc nie ma dokąd przenieść wszystkich naraz
    expect(screen.queryByRole("button", { name: "Przenieś zaznaczone do folderu" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Archiwizuj zaznaczone" }));
    await waitFor(() => expect(listed()).toEqual(["Faktura", "Urlop"]));
    expect(change.mock.calls).toEqual([
      ["box-2", { folder: "INBOX", uids: [2], action: { type: "archive" } }],
      ["box-1", { folder: "INBOX", uids: [2], action: { type: "archive" } }],
    ]);
    expect(await screen.findAllByRole("button", { name: "Cofnij" })).toHaveLength(2);
    // Raz w pasku bocznym i raz w komunikacie
    expect(screen.getAllByText("biuro@acme.test")).toHaveLength(2);
  });

  it("wiadomości z jednej skrzynki można przenieść do jej folderu", async () => {
    await openAll();
    fireEvent.click(box("Umowa"));
    fireEvent.click(box("Faktura"));
    fireEvent.keyDown(window, { key: "v" });
    expect(screen.queryByRole("menuitem", { name: "Klienci" })).toBeNull();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Faktury" }));
    await waitFor(() => expect(listed()).toEqual(["Oferta", "Urlop"]));
    expect(change).toHaveBeenLastCalledWith("box-2", {
      folder: "INBOX",
      uids: [2, 1],
      action: { type: "move", to: "Faktury" },
    });
  });

  it("po błędzie w jednej skrzynce jej wiadomości wracają na listę", async () => {
    await openAll();
    change.mockImplementation((id, request) =>
      id === "box-1" ? Promise.reject(new Error("serwer")) : serverChange(id, request),
    );
    fireEvent.click(box("Umowa"));
    fireEvent.click(box("Oferta"));
    fireEvent.keyDown(window, { key: "#" });
    expect(await screen.findByText("Nie udało się zmienić wiadomości w skrzynce anna@acme.test")).toBeInTheDocument();
    await waitFor(() => expect(listed()).toEqual(["Oferta", "Faktura", "Urlop"]));
  });

  it("skrzynka z odrzuconym hasłem nie zasłania pozostałych i wraca po odświeżeniu", async () => {
    refused.add("box-2");
    changePreferences({ allMailboxes: true });
    await openMail();
    await waitFor(() => expect(listed()).toEqual(["Oferta", "Urlop"]), { timeout: 4_000 });
    expect(screen.getByText(/^Bez wiadomości ze skrzynki biuro@acme\.test\./)).toBeInTheDocument();

    refused.clear();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Odśwież" }));
      await Promise.resolve();
    });
    await waitFor(() => expect(listed()).toEqual(["Umowa", "Oferta", "Faktura", "Urlop"]));
    expect(screen.queryByText(/^Bez wiadomości ze skrzynki/)).toBeNull();
  });

  it("szuka we wszystkich skrzynkach", async () => {
    await openAll();
    const input = screen.getByRole("searchbox");
    expect(input).toHaveAttribute("placeholder", "Szukaj we wszystkich skrzynkach");
    fireEvent.change(input, { target: { value: "umowa" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(listed()).toEqual(["Umowa", "Oferta"]));
    expect(search.mock.calls.map(([id, path, query]) => [id, path, query])).toEqual([
      ["box-1", "INBOX", "umowa"],
      ["box-2", "INBOX", "umowa"],
    ]);
  });
});
