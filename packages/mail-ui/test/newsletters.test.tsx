/** „Newslettery”: spis nadawców, wypisanie z kilku list naraz i porządki w ich wiadomościach. */
import { ApiError, type AvenClient } from "@aven/client";
import type { MailAccount, Me, Newsletter } from "@aven/contracts";
import { ThemeProvider } from "@monorise-team/ui";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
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
const newsletter = (name: string, uids: number[], unsubscribe: Newsletter["unsubscribe"]): Newsletter => ({
  from: { name, address: `news@${name.toLowerCase()}.test` },
  subject: "Nowości",
  date: `2026-12-${String(uids[0]).padStart(2, "0")}T10:00:00.000Z`,
  unsubscribe,
  uids,
  unread: 0,
});
const sklep = newsletter("Sklep", [9, 8, 7], [{ type: "request", host: "sklep.test" }]);
const portal = newsletter(
  "Portal",
  [6, 5],
  [
    { type: "request", host: "portal.test" },
    { type: "mail", url: "mailto:wypisz@portal.test" },
  ],
);
const kursy = newsletter("Kursy", [4], [{ type: "page", host: "kursy.test", url: "https://kursy.test/u" }]);

let accounts: MailAccount[];
const newsletters = vi.fn<AvenClient["mail"]["newsletters"]>();
const messages = vi.fn();
const unsubscribe = vi.fn();
const send = vi.fn();
const change = vi.fn();
const refused = new ApiError(502, { code: "UNSUBSCRIBE_FAILED", message: "", details: [] });

async function openNewsletters() {
  const client = {
    session: { me: async () => anna },
    accounts: { list: async () => accounts },
    mail: {
      folders: async () =>
        [
          { path: "INBOX", name: "INBOX", role: "inbox" as const },
          { path: "Trash", name: "Trash", role: "trash" as const },
          { path: "Klienci", name: "Klienci", role: null },
        ].map((folder) => ({ ...folder, unread: 0, total: 0, delimiter: "/" })),
      messages,
      search: messages,
      newsletters,
      unsubscribe,
      send,
      change,
    },
  } as unknown as AvenClient;
  render(
    <ThemeProvider>
      <MailApp client={client} platform="web" saveFile={async () => null} />
    </ThemeProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Newslettery" }));
  await screen.findByRole("heading", { name: /^Newslettery/, level: 1 });
}

const listed = () =>
  screen.queryAllByRole("button", { name: /^Pokaż wiadomości: / }).map((row) => row.getAttribute("aria-label")!);
const row = (name: string) => screen.findByRole("button", { name: new RegExp(`^Pokaż wiadomości: ${name}`) });

beforeEach(() => {
  window.location.hash = "";
  window.localStorage.clear();
  changePreferences({ allMailboxes: false });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  accounts = [account("box-1", "anna@acme.test")];
  newsletters.mockReset().mockResolvedValue({ newsletters: [kursy, portal, sklep] });
  messages.mockReset().mockResolvedValue({ folder: "INBOX", messages: [], total: 0, page: 1, pageSize: 50 });
  unsubscribe.mockReset().mockResolvedValue(null);
  send.mockReset().mockResolvedValue({ messageId: "<1@acme.test>", savedToSent: true });
  change.mockReset().mockResolvedValue({ moved: null, permanently: false });
});

describe("Newslettery", () => {
  it("wypisuje z zaznaczonych list po jednym potwierdzeniu, a po odmowie wysyła wiadomość", async () => {
    unsubscribe.mockImplementation(async (_: string, __: string, uid: number) => {
      if (uid === 6) throw refused;
      return null;
    });
    await openNewsletters();
    await row("Sklep");
    expect(listed().map((label) => label.split(": ")[1])).toEqual([
      "Sklep, 3 wiadomości",
      "Portal, 2 wiadomości",
      "Kursy, 1 wiadomość",
    ]);

    fireEvent.click(screen.getByRole("checkbox", { name: "Nadawcy: 3" }));
    fireEvent.click(screen.getByRole("button", { name: "Wypisz się" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/^Te listy mają tylko stronę/)).toBeTruthy();
    expect(unsubscribe).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Wypisz się" }));

    expect(await screen.findByText("Wypisano z list: 2")).toBeTruthy();
    expect(unsubscribe.mock.calls).toEqual([
      ["box-1", "INBOX", 9],
      ["box-1", "INBOX", 6],
    ]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(
      "box-1",
      expect.objectContaining({ to: [{ name: null, address: "wypisz@portal.test" }] }),
    );
    // Strona nadawcy zostaje osobie
    expect(screen.queryByRole("button", { name: "Wypisz się: Sklep" })).toBeNull();
    expect(screen.getByRole("button", { name: "Wypisz się: Kursy" })).toBeTruthy();
  });

  it("mówi, z czyjej listy nie udało się wypisać", async () => {
    unsubscribe.mockRejectedValue(new ApiError(504, { code: "MAIL_TIMEOUT", message: "", details: [] }));
    await openNewsletters();
    await row("Sklep");
    fireEvent.click(screen.getByRole("checkbox", { name: "Nadawcy: 3" }));
    fireEvent.click(screen.getByRole("button", { name: "Wypisz się" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Wypisz się" }));
    expect(await screen.findByText("Sklep, Portal")).toBeTruthy();
    // Brak odpowiedzi skrzynki to nie odmowa nadawcy, więc wiadomość nie wychodzi
    expect(send).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Wypisz się: Sklep" })).toBeTruthy();
  });

  it("przenosi wiadomości nadawcy do Kosza i zabiera go ze spisu", async () => {
    await openNewsletters();
    await row("Portal");
    fireEvent.click(screen.getByRole("checkbox", { name: "Zaznacz: Portal" }));
    fireEvent.click(screen.getByRole("button", { name: "Przenieś do Kosza" }));
    await waitFor(() => expect(change).toHaveBeenCalled());
    expect(change.mock.calls[0]).toEqual(["box-1", expect.objectContaining({ folder: "INBOX", uids: [6, 5] })]);
  });

  it("pokazuje wiadomości nadawcy z jego skrzynki i zachowuje wybór po powrocie", async () => {
    accounts.push(account("box-2", "biuro@acme.test"));
    changePreferences({ allMailboxes: true });
    newsletters.mockImplementation(async (id) => {
      if (id === "box-1") throw new ApiError(502, { code: "MAIL_CONNECTION_FAILED", message: "", details: [] });
      return { newsletters: [sklep, portal] };
    });
    await openNewsletters();
    await row("Sklep");
    expect(screen.getByText(/^Bez newsletterów ze skrzynki anna@acme.test\./)).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox", { name: "Szukaj nadawcy" }), { target: { value: "port" } });
    expect(listed()).toHaveLength(1);

    fireEvent.click(await row("Portal"));
    const search = await screen.findByRole("searchbox", { name: /Szukaj/ });
    expect((search as HTMLInputElement).value).toBe("od:news@portal.test");
    fireEvent.click(screen.getByRole("button", { name: "Newslettery" }));
    await row("Portal");
    expect(listed()).toHaveLength(1);
  });
});
