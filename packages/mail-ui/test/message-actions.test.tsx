/** Zaznaczanie wielu wiadomości, menu pod prawym przyciskiem, przenoszenie i cofanie. */
import type { AvenClient } from "@aven/client";
import type { BatchRequest, BatchResult, Folder, MailAccount, Me, Message, MessageSummary } from "@aven/contracts";
import { ThemeProvider } from "@monorise-team/ui";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

const folder = (path: string, role: Folder["role"]): Folder => ({
  path,
  name: path,
  role,
  unread: 0,
  total: 0,
  delimiter: "/",
});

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
  preview: null,
  size: 100,
});

const message = (uid: number, subject: string): Message => ({
  ...summary(uid, subject),
  cc: [],
  bcc: [],
  replyTo: [],
  inReplyTo: null,
  references: [],
  html: null,
  text: `Treść: ${subject}`,
  attachments: [],
});

const SUBJECTS = ["Oferta", "Faktura", "Umowa", "Urlop"];

/** Skrzynka na serwerze: działania naprawdę zabierają z niej wiadomości. */
let mailbox: Record<string, MessageSummary[]>;
const change = vi.fn<AvenClient["mail"]["change"]>();

function serverChange(_: string, { folder: from, uids, action }: BatchRequest): Promise<BatchResult> {
  if (action.type === "flags") return Promise.resolve({ moved: null, permanently: false });
  const taken = mailbox[from]!.filter(({ uid }) => uids.includes(uid));
  mailbox[from] = mailbox[from]!.filter(({ uid }) => !uids.includes(uid));
  const to =
    action.type === "move" ? action.to : action.type === "archive" ? "Archive" : from === "Trash" ? null : "Trash";
  if (!to) return Promise.resolve({ moved: null, permanently: true });
  const moved = taken.map((item) => ({ ...item, uid: item.uid + 100 }));
  mailbox[to] = [...moved, ...(mailbox[to] ?? [])];
  return Promise.resolve({ moved: { folder: to, uids: moved.map(({ uid }) => uid) }, permanently: false });
}

beforeEach(() => {
  window.location.hash = "";
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  mailbox = {
    INBOX: SUBJECTS.map((subject, index) => summary(4 - index, subject)),
    Trash: [summary(50, "Stara oferta")],
  };
  change.mockReset().mockImplementation(serverChange);
});

async function openMail() {
  const client = {
    session: { me: () => Promise.resolve(anna) },
    accounts: { list: () => Promise.resolve([account]) },
    mail: {
      folders: () =>
        Promise.resolve([
          folder("INBOX", "inbox"),
          folder("Archive", "archive"),
          folder("Spam", "junk"),
          folder("Trash", "trash"),
          folder("Klienci", null),
        ]),
      messages: (_: string, path: string) =>
        Promise.resolve({
          folder: path,
          messages: mailbox[path] ?? [],
          total: mailbox[path]?.length ?? 0,
          page: 1,
          pageSize: 50,
        }),
      message: (_: string, path: string, uid: number) =>
        Promise.resolve(message(uid, mailbox[path]!.find((item) => item.uid === uid)!.subject)),
      change,
    },
  } as unknown as AvenClient;
  render(
    <ThemeProvider>
      <MailApp client={client} platform="web" />
    </ThemeProvider>,
  );
  await screen.findByRole("checkbox", { name: "Zaznacz: Oferta" });
  await screen.findByRole("button", { name: "Klienci" });
}

const box = (subject: string) => screen.getByRole("checkbox", { name: `Zaznacz: ${subject}` });
const row = (subject: string) => within(box(subject).parentElement!).getAllByRole("button")[0]!;
const listed = () => screen.getAllByRole("checkbox").map((item) => item.getAttribute("aria-label")!.slice(9));
const checked = () => SUBJECTS.filter((subject) => box(subject).getAttribute("aria-checked") === "true");
const lastRequest = () => change.mock.lastCall![1];

describe("działania na wielu wiadomościach", () => {
  it("zaznacza klawiszami i myszą, a Escape odznacza", async () => {
    await openMail();
    fireEvent.click(box("Oferta"));
    fireEvent.click(row("Umowa"), { shiftKey: true });
    expect(checked()).toEqual(["Oferta", "Faktura", "Umowa"]);
    expect(screen.getByText("Zaznaczone: 3")).toBeInTheDocument();
    fireEvent.click(row("Faktura"), { metaKey: true });
    expect(checked()).toEqual(["Oferta", "Umowa"]);

    fireEvent.keyDown(window, { key: "a", ctrlKey: true });
    expect(checked()).toEqual(SUBJECTS);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(checked()).toEqual([]);
  });

  it("archiwizuje zaznaczone od razu i pozwala to cofnąć", async () => {
    await openMail();
    fireEvent.click(box("Oferta"));
    fireEvent.click(box("Umowa"));
    fireEvent.keyDown(window, { key: "e" });
    await waitFor(() => expect(listed()).toEqual(["Faktura", "Urlop"]));
    expect(lastRequest()).toEqual({ folder: "INBOX", uids: [4, 2], action: { type: "archive" } });

    expect(await screen.findByText("Przeniesiono 2 wiadomości do folderu „Archiwum”")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cofnij" }));
    await waitFor(() => expect(listed()).toHaveLength(4));
    expect(lastRequest()).toEqual({ folder: "Archive", uids: [104, 102], action: { type: "move", to: "INBOX" } });
  });

  it("po błędzie serwera przywraca listę i mówi o tym", async () => {
    change.mockRejectedValue(new Error("brak połączenia"));
    await openMail();
    fireEvent.click(box("Faktura"));
    fireEvent.click(screen.getByRole("button", { name: "Usuń zaznaczone" }));
    expect(await screen.findByText("Nie udało się zmienić wiadomości")).toBeInTheDocument();
    expect(listed()).toEqual(SUBJECTS);
  });

  it("menu pod prawym przyciskiem działa na klikniętej wiadomości, a na zaznaczonej na wszystkich", async () => {
    await openMail();
    fireEvent.contextMenu(row("Urlop"));
    expect(screen.getByRole("menuitem", { name: /^Odpowiedz\s*R$/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: /Oznacz gwiazdką/ }));
    await waitFor(() =>
      expect(lastRequest()).toEqual({ folder: "INBOX", uids: [1], action: { type: "flags", flagged: true } }),
    );

    fireEvent.click(box("Oferta"));
    fireEvent.click(box("Faktura"));
    fireEvent.contextMenu(row("Faktura"));
    expect(screen.queryByRole("menuitem", { name: /^Odpowiedz/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: /Oznacz jako spam/ }));
    await waitFor(() => expect(listed()).toEqual(["Umowa", "Urlop"]));
    expect(lastRequest()).toEqual({ folder: "INBOX", uids: [4, 3], action: { type: "move", to: "Spam" } });
  });

  it("z Kosza usuwa na stałe dopiero po potwierdzeniu", async () => {
    await openMail();
    fireEvent.click(screen.getByRole("button", { name: "Kosz" }));
    fireEvent.click(await screen.findByText("Stara oferta"));
    await screen.findByText("Treść: Stara oferta");
    fireEvent.keyDown(window, { key: "Delete" });
    const question = await screen.findByRole("dialog");
    expect(change).not.toHaveBeenCalled();
    fireEvent.click(within(question).getByRole("button", { name: "Usuń na stałe" }));
    expect(await screen.findByText("Usunięto wiadomość na stałe")).toBeInTheDocument();
    expect(lastRequest()).toEqual({ folder: "Trash", uids: [50], action: { type: "delete" } });
    expect(await screen.findByText("Wybierz wiadomość")).toBeInTheDocument();
  });

  it("J po zarchiwizowaniu otwiera wiadomość, która zajęła miejsce tamtej", async () => {
    await openMail();
    fireEvent.click(row("Faktura"));
    await screen.findByText("Treść: Faktura");
    fireEvent.click(screen.getByRole("button", { name: "Archiwizuj" }));
    await waitFor(() => expect(listed()).toEqual(["Oferta", "Umowa", "Urlop"]));
    fireEvent.keyDown(window, { key: "j" });
    expect(await screen.findByText("Treść: Umowa")).toBeInTheDocument();
  });

  it("przenosi wiadomości upuszczone na folder", async () => {
    await openMail();
    const data = new Map<string, string>();
    const dataTransfer = {
      setData: (type: string, value: string) => data.set(type, value),
      getData: (type: string) => data.get(type) ?? "",
      setDragImage: vi.fn(),
      get types() {
        return [...data.keys()];
      },
    };
    const target = screen.getByRole("button", { name: "Klienci" });
    fireEvent.dragStart(box("Umowa").parentElement!, { dataTransfer });
    expect(fireEvent.dragOver(target, { dataTransfer })).toBe(false);
    expect(fireEvent.dragOver(screen.getByRole("button", { name: "Odebrane" }), { dataTransfer })).toBe(true);
    fireEvent.drop(target, { dataTransfer });
    await waitFor(() => expect(listed()).toEqual(["Oferta", "Faktura", "Urlop"]));
    expect(lastRequest()).toEqual({ folder: "INBOX", uids: [2], action: { type: "move", to: "Klienci" } });
  });
});
