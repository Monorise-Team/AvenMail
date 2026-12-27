/** Własne skróty klawiszowe: katalog, walidacja, ustawienia, sekwencje i etykiety. */
import type { AvenClient } from "@aven/client";
import type { BatchRequest, BatchResult, Folder, MailAccount, Me, Message, MessageSummary } from "@aven/contracts";
import { ThemeProvider } from "@monorise-team/ui";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MailApp } from "../src/index.js";
import {
  changeShortcut,
  DEFAULT_SHORTCUT_KEYS,
  EMPTY_SHORTCUT_KEYS,
  readShortcuts,
  resolveShortcuts,
  restoreAllShortcuts,
  setShortcutsEnabled,
  shortcutProblem,
  shortcutsFor,
} from "../src/lib/shortcuts.js";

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
  { path: "Sent", name: "Sent", role: "sent", unread: 0, total: 1, delimiter: "/" },
  { path: "Archive", name: "Archive", role: "archive", unread: 0, total: 0, delimiter: "/" },
  { path: "Trash", name: "Trash", role: "trash", unread: 0, total: 0, delimiter: "/" },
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

const full = (item: MessageSummary): Message => ({
  ...item,
  cc: [],
  bcc: [],
  replyTo: [],
  html: null,
  text: `Treść: ${item.subject}`,
  attachments: [],
});

let mailbox: Record<string, MessageSummary[]>;
const change = vi.fn<AvenClient["mail"]["change"]>();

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
      messages: (_: string, path: string) => {
        const list = mailbox[path] ?? [];
        return Promise.resolve({ folder: path, messages: list, total: list.length, page: 1, pageSize: 50 });
      },
      message: (_: string, path: string, uid: number) =>
        Promise.resolve(full((mailbox[path] ?? []).find((item) => item.uid === uid) ?? summary(uid, "Inna"))),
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
  setShortcutsEnabled(true);
  restoreAllShortcuts();
  window.localStorage.clear();
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  mailbox = {
    INBOX: [summary(1, "Oferta"), summary(2, "Faktura")],
    Sent: [summary(10, "Wysłana oferta")],
    Archive: [],
    Trash: [],
  };
  change.mockReset().mockImplementation(serverChange);
});

afterEach(() => {
  window.localStorage.clear();
  setShortcutsEnabled(true);
  restoreAllShortcuts();
  window.localStorage.clear();
});

describe("katalog i walidacja skrótów", () => {
  it("resolveShortcuts daje pierwszeństwo wyborom osoby, wyłącza kolidujące domyślne i odrzuca błędne wpisy", () => {
    const resolved = resolveShortcuts({
      remove: "e",
      compose: "z",
      search: "z",
      star: "mod+t",
      seen: "   ",
      forward: 123,
      unknownAction: "q",
      junk: "",
    });
    expect(resolved.remove).toBe("e");
    expect(resolved.archive).toBe("");
    expect(resolved.compose).toBe("z");
    expect(resolved.search).toBe("/");
    expect(resolved.star).toBe("s");
    expect(resolved.seen).toBe("u");
    expect(resolved.forward).toBe("f");
    expect(resolved.junk).toBe("");
    expect("unknownAction" in resolved).toBe(false);
  });

  it("shortcutProblem wykrywa zajęty klawisz, prefiks sekwencji, stałe skróty i akceptuje własny klawisz", () => {
    expect(shortcutProblem("remove", "e", DEFAULT_SHORTCUT_KEYS)).toBe("Ten klawisz ma już „Archiwizuj”.");
    expect(shortcutProblem("remove", "g", DEFAULT_SHORTCUT_KEYS)).toMatch(/^Ten klawisz ma już „.+”\.$/);
    expect(shortcutProblem("remove", "g o", DEFAULT_SHORTCUT_KEYS)).toBe("Ten klawisz ma już „Ustawienia”.");
    expect(shortcutProblem("remove", "g w", DEFAULT_SHORTCUT_KEYS)).toBe("Ten klawisz ma już „Wygląd”.");
    expect(shortcutProblem("remove", "?", DEFAULT_SHORTCUT_KEYS)).toBe(
      "Ten klawisz ma stałe działanie i nie można go zmienić.",
    );
    expect(shortcutProblem("goSent", "g enter", DEFAULT_SHORTCUT_KEYS)).toBe(
      "Ten klawisz ma stałe działanie i nie można go zmienić.",
    );
    expect(shortcutProblem("remove", "#", DEFAULT_SHORTCUT_KEYS)).toBeNull();
  });

  it("shortcutsFor pomija wyłączone działania i puste kategorie", () => {
    const help = shortcutsFor("desktop", EMPTY_SHORTCUT_KEYS);
    expect(help.map((section) => section.category)).not.toContain("Przechodzenie");
    const mail = help.find((section) => section.category === "Poczta");
    expect(mail?.items.map((item) => item.label)).toEqual(["Paleta poleceń", "Odznacz albo zamknij wiadomość"]);
    const message = help.find((section) => section.category === "Zaznaczone albo otwarta wiadomość");
    expect(message?.items.map((item) => item.label)).toEqual(["Zaznacz całą listę"]);
  });
});

describe("własne skróty w AvenMail", () => {
  it("zmiana „Usuń” na D przenosi wiadomość pod D, wyłącza # i pokazuje D w menu", async () => {
    window.location.hash = "#ustawienia/skroty";
    renderApp();

    const recorder = await screen.findByRole("button", { name: "Zmień skrót: Usuń" });
    fireEvent.click(recorder);
    fireEvent.keyDown(recorder, { key: "d", code: "KeyD" });
    expect(readShortcuts().configured.remove).toBe("d");

    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "i" });
    const list = await screen.findByRole("list", { name: "Wiadomości" });
    const row = await within(list).findByText("Oferta");
    fireEvent.contextMenu(row);
    expect(screen.getByRole("menuitem", { name: /^Usuń\s*D$/ })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });

    fireEvent.click(row);
    await screen.findByText("Treść: Oferta");

    fireEvent.keyDown(window, { key: "#" });
    expect(change).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "d", code: "KeyD" });
    await waitFor(() =>
      expect(change).toHaveBeenCalledExactlyOnceWith("box-1", {
        folder: "INBOX",
        uids: [1],
        action: { type: "delete" },
      }),
    );
  });

  it("odrzuca zajęty klawisz E dla „Usuń” i pokazuje ostrzeżenie przy przywracaniu zajętego domyślnego", async () => {
    window.location.hash = "#ustawienia/skroty";
    renderApp();

    const recorder = await screen.findByRole("button", { name: "Zmień skrót: Usuń" });
    fireEvent.click(recorder);
    fireEvent.keyDown(recorder, { key: "e", code: "KeyE" });
    expect(await screen.findByRole("alert")).toHaveTextContent("Ten klawisz ma już „Archiwizuj”.");
    expect(readShortcuts().configured.remove).toBe("#");

    act(() => {
      changeShortcut("archive", "");
      changeShortcut("remove", "e");
    });
    const archiveRow = screen.getByRole("group", { name: "Archiwizuj" });
    fireEvent.click(await within(archiveRow).findByRole("button", { name: "Przywróć" }));
    expect(await screen.findByText("Klawisz E ma teraz „Usuń”. Zmień go najpierw tam.")).toBeInTheDocument();
    expect(readShortcuts().configured.archive).toBe("");
    expect(readShortcuts().configured.remove).toBe("e");
  });

  it("wyłączone skróty blokują E, zostawiają g o i pozwalają przywrócić oraz cofnąć", async () => {
    changeShortcut("remove", "d");
    renderApp();

    fireEvent.click(await screen.findByText("Oferta"));
    await screen.findByText("Treść: Oferta");

    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "o" });
    const sections = await screen.findByRole("navigation", { name: "Sekcje ustawień" });
    fireEvent.click(within(sections).getByRole("link", { name: "Skróty" }));

    const toggle = await screen.findByRole("switch", { name: /Skróty jednym klawiszem/ });
    fireEvent.click(toggle);
    expect(readShortcuts().enabled).toBe(false);
    expect(screen.getByRole("button", { name: "Zmień skrót: Usuń" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Zmień skrót: Usuń" })).toHaveTextContent("D");

    fireEvent.click(screen.getByRole("button", { name: /^Odebrane/ }));
    fireEvent.click(await screen.findByText("Oferta"));
    await screen.findByText("Treść: Oferta");
    fireEvent.keyDown(window, { key: "e" });
    expect(change).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "o" });
    expect(await screen.findByRole("heading", { name: "Ustawienia" })).toBeInTheDocument();

    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Sekcje ustawień" })).getByRole("link", { name: "Skróty" }),
    );
    fireEvent.click(await screen.findByRole("switch", { name: /Skróty jednym klawiszem/ }));
    fireEvent.click(screen.getByRole("button", { name: "Przywróć wszystkie" }));
    expect(await screen.findByText("Przywrócono domyślne skróty")).toBeInTheDocument();
    expect(readShortcuts().configured.remove).toBe("#");

    fireEvent.click(screen.getByRole("button", { name: "Cofnij" }));
    expect(readShortcuts().configured.remove).toBe("d");
  });

  it("w przypisane do działania nie uruchamia się podczas sekwencji g w, a g t otwiera Wysłane", async () => {
    changeShortcut("archive", "w");
    renderApp();

    fireEvent.click(await screen.findByText("Oferta"));
    await screen.findByText("Treść: Oferta");

    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "w" });
    expect(await screen.findByRole("heading", { name: "Wygląd" })).toBeInTheDocument();
    expect(change).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "t" });
    expect(await screen.findByText("Wysłana oferta")).toBeInTheDocument();
  });
});
