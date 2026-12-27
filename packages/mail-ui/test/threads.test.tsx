/** Rozmowy na liście i w okienku czytania: grupowanie, działania na wątku, rozwijanie i wyłącznik. */
import type { AvenClient } from "@aven/client";
import type {
  BatchRequest,
  BatchResult,
  Folder,
  MailAccount,
  Me,
  Message,
  MessageSummary,
  ThreadMessage,
} from "@aven/contracts";
import { ThemeProvider } from "@monorise-team/ui";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MailApp } from "../src/index.js";
import { changePreferences, DEFAULT_PREFERENCES } from "../src/lib/preferences.js";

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
  { path: "INBOX", name: "INBOX", role: "inbox", unread: 2, total: 3, delimiter: "/" },
  { path: "Sent", name: "Sent", role: "sent", unread: 0, total: 1, delimiter: "/" },
  { path: "Archive", name: "Archive", role: "archive", unread: 0, total: 0, delimiter: "/" },
];

const summary = (uid: number, overrides: Partial<MessageSummary> = {}): MessageSummary => ({
  uid,
  messageId: `<${uid}@acme.test>`,
  inReplyTo: null,
  references: [],
  subject: `Temat ${uid}`,
  from: { name: "Jan Kowalski", address: "jan@acme.test" },
  to: [{ name: "Anna Nowak", address: "anna@acme.test" }],
  date: `2026-12-20T10:0${uid}:00.000Z`,
  seen: true,
  flagged: false,
  answered: false,
  draft: false,
  hasAttachments: false,
  preview: `Podgląd ${uid}`,
  size: 100,
  ...overrides,
});

const fullMessage = (item: MessageSummary, text: string): Message => ({
  ...item,
  cc: [],
  bcc: [],
  replyTo: [],
  html: null,
  text,
  attachments: [],
});

const msg1 = summary(1, {
  subject: "Dostawa",
  from: { name: "Jan Kowalski", address: "jan@acme.test" },
  date: "2026-12-20T10:01:00.000Z",
  seen: false,
  preview: "Kiedy dostawa?",
});
const sentReply: ThreadMessage = {
  ...summary(10, {
    subject: "Re: Dostawa",
    messageId: "<10@acme.test>",
    inReplyTo: "<1@acme.test>",
    references: ["<1@acme.test>"],
    from: { name: "Anna Nowak", address: "anna@acme.test" },
    to: [{ name: "Jan Kowalski", address: "jan@acme.test" }],
    date: "2026-12-20T10:02:00.000Z",
    seen: true,
    preview: "W piątek rano.",
  }),
  folder: "Sent",
};
const msg3 = summary(3, {
  subject: "Re: Dostawa",
  inReplyTo: "<10@acme.test>",
  references: ["<1@acme.test>", "<10@acme.test>"],
  from: { name: "Piotr Zieliński", address: "piotr@acme.test" },
  date: "2026-12-20T10:03:00.000Z",
  seen: false,
  preview: "Potwierdzam piątek.",
});
const newsletter = summary(4, {
  subject: "Biuletyn",
  from: { name: "Wydawca", address: "news@firma.test" },
  date: "2026-12-20T10:04:00.000Z",
  seen: true,
  preview: "Nowości grudnia.",
});

let mailbox: Record<string, MessageSummary[]>;
const change = vi.fn<AvenClient["mail"]["change"]>();
const thread = vi.fn<AvenClient["mail"]["thread"]>();
const fetchMessage = vi.fn<AvenClient["mail"]["message"]>();

function serverChange(_: string, { folder: from, uids, action }: BatchRequest): Promise<BatchResult> {
  if (action.type === "flags") return Promise.resolve({ moved: null, permanently: false });
  const taken = (mailbox[from] ?? []).filter(({ uid }) => uids.includes(uid));
  mailbox[from] = (mailbox[from] ?? []).filter(({ uid }) => !uids.includes(uid));
  const to = action.type === "archive" ? "Archive" : action.type === "move" ? action.to : "Trash";
  const moved = taken.map((item) => ({ ...item, uid: item.uid + 100 }));
  mailbox[to] = [...moved, ...(mailbox[to] ?? [])];
  return Promise.resolve({ moved: { folder: to, uids: moved.map(({ uid }) => uid) }, permanently: false });
}

function renderApp() {
  const client = {
    session: { me: () => Promise.resolve(anna) },
    accounts: { list: () => Promise.resolve([account]) },
    mail: {
      folders: () => Promise.resolve(folders),
      messages: (_: string, path: string) =>
        Promise.resolve({
          folder: path,
          messages: mailbox[path] ?? [],
          total: mailbox[path]?.length ?? 0,
          page: 1,
          pageSize: 50,
        }),
      message: fetchMessage,
      thread,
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

beforeEach(() => {
  window.location.hash = "";
  window.localStorage.clear();
  changePreferences(DEFAULT_PREFERENCES);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  mailbox = {
    INBOX: [newsletter, msg3, msg1],
    Sent: [sentReply],
    Archive: [],
  };
  change.mockReset().mockImplementation(serverChange);
  thread.mockReset().mockResolvedValue([{ ...msg1, folder: "INBOX" }, sentReply, { ...msg3, folder: "INBOX" }]);
  fetchMessage.mockReset().mockImplementation((_: string, path: string, uid: number) => {
    const item = path === "Sent" ? sentReply : (mailbox[path] ?? []).find((entry) => entry.uid === uid);
    if (!item) return Promise.reject(new Error("Brak wiadomości"));
    return Promise.resolve(fullMessage(item, `Treść z ${path}: ${uid}`));
  });
});

afterEach(() => {
  window.localStorage.clear();
  changePreferences(DEFAULT_PREFERENCES);
});

describe("rozmowy w mail-ui", () => {
  it("grupuje rozmowę w jeden wiersz z liczbą wiadomości i osobami", async () => {
    renderApp();

    const list = await screen.findByRole("list", { name: "Wiadomości" });
    const rows = await within(list).findAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[1]).toHaveAttribute("data-uid", "3");
    expect(within(rows[1]!).getByText("Jan Kowalski, Piotr Zieliński")).toBeInTheDocument();
    expect(within(rows[1]!).getByLabelText("2 wiadomości")).toHaveTextContent("2");
  });

  it("archiwizacja wiersza rozmowy przenosi wszystkie wiadomości wątku i cofa je razem", async () => {
    renderApp();

    const list = await screen.findByRole("list", { name: "Wiadomości" });
    const rows = await within(list).findAllByRole("listitem");
    const row = rows[1]!;
    fireEvent.click(within(row).getByRole("checkbox"));
    expect(screen.getByText("Zaznaczone: 2")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "e" });
    await waitFor(() =>
      expect(change).toHaveBeenCalledWith("box-1", {
        folder: "INBOX",
        uids: [3, 1],
        action: { type: "archive" },
      }),
    );
    expect(await screen.findByText("Przeniesiono 2 wiadomości do folderu „Archiwum”")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cofnij" }));
    await waitFor(() =>
      expect(change).toHaveBeenLastCalledWith("box-1", {
        folder: "Archive",
        uids: [103, 101],
        action: { type: "move", to: "INBOX" },
      }),
    );
  });

  it("otwarcie rozmowy oznacza wszystkie nieprzeczytane wiadomości wątku i rozwija odpowiedź z Wysłanych", async () => {
    renderApp();

    fireEvent.click(await screen.findByText("Re: Dostawa"));
    await screen.findByText("Treść z INBOX: 3");

    await waitFor(() =>
      expect(change).toHaveBeenCalledWith("box-1", {
        folder: "INBOX",
        uids: [3, 1],
        action: { type: "flags", seen: true },
      }),
    );
    expect(thread).toHaveBeenCalledExactlyOnceWith("box-1", "INBOX", 3);

    const sentRow = await screen.findByRole("button", { name: /Anna Nowak.*Wysłane/ });
    // Cała rozmowa jest już przeczytana, ale widać, co było nowe
    expect(screen.getAllByRole("img", { name: "Nieprzeczytana" })).toHaveLength(1);
    expect(sentRow).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(sentRow);

    expect(await screen.findByText("Treść z Sent: 10")).toBeInTheDocument();
    expect(fetchMessage).toHaveBeenCalledWith("box-1", "Sent", 10);
    const expanded = screen.getByText("Treść z Sent: 10").closest("section")!;
    expect(within(expanded).getByRole("button", { name: "Odpowiedz" })).toBeInTheDocument();
    expect(within(expanded).getByRole("button", { name: "Odpowiedz wszystkim" })).toBeInTheDocument();
    expect(within(expanded).getByRole("button", { name: "Przekaż dalej" })).toBeInTheDocument();
  });

  it("nie pyta serwera o rozmowę dla zwykłego newslettera ani przy wyłączonym grupowaniu", async () => {
    renderApp();

    fireEvent.click(await screen.findByText("Biuletyn"));
    await screen.findByText("Treść z INBOX: 4");
    expect(thread).not.toHaveBeenCalled();

    changePreferences({ groupThreads: false });
    await waitFor(() => {
      const list = screen.getByRole("list", { name: "Wiadomości" });
      expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    });
    expect(thread).not.toHaveBeenCalled();
  });
});
