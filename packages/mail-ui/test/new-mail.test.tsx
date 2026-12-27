/** Nowa poczta bez „Odśwież”, liczba w tytule, powiadomienia, paleta poleceń i linki `mailto:`. */
import type { AvenClient } from "@aven/client";
import type { Folder, MailAccount, Me, Message, MessageSummary } from "@aven/contracts";
import { ThemeProvider } from "@monorise-team/ui";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MailApp } from "../src/index.js";
import { changePreferences } from "../src/lib/preferences.js";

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

const summary = (uid: number, subject: string): MessageSummary => ({
  uid,
  messageId: `<${uid}@acme.test>`,
  inReplyTo: null,
  references: [],
  subject,
  from: { name: "Jan Kowalski", address: "jan@acme.test" },
  to: [{ name: null, address: "anna@acme.test" }],
  date: "2026-12-20T10:00:00.000Z",
  seen: false,
  flagged: false,
  answered: false,
  draft: false,
  hasAttachments: false,
  preview: null,
  size: 100,
});

/** Skrzynki na serwerze: identyfikator skrzynki i jej wiadomości w Odebranych. */
let inboxes: Record<string, MessageSummary[]>;
const folders = vi.fn(async (accountId: string): Promise<Folder[]> => {
  const messages = inboxes[accountId]!;
  const uidNext = Math.max(0, ...messages.map(({ uid }) => uid)) + 1;
  const unread = messages.filter(({ seen }) => !seen).length;
  const folder = { delimiter: "/", total: 0, unread: 0 };
  return [
    { ...folder, path: "INBOX", name: "INBOX", role: "inbox", total: messages.length, unread, uidNext },
    { ...folder, path: "Klienci", name: "Klienci", role: null },
  ];
});

const search = vi.fn(async (_: string, folder: string) => ({ folder, messages: [], total: 0, page: 1, pageSize: 50 }));

const settle = (ms = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

async function openApp() {
  const client = {
    session: { me: async () => anna },
    accounts: {
      list: async () =>
        [
          { id: "box-1", email: "anna@acme.test", displayName: null },
          { id: "box-2", email: "biuro@acme.test", displayName: null },
        ] as MailAccount[],
    },
    mail: {
      folders,
      messages: async (id: string, folder: string) => {
        const messages = folder === "INBOX" ? inboxes[id]! : [];
        return { folder, messages, total: messages.length, page: 1, pageSize: 50 };
      },
      message: async (id: string, _: string, uid: number): Promise<Message> => ({
        ...inboxes[id]!.find((item) => item.uid === uid)!,
        ...{ cc: [], bcc: [], replyTo: [], inReplyTo: null, references: [], attachments: [] },
        html: null,
        text: "Treść",
      }),
      search,
      change: async () => ({ moved: null, permanently: false }),
    },
  } as unknown as AvenClient;
  render(
    <ThemeProvider>
      <MailApp client={client} platform="web" />
    </ThemeProvider>,
  );
  await settle(100);
}

const shown: { title: string; body?: string; click: () => void }[] = [];
class FakeNotification {
  static permission: NotificationPermission = "granted";
  static requestPermission = vi.fn(async () => "granted" as const);
  onclick: (() => void) | null = null;
  close = vi.fn();
  constructor(title: string, options: NotificationOptions) {
    shown.push({ title, body: options.body, click: () => this.onclick?.() });
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  window.location.hash = "";
  window.localStorage.clear();
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("Notification", FakeNotification);
  vi.spyOn(document, "hasFocus").mockReturnValue(false);
  vi.spyOn(window, "focus").mockImplementation(() => undefined);
  shown.length = 0;
  folders.mockClear();
  inboxes = { "box-1": [summary(1, "Oferta")], "box-2": [summary(1, "Umowa")] };
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("nowa poczta", () => {
  it("sama pojawia się na liście i w tytule karty", async () => {
    await openApp();
    expect(document.title).toBe("(1) AvenMail");
    inboxes["box-1"] = [summary(2, "Faktura"), ...inboxes["box-1"]!];
    await settle(60_500);
    expect(screen.getByText("Faktura")).toBeInTheDocument();
    expect(document.title).toBe("(2) AvenMail");
    // Bez włączonych powiadomień nie pytamy o pozostałe skrzynki
    expect(shown).toHaveLength(0);
    expect(folders.mock.calls.every(([id]) => id === "box-1")).toBe(true);
  });

  it("powiadamia o wiadomości z drugiej skrzynki, a kliknięcie ją otwiera", async () => {
    changePreferences({ notifications: true });
    await openApp();
    inboxes["box-2"] = [summary(2, "Pilna umowa"), ...inboxes["box-2"]!];
    await settle(60_500);
    expect(shown).toMatchObject([{ title: "Jan Kowalski", body: "Pilna umowa" }]);

    act(() => shown[0]!.click());
    await settle(100);
    expect(screen.getByRole("button", { name: "Skrzynka biuro@acme.test" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Pilna umowa" })).toBeInTheDocument();
  });

  it("wiele wiadomości naraz daje jedno powiadomienie, a otwarte okno żadnego", async () => {
    changePreferences({ notifications: true });
    await openApp();
    inboxes["box-1"] = [5, 4, 3, 2].map((uid) => summary(uid, `Mail ${uid}`));
    await settle(60_500);
    expect(shown).toMatchObject([{ title: "Nowe wiadomości: 4", body: "anna@acme.test" }]);

    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    inboxes["box-1"] = [summary(6, "Mail 6"), ...inboxes["box-1"]];
    await settle(60_500);
    expect(shown).toHaveLength(1);
  });
});

describe("paleta poleceń i ściąga", () => {
  it("wykonuje działania na otwartej wiadomości i przechodzi do folderu", async () => {
    await openApp();
    fireEvent.click(screen.getByText("Oferta"));
    await settle(100);
    fireEvent.keyDown(window, { key: "k", code: "KeyK", ctrlKey: true });
    await settle();
    const palette = screen.getByRole("dialog");
    expect(within(palette).getByText("Ta wiadomość")).toBeInTheDocument();
    expect(within(palette).getByText("Przenieś do: Klienci")).toBeInTheDocument();

    fireEvent.change(within(palette).getByRole("combobox"), { target: { value: "klienci" } });
    await settle();
    expect(within(palette).queryByText("Szukaj „klienci”")).toBeNull();
    fireEvent.click(within(palette).getByText("Klienci"));
    await settle(100);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("searchbox")).toHaveAttribute("placeholder", "Szukaj w folderze Klienci");
  });

  it("tekst, który nie jest poleceniem, szuka w otwartym folderze", async () => {
    await openApp();
    fireEvent.keyDown(window, { key: "k", code: "KeyK", ctrlKey: true });
    await settle();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "dach" } });
    await settle();
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
    await settle(100);
    expect(search).toHaveBeenCalledWith("box-1", "INBOX", "dach", 1, 50);
    expect(screen.getByRole("searchbox")).toHaveValue("dach");
  });

  it("znak zapytania otwiera skróty, a pod nimi klawisze nie zmieniają poczty", async () => {
    await openApp();
    fireEvent.keyDown(window, { key: "?", code: "Slash", shiftKey: true });
    await settle();
    expect(within(screen.getByRole("dialog")).getByText("Paleta poleceń")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "j" });
    await settle(100);
    expect(screen.queryByRole("heading", { name: "Oferta" })).toBeNull();
  });
});
