/** „Załączniki”: spis plików ze skrzynek, podgląd, przejście do wiadomości i wysłanie pliku dalej. */
import { ApiError, type AvenClient } from "@aven/client";
import type { FilesPage, MailAccount, Me, Message, MessageFiles } from "@aven/contracts";
import { ThemeProvider } from "@monorise-team/ui";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
const stored = (uid: number, day: number, filename: string, more: Partial<MessageFiles> = {}): MessageFiles => ({
  folder: "INBOX",
  uid,
  subject: `Mail ${uid}`,
  from: { name: "Jan Kowalski", address: "jan@acme.test" },
  to: [{ name: null, address: "anna@acme.test" }],
  date: `2026-12-${String(day).padStart(2, "0")}T10:00:00.000Z`,
  files: [{ id: "2", filename, contentType: "application/octet-stream", size: 2048 }],
  ...more,
});
const page = (messages: MessageFiles[], more: Partial<FilesPage> = {}): FilesPage => ({
  messages,
  total: messages.length,
  page: 1,
  pageSize: 100,
  ...more,
});

let accounts: MailAccount[];
const files = vi.fn<AvenClient["mail"]["files"]>();
const attachment = vi.fn();
const message = vi.fn();
const saveFile = vi.fn();

async function openFiles() {
  const client = {
    session: { me: async () => anna },
    accounts: { list: async () => accounts },
    mail: {
      folders: async () =>
        [
          { path: "INBOX", name: "INBOX", role: "inbox" as const },
          { path: "Sent", name: "Sent", role: "sent" as const },
          { path: "Klienci", name: "Klienci", role: null },
        ].map((folder) => ({ ...folder, unread: 0, total: 0, delimiter: "/" })),
      messages: async () => ({ folder: "INBOX", messages: [], total: 0, page: 1, pageSize: 50 }),
      message,
      files,
      attachment,
    },
  } as unknown as AvenClient;
  render(
    <ThemeProvider>
      <MailApp client={client} platform="desktop" saveFile={saveFile} />
    </ThemeProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Załączniki" }));
  await screen.findByRole("heading", { name: /^Załączniki/, level: 1 });
}

const tile = (name: string) => screen.findByRole("button", { name: new RegExp(`^(Pokaż|Pobierz) ${name}`) });
const listed = () => screen.queryAllByRole("button", { name: /^(Pokaż|Pobierz) .*, / }).map((item) => item.title);
/** Menu Radix otwiera wciśnięcie przycisku myszy, a nie samo kliknięcie. */
const openMenu = (name: string) =>
  fireEvent.pointerDown(screen.getByRole("button", { name }), { button: 0, ctrlKey: false, pointerType: "mouse" });

beforeEach(() => {
  window.location.hash = "";
  window.localStorage.clear();
  changePreferences({ allMailboxes: false, filesLayout: "grid" });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  accounts = [account("box-1", "anna@acme.test")];
  files.mockReset().mockResolvedValue(page([stored(9, 20, "umowa.pdf"), stored(4, 10, "oferta.docx")]));
  attachment.mockReset().mockResolvedValue(new ArrayBuffer(8));
  message.mockReset().mockImplementation(async (_: string, folder: string, uid: number): Promise<Message> => {
    const { from, to, date, subject } = stored(uid, 20, "");
    return {
      ...{ uid, from, to, date, subject: `${subject} z ${folder}`, seen: true, flagged: false, answered: false },
      ...{ draft: false, hasAttachments: false, preview: null, size: 1, messageId: null, inReplyTo: null },
      ...{ references: [], cc: [], bcc: [], replyTo: [], html: null, text: "Treść", attachments: [] },
    };
  });
  saveFile.mockReset().mockResolvedValue("oferta.docx");
});

describe("Załączniki", () => {
  it("pokazuje pliki, zawęża je rodzajem i tekstem, a folder i okres wybiera serwer", async () => {
    await openFiles();
    await tile("umowa.pdf");
    expect(listed()).toEqual(["umowa.pdf", "oferta.docx"]);

    fireEvent.click(screen.getByRole("button", { name: "Dokumenty" }));
    expect(listed()).toEqual(["oferta.docx"]);
    fireEvent.change(screen.getByRole("searchbox", { name: "Szukaj załączników" }), { target: { value: "umowa" } });
    expect(screen.getByText("Nic nie pasuje")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Pokaż wszystkie" }));
    expect(listed()).toHaveLength(2);

    openMenu("Odebrane, Wysłane i Archiwum");
    fireEvent.click(await screen.findByRole("menuitemcheckbox", { name: "Klienci" }));
    await waitFor(() => expect(files.mock.lastCall?.[1]).toMatchObject({ folder: "Klienci" }));
    fireEvent.click(await screen.findByRole("button", { name: "Szukaj też w starszych wiadomościach" }));
    await waitFor(() => expect(files.mock.lastCall?.[1]).toEqual({ folder: "Klienci", page: 1 }));
  });

  it("plik bez podglądu pobiera, a z podglądu przechodzi do wiadomości i wraca do tego samego wyboru", async () => {
    await openFiles();
    fireEvent.click(await tile("oferta.docx"));
    expect(await screen.findByText("Zapisano w folderze Pobrane: oferta.docx")).toBeTruthy();
    expect(attachment).toHaveBeenCalledWith("box-1", "INBOX", 4, "2");

    fireEvent.click(screen.getByRole("button", { name: "PDF" }));
    fireEvent.click(await tile("umowa.pdf"));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Pokaż wiadomość" }));
    expect(await screen.findByRole("heading", { name: "Mail 9 z INBOX" })).toBeTruthy();
    expect(message).toHaveBeenCalledWith("box-1", "INBOX", 9);

    fireEvent.click(screen.getByRole("button", { name: "Załączniki" }));
    expect((await screen.findByRole("button", { name: "PDF" })).getAttribute("aria-pressed")).toBe("true");
    expect(listed()).toEqual(["umowa.pdf"]);
  });

  it("łączy pliki kilku skrzynek i pisze ze skrzynki, w której jest plik", async () => {
    accounts.push(account("box-2", "biuro@acme.test"), account("box-3", "magazyn@acme.test"));
    changePreferences({ allMailboxes: true });
    files.mockImplementation(async (id) => {
      if (id === "box-3") throw new ApiError(502, { code: "MAIL_CONNECTION_FAILED", message: "x", details: [] });
      return page([id === "box-1" ? stored(9, 20, "umowa.pdf") : stored(9, 22, "faktura.pdf", { folder: "Sent" })]);
    });
    await openFiles();
    await tile("faktura.pdf");
    expect(listed()).toEqual(["faktura.pdf", "umowa.pdf"]);
    expect(screen.getByText(/^Bez plików ze skrzynki magazyn@acme.test\./)).toBeTruthy();

    openMenu("Więcej: faktura.pdf");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Wyślij w nowej wiadomości" }));
    const composer = await screen.findByRole("dialog", { name: /Nowa wiadomość/ });
    expect(within(composer).getByText("faktura.pdf")).toBeTruthy();
    expect(within(composer).getByText(/biuro@acme.test/)).toBeTruthy();
  });

  it("doczytuje starsze na prośbę i pamięta układ listy", async () => {
    files.mockImplementation(async (_, { page: number = 1 } = {}) =>
      number === 1
        ? page([stored(9, 20, "umowa.pdf")], { total: 150 })
        : page([stored(2, 5, "stara.pdf")], { total: 150, page: number }),
    );
    await openFiles();
    await tile("umowa.pdf");
    fireEvent.click(screen.getByRole("button", { name: "Pokaż starsze" }));
    await tile("stara.pdf");
    expect(screen.queryByRole("button", { name: "Pokaż starsze" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Pokaż jako listę" }));
    expect(listed()).toEqual(["umowa.pdf", "stara.pdf"]);
    expect(screen.getAllByText(/Jan Kowalski · Mail/)).toHaveLength(2);
    expect(readPreferences().filesLayout).toBe("list");
  });
});
