/** Wysyłanie z „Cofnij”: czekanie, powrót do okna pisania i wylogowanie w trakcie. */
import { ApiError, type AvenClient } from "@aven/client";
import type {
  BatchRequest,
  BatchResult,
  DraftResult,
  Folder,
  MailAccount,
  Me,
  Message,
  MessageSummary,
} from "@aven/contracts";
import { ThemeProvider } from "@monorise-team/ui";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MailApp } from "../src/index.js";
import { changePreferences, DEFAULT_PREFERENCES } from "../src/lib/preferences.js";
import { writeContent } from "./editor.js";

const anna: Me = {
  account: { id: "acc-1", email: "anna@acme.test" },
  employee: { id: "emp-1", firstName: "Anna", lastName: "Nowak", fullName: "Anna Nowak", jobTitle: null },
  organization: { id: "org-1", name: "Acme" },
  capabilities: { hasProductAccess: true, readMail: true, sendMail: true, manageMailboxes: true },
  apps: { products: ["avenmail"], portal: false },
  support: null,
};

const send = vi.fn<AvenClient["mail"]["send"]>();
const saveDraft = vi.fn<AvenClient["mail"]["saveDraft"]>();
const change = vi.fn<AvenClient["mail"]["change"]>();
const signOut = vi.fn(async () => null);

/** Fałszywe zegary zatrzymują też czekanie Testing Library, więc między krokami oddajemy głos obietnicom. */
const settle = (ms = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

async function openApp() {
  const client = {
    session: { me: async () => anna, signOut },
    accounts: { list: async () => [{ id: "box-1", email: "anna@acme.test", displayName: null }] as MailAccount[] },
    mail: {
      folders: async () => [
        { path: "INBOX", name: "INBOX", role: "inbox", total: 0, unread: 0, delimiter: "/" },
        { path: "Drafts", name: "Drafts", role: "drafts", total: 0, unread: 0, delimiter: "/" },
      ],
      messages: async (_: string, folder: string) => ({ folder, messages: [], total: 0, page: 1, pageSize: 50 }),
      send,
      saveDraft,
    },
  } as unknown as AvenClient;
  render(
    <ThemeProvider>
      <MailApp client={client} platform="web" />
    </ThemeProvider>,
  );
  await settle(100);
}

async function writeAndSend(subject: string) {
  fireEvent.click(screen.getByRole("button", { name: "Napisz" }));
  fireEvent.change(screen.getByLabelText("Do"), { target: { value: "jan@acme.test" } });
  fireEvent.change(screen.getByLabelText("Temat"), { target: { value: subject } });
  fireEvent.click(screen.getByRole("button", { name: "Wyślij" }));
  await settle();
}

beforeEach(() => {
  vi.useFakeTimers();
  window.location.hash = "";
  window.localStorage.clear();
  changePreferences(DEFAULT_PREFERENCES);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  send.mockReset().mockResolvedValue({ messageId: "<1@acme.test>", savedToSent: true });
  saveDraft.mockReset().mockResolvedValue({ folder: "Drafts", uid: 7, attachments: [] } satisfies DraftResult);
  change.mockReset();
  signOut.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  window.localStorage.clear();
  changePreferences(DEFAULT_PREFERENCES);
});

describe("wysyłanie z możliwością cofnięcia", () => {
  it("wysyła po 5 sekundach, a do tego czasu trzyma wiadomość w wersjach roboczych", async () => {
    await openApp();
    await writeAndSend("Oferta");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(saveDraft).toHaveBeenCalledTimes(1);
    await settle(4_500);
    expect(send).not.toHaveBeenCalled();
    const leaving = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(true);

    await settle(1_000);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![1]).toMatchObject({ subject: "Oferta", draft: { folder: "Drafts", uid: 7 } });
    expect(screen.getAllByText("Wysłano").length).toBeGreaterThan(0);
  });

  it("Cofnij oddaje tę samą wiadomość do okna pisania i nic nie wysyła", async () => {
    await openApp();
    await writeAndSend("Oferta");
    fireEvent.click(screen.getByRole("button", { name: "Cofnij" }));
    await settle();
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByLabelText("Temat")).toHaveValue("Oferta");
    expect(within(dialog).getByRole("button", { name: "Usuń adres jan@acme.test" })).toBeInTheDocument();
    await settle(30_000);
    expect(send).not.toHaveBeenCalled();
  });

  it("odrzucona przez serwer wraca z powodem, a niezapisana treść zapisuje się przy zamknięciu", async () => {
    saveDraft.mockRejectedValueOnce(new Error("offline"));
    send.mockRejectedValueOnce(new ApiError(502, { code: "MAIL_REJECTED", message: "Odrzucona", details: [] }));
    await openApp();
    await writeAndSend("Oferta");
    await settle(5_500);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Serwer poczty odrzucił wiadomość.");
    expect(within(dialog).getByLabelText("Temat")).toHaveValue("Oferta");

    fireEvent.keyDown(dialog, { key: "Escape" });
    await settle();
    expect(saveDraft).toHaveBeenCalledTimes(2);
    expect(saveDraft.mock.calls[1]![1]).toMatchObject({ subject: "Oferta" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("bez czekania wysyła od razu", async () => {
    changePreferences({ undoSeconds: 0 });
    await openApp();
    await writeAndSend("Pilne");
    expect(send).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Cofnij" })).toBeNull();
  });

  it("wylogowanie najpierw wysyła czekającą wiadomość, a po błędzie zostawia osobę zalogowaną", async () => {
    await openApp();
    send.mockRejectedValueOnce(new ApiError(502, { code: "MAIL_REJECTED", message: "Odrzucona", details: [] }));
    await writeAndSend("Oferta");
    fireEvent.click(screen.getByRole("button", { name: "Wyloguj" }));
    await settle();
    expect(send).toHaveBeenCalledTimes(1);
    expect(signOut).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Wyślij" }));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Wyloguj" }));
    await settle();
    expect(send).toHaveBeenCalledTimes(2);
    expect(signOut).toHaveBeenCalledTimes(1);
  });
});

describe("Wyślij i archiwizuj", () => {
  const folder = (path: string, role: Folder["role"]): Folder => ({
    path,
    name: path,
    role,
    total: 0,
    unread: 0,
    delimiter: "/",
  });

  const makeSummary = (uid: number, overrides: Partial<MessageSummary> = {}): MessageSummary => ({
    uid,
    messageId: `<${uid}@acme.test>`,
    inReplyTo: null,
    references: [],
    subject: `Temat ${uid}`,
    from: { name: "Jan Kowalski", address: "jan@acme.test" },
    to: [{ name: "Anna Nowak", address: "anna@acme.test" }],
    date: `2026-12-20T10:${String(uid).padStart(2, "0")}:00.000Z`,
    seen: true,
    flagged: false,
    answered: false,
    draft: false,
    hasAttachments: false,
    preview: `Podgląd ${uid}`,
    size: 100,
    ...overrides,
  });

  const makeMessage = (item: MessageSummary): Message => ({
    ...item,
    cc: [],
    bcc: [],
    replyTo: [],
    html: null,
    text: `Treść ${item.uid}`,
    attachments: [],
  });

  async function openThreadApp() {
    const first = makeSummary(1, {
      subject: "Dostawa",
      messageId: "<1@acme.test>",
      date: "2026-12-20T10:01:00.000Z",
    });
    const latest = makeSummary(3, {
      subject: "Re: Dostawa",
      messageId: "<3@acme.test>",
      inReplyTo: "<1@acme.test>",
      references: ["<1@acme.test>"],
      date: "2026-12-20T10:03:00.000Z",
    });
    const archived = makeSummary(20, { subject: "Stara sprawa" });
    const sentMsg = makeSummary(30, {
      subject: "Wysłane pismo",
      from: { name: "Anna Nowak", address: "anna@acme.test" },
      to: [{ name: "Jan Kowalski", address: "jan@acme.test" }],
    });
    const draftMsg = makeSummary(40, { subject: "Szkic", draft: true });

    const mailbox: Record<string, MessageSummary[]> = {
      INBOX: [latest, first],
      Archive: [archived],
      Sent: [sentMsg],
      Drafts: [draftMsg],
    };

    change.mockImplementation((_: string, { folder: from, uids, action }: BatchRequest): Promise<BatchResult> => {
      if (action.type === "flags") return Promise.resolve({ moved: null, permanently: false });
      const taken = (mailbox[from] ?? []).filter(({ uid }) => uids.includes(uid));
      mailbox[from] = (mailbox[from] ?? []).filter(({ uid }) => !uids.includes(uid));
      const to = action.type === "archive" ? "Archive" : action.type === "move" ? action.to : "Trash";
      const moved = taken.map((item) => ({ ...item, uid: item.uid + 100 }));
      mailbox[to] = [...moved, ...(mailbox[to] ?? [])];
      return Promise.resolve({ moved: { folder: to, uids: moved.map(({ uid }) => uid) }, permanently: false });
    });

    const client = {
      session: { me: async () => anna, signOut },
      accounts: { list: async () => [{ id: "box-1", email: "anna@acme.test", displayName: null }] as MailAccount[] },
      mail: {
        folders: async () => [
          folder("INBOX", "inbox"),
          folder("Sent", "sent"),
          folder("Drafts", "drafts"),
          folder("Archive", "archive"),
        ],
        messages: async (_: string, path: string) => ({
          folder: path,
          messages: mailbox[path] ?? [],
          total: mailbox[path]?.length ?? 0,
          page: 1,
          pageSize: 50,
        }),
        message: async (_: string, path: string, uid: number) => {
          const found = (mailbox[path] ?? []).find((item) => item.uid === uid);
          if (!found) throw new Error("Brak");
          return makeMessage(found);
        },
        thread: async () => [
          { ...first, folder: "INBOX" },
          { ...latest, folder: "INBOX" },
        ],
        contacts: async () => [],
        send,
        saveDraft,
        change,
      },
    } as unknown as AvenClient;

    render(
      <ThemeProvider>
        <MailApp client={client} platform="web" />
      </ThemeProvider>,
    );
    await settle(150);
  }

  async function openInboxReply() {
    fireEvent.click(screen.getByText("Re: Dostawa"));
    await settle(100);
    fireEvent.click(screen.getByRole("button", { name: "Odpowiedz" }));
    await settle(100);
    return screen.getByRole("dialog");
  }

  it("archiwizuje wszystkie wiadomości rozmowy po wysłaniu, pokazuje jeden komunikat i pozwala cofnąć przeniesienie", async () => {
    changePreferences({ undoSeconds: 0 });
    await openThreadApp();
    const dialog = await openInboxReply();
    writeContent(within(dialog).getByLabelText("Treść"), "<p>Dzięki, gotowe.</p>");
    fireEvent.click(within(dialog).getByRole("button", { name: "Wyślij i archiwizuj" }));
    await settle(100);

    expect(send).toHaveBeenCalledTimes(1);
    expect(change).toHaveBeenCalledWith("box-1", {
      folder: "INBOX",
      uids: [3, 1],
      action: { type: "archive" },
    });
    expect(screen.getByText("Wysłano i zarchiwizowano")).toBeInTheDocument();
    expect(screen.queryByText("Wysłano")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Cofnij" }));
    await settle(100);
    expect(change).toHaveBeenLastCalledWith("box-1", {
      folder: "Archive",
      uids: [103, 101],
      action: { type: "move", to: "INBOX" },
    });
  });

  it("obsługuje skrót Ctrl + Shift + Enter", async () => {
    changePreferences({ undoSeconds: 0 });
    await openThreadApp();
    const dialog = await openInboxReply();
    const editor = within(dialog).getByLabelText("Treść");
    writeContent(editor, "<p>Gotowe</p>");
    fireEvent.keyDown(editor, { key: "Enter", ctrlKey: true, shiftKey: true });
    await settle(100);

    expect(send).toHaveBeenCalledTimes(1);
    expect(change).toHaveBeenCalledWith("box-1", {
      folder: "INBOX",
      uids: [3, 1],
      action: { type: "archive" },
    });
  });

  it("po Cofnij nic nie archiwizuje i zachowuje przycisk po powrocie do okna pisania", async () => {
    await openThreadApp();
    const dialog = await openInboxReply();
    writeContent(within(dialog).getByLabelText("Treść"), "<p>Chwila</p>");
    fireEvent.click(within(dialog).getByRole("button", { name: "Wyślij i archiwizuj" }));
    await settle();

    fireEvent.click(screen.getByRole("button", { name: "Cofnij" }));
    await settle();
    const reopened = screen.getByRole("dialog");
    expect(within(reopened).getByRole("button", { name: "Wyślij i archiwizuj" })).toBeInTheDocument();
    await settle(10_000);
    expect(send).not.toHaveBeenCalled();
    expect(change).not.toHaveBeenCalled();
  });

  it("po błędzie wysyłki nic nie archiwizuje i zachowuje przycisk po powrocie do okna pisania", async () => {
    changePreferences({ undoSeconds: 0 });
    send.mockRejectedValueOnce(new ApiError(502, { code: "MAIL_REJECTED", message: "Odrzucona", details: [] }));
    await openThreadApp();
    const dialog = await openInboxReply();
    writeContent(within(dialog).getByLabelText("Treść"), "<p>Nie wyjdzie</p>");
    fireEvent.click(within(dialog).getByRole("button", { name: "Wyślij i archiwizuj" }));
    await settle(100);

    expect(send).toHaveBeenCalledTimes(1);
    expect(change).not.toHaveBeenCalled();
    const reopened = screen.getByRole("dialog");
    expect(within(reopened).getByRole("alert")).toHaveTextContent("Serwer poczty odrzucił wiadomość.");
    expect(within(reopened).getByRole("button", { name: "Wyślij i archiwizuj" })).toBeInTheDocument();
  });

  it("przy błędzie archiwizacji pokazuje Wysłano z opisem i zostawia rozmowę na liście", async () => {
    changePreferences({ undoSeconds: 0 });
    change.mockRejectedValueOnce(new Error("IMAP padł"));
    await openThreadApp();
    const dialog = await openInboxReply();
    writeContent(within(dialog).getByLabelText("Treść"), "<p>Wysłana</p>");
    fireEvent.click(within(dialog).getByRole("button", { name: "Wyślij i archiwizuj" }));
    await settle(100);

    expect(send).toHaveBeenCalledTimes(1);
    expect(change).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Wysłano")).toBeInTheDocument();
    expect(screen.getByText("Nie udało się przenieść rozmowy do Archiwum")).toBeInTheDocument();
    expect(screen.getByText("Re: Dostawa")).toBeInTheDocument();
  });

  it("nie pokazuje przycisku w nowej wiadomości, przekazaniu dalej, szkicu, Archiwum ani Wysłanych", async () => {
    await openThreadApp();

    // Nowa wiadomość
    fireEvent.click(screen.getByRole("button", { name: "Napisz" }));
    expect(within(screen.getByRole("dialog")).queryByRole("button", { name: "Wyślij i archiwizuj" })).toBeNull();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await settle();

    // Przekazanie dalej
    fireEvent.click(screen.getByText("Re: Dostawa"));
    await settle(100);
    fireEvent.click(screen.getByRole("button", { name: "Przekaż dalej" }));
    await settle(100);
    expect(within(screen.getByRole("dialog")).queryByRole("button", { name: "Wyślij i archiwizuj" })).toBeNull();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await settle();

    // Otwarty szkic
    fireEvent.click(screen.getByRole("button", { name: "Wersje robocze" }));
    await settle(100);
    fireEvent.click(screen.getByText("Szkic"));
    await settle(100);
    fireEvent.click(screen.getByRole("button", { name: "Pisz dalej" }));
    await settle(100);
    expect(within(screen.getByRole("dialog")).queryByRole("button", { name: "Wyślij i archiwizuj" })).toBeNull();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await settle();

    // Odpowiedź w Archiwum
    fireEvent.click(screen.getByRole("button", { name: "Archiwum" }));
    await settle(100);
    fireEvent.click(screen.getByText("Stara sprawa"));
    await settle(100);
    fireEvent.click(screen.getByRole("button", { name: "Odpowiedz" }));
    await settle(100);
    expect(within(screen.getByRole("dialog")).queryByRole("button", { name: "Wyślij i archiwizuj" })).toBeNull();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await settle();

    // Odpowiedź w Wysłanych
    fireEvent.click(screen.getByRole("button", { name: "Wysłane" }));
    await settle(100);
    fireEvent.click(screen.getByText("Wysłane pismo"));
    await settle(100);
    fireEvent.click(screen.getByRole("button", { name: "Odpowiedz" }));
    await settle(100);
    expect(within(screen.getByRole("dialog")).queryByRole("button", { name: "Wyślij i archiwizuj" })).toBeNull();
  });

  it("archiwizuje z pierwotnego folderu, nawet gdy osoba przełączyła się na inny", async () => {
    await openThreadApp();
    const dialog = await openInboxReply();
    writeContent(within(dialog).getByLabelText("Treść"), "<p>Przełączam folder</p>");
    fireEvent.click(within(dialog).getByRole("button", { name: "Wyślij i archiwizuj" }));
    await settle();

    fireEvent.click(screen.getByRole("button", { name: "Wysłane" }));
    await settle(5_500);

    expect(send).toHaveBeenCalledTimes(1);
    expect(change).toHaveBeenCalledWith("box-1", {
      folder: "INBOX",
      uids: [3, 1],
      action: { type: "archive" },
    });
    expect(screen.getByText("Wysłano i zarchiwizowano")).toBeInTheDocument();
  });
});
