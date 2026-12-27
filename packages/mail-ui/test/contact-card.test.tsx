/** Karta kontaktu: otwieranie z nadawcy, łączenie wyników, błąd wyszukiwania, pisanie i otwieranie wiadomości. */
import type { AvenClient } from "@aven/client";
import type { Contact, Folder, MailAccount, Me, Message, MessagePage, MessageSummary } from "@aven/contracts";
import { ThemeProvider, ToastProvider, TooltipProvider } from "@monorise-team/ui";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ContactCardProvider } from "../src/components/ContactCard.js";
import { MessageContent } from "../src/components/MessageContent.js";
import { MailApp } from "../src/index.js";
import { MailContext } from "../src/lib/context.js";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const anna: Me = {
  account: { id: "acc-1", email: "anna@monorise.test" },
  employee: { id: "emp-1", firstName: "Anna", lastName: "Nowak", fullName: "Anna Nowak", jobTitle: null },
  organization: { id: "org-1", name: "Monorise" },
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
  email: "anna@monorise.test",
  displayName: null,
  signature: null,
  username: null,
  imap: { host: "imap.monorise.test", port: 993, security: "ssl" },
  smtp: { host: "smtp.monorise.test", port: 465, security: "ssl" },
  createdAt: "2026-12-01T08:00:00.000Z",
};

const folders: Folder[] = [
  { path: "INBOX", name: "INBOX", role: "inbox", unread: 0, total: 2, delimiter: "/" },
  { path: "Sent", name: "Sent", role: "sent", unread: 0, total: 1, delimiter: "/" },
];

const summary = (uid: number, subject: string, overrides: Partial<MessageSummary> = {}): MessageSummary => ({
  uid,
  messageId: `<${uid}@acme.test>`,
  inReplyTo: null,
  references: [],
  subject,
  from: { name: "Ewa Wiśniewska", address: "ewa@acme.test" },
  to: [{ name: "Anna Nowak", address: "anna@monorise.test" }],
  date: "2026-12-20T10:00:00.000Z",
  seen: true,
  flagged: false,
  answered: false,
  draft: false,
  hasAttachments: false,
  preview: `Podgląd: ${subject}`,
  size: 100,
  ...overrides,
});

const openedMessage: Message = {
  ...summary(1, "Oferta Acme"),
  cc: [],
  bcc: [],
  replyTo: [],
  html: null,
  text: "Treść oferty",
  attachments: [],
};

const sentMessage: Message = {
  ...summary(5, "Odpowiedź do Ewy", {
    from: { name: "Anna Nowak", address: "anna@monorise.test" },
    to: [{ name: "Ewa Wiśniewska", address: "ewa@acme.test" }],
    date: "2026-12-22T12:00:00.000Z",
  }),
  cc: [],
  bcc: [],
  replyTo: [],
  html: null,
  text: "Wysłana treść",
  attachments: [],
};

const contacts: Contact[] = [
  { name: "Ewa Wiśniewska", address: "ewa@acme.test" },
  { name: "Jan Kowalski", address: "jan@acme.test" },
  { name: "Anna Nowak", address: "anna@monorise.test" },
];

const emptyPage = (folder: string): MessagePage => ({ folder, messages: [], total: 0, page: 1, pageSize: 10 });

const search = vi.fn<AvenClient["mail"]["search"]>();
const message = vi.fn<AvenClient["mail"]["message"]>();
const listContacts = vi.fn<AvenClient["mail"]["contacts"]>();
const writeText = vi.fn<(text: string) => Promise<void>>();

function renderApp(overrideFolders: Folder[] = folders) {
  const client = {
    session: { me: () => Promise.resolve(anna) },
    accounts: { list: () => Promise.resolve([account]) },
    mail: {
      folders: () => Promise.resolve(overrideFolders),
      messages: (_: string, path: string) =>
        Promise.resolve({
          folder: path,
          messages: path === "Sent" ? [sentMessage] : [openedMessage],
          total: 1,
          page: 1,
          pageSize: 50,
        }),
      message,
      search,
      contacts: listContacts,
      thread: () => Promise.resolve([]),
      saveDraft: vi.fn(),
      deleteDraft: vi.fn(),
    },
  } as unknown as AvenClient;
  render(
    <ThemeProvider>
      <MailApp client={client} platform="web" />
    </ThemeProvider>,
  );
}

beforeEach(() => {
  window.location.hash = "";
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  message.mockReset().mockImplementation(async (_account, folder, uid) => {
    if (folder === "Sent" && uid === 5) return sentMessage;
    return openedMessage;
  });
  listContacts.mockReset().mockResolvedValue(contacts);
  search.mockReset().mockImplementation(async (_account, folder, query) => {
    if (folder === "INBOX" && query === "od:ewa@acme.test") {
      return {
        folder,
        messages: [
          summary(1, "Oferta Acme", { messageId: "<dup@acme.test>", date: "2026-12-20T10:00:00.000Z" }),
          summary(2, "Umowa z Ewy", { messageId: "<2@acme.test>", date: "2026-12-21T09:00:00.000Z" }),
        ],
        total: 2,
        page: 1,
        pageSize: 10,
      };
    }
    if (folder === "Sent" && query === "do:ewa@acme.test") {
      return {
        folder,
        messages: [
          summary(5, "Odpowiedź do Ewy", { messageId: "<5@monorise.test>", date: "2026-12-22T12:00:00.000Z" }),
          summary(6, "Duplikat", { messageId: "<DUP@acme.test>", date: "2026-12-20T10:00:00.000Z" }),
        ],
        total: 2,
        page: 1,
        pageSize: 10,
      };
    }
    if (folder === "INBOX" && query === "od:ewa@acme.test ma:załącznik") {
      return {
        folder,
        messages: [summary(3, "Załączona faktura", { hasAttachments: true, date: "2026-12-19T08:00:00.000Z" })],
        total: 1,
        page: 1,
        pageSize: 10,
      };
    }
    if (folder === "INBOX" && query === "od:jan@acme.test") {
      return {
        folder,
        messages: [summary(7, "Wiadomość od Jana", { from: { name: "Jan Kowalski", address: "jan@acme.test" } })],
        total: 1,
        page: 1,
        pageSize: 10,
      };
    }
    return emptyPage(folder);
  });
});

describe("karta kontaktu", () => {
  it("otwiera się z avatara, łączy wiadomości, pokazuje pliki, osoby z firmy i kopiuje adres", async () => {
    renderApp();
    fireEvent.click(await screen.findByText("Oferta Acme"));
    fireEvent.click(await screen.findByRole("button", { name: "Karta kontaktu: Ewa Wiśniewska" }));

    const dialog = await screen.findByRole("dialog", { name: "Karta kontaktu" });
    expect(await within(dialog).findByText("Odpowiedź do Ewy")).toBeInTheDocument();
    expect(within(dialog).getByText("Wysłane")).toBeInTheDocument();
    expect(within(dialog).getByText("Umowa z Ewy")).toBeInTheDocument();
    expect(within(dialog).queryByText("Duplikat")).not.toBeInTheDocument();
    expect(within(dialog).getByText("Załączona faktura")).toBeInTheDocument();
    expect(within(dialog).getByText("Jan Kowalski")).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Kopiuj adres" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("ewa@acme.test"));
    expect(await screen.findByText("Skopiowano adres")).toBeInTheDocument();

    writeText.mockRejectedValueOnce(new DOMException("Write permission denied.", "NotAllowedError"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Kopiuj adres" }));
    expect(await screen.findByText("Nie udało się skopiować")).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: /Jan Kowalski/ }));
    expect(await within(dialog).findByText("Wiadomość od Jana")).toBeInTheDocument();
    expect(within(dialog).getByText("jan@acme.test")).toBeInTheDocument();
  });

  it("pokazuje działające wyniki po błędzie jednego wyszukiwania i pozwala ponowić próbę", async () => {
    let failFiles = true;
    const base = search.getMockImplementation()!;
    search.mockImplementation(async (accountId, folder, query, page, pageSize) => {
      if (folder === "INBOX" && query === "od:ewa@acme.test ma:załącznik" && failFiles) {
        failFiles = false;
        throw new Error("timeout");
      }
      return base(accountId, folder, query, page, pageSize);
    });

    renderApp();
    fireEvent.click(await screen.findByText("Oferta Acme"));
    fireEvent.click(await screen.findByRole("button", { name: "Karta kontaktu: Ewa Wiśniewska" }));

    const dialog = await screen.findByRole("dialog", { name: "Karta kontaktu" });
    expect(await within(dialog).findByText("Odpowiedź do Ewy")).toBeInTheDocument();
    expect(await within(dialog).findByText("Nie udało się wczytać wszystkich wiadomości.")).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Spróbuj ponownie" }));
    expect(await within(dialog).findByText("Załączona faktura")).toBeInTheDocument();
    await waitFor(() =>
      expect(within(dialog).queryByText("Nie udało się wczytać wszystkich wiadomości.")).not.toBeInTheDocument(),
    );
  });

  it("otwiera pisanie z adresem po „Napisz” i otwiera wiadomość z właściwego folderu", async () => {
    renderApp();
    fireEvent.click(await screen.findByText("Oferta Acme"));
    fireEvent.click(await screen.findByRole("button", { name: "Karta kontaktu: Ewa Wiśniewska" }));

    let dialog = await screen.findByRole("dialog", { name: "Karta kontaktu" });
    expect(await within(dialog).findByText("Odpowiedź do Ewy")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Napisz" }));

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Karta kontaktu" })).not.toBeInTheDocument());
    const composer = await screen.findByRole("dialog", { name: "Nowa wiadomość" });
    expect(within(composer).getByText("Ewa Wiśniewska")).toBeInTheDocument();

    fireEvent.click(within(composer).getByRole("button", { name: "Zamknij" }));
    fireEvent.click(await screen.findByRole("button", { name: "Karta kontaktu: Ewa Wiśniewska" }));
    dialog = await screen.findByRole("dialog", { name: "Karta kontaktu" });
    fireEvent.click(await within(dialog).findByRole("button", { name: /Odpowiedź do Ewy/ }));

    await waitFor(() => expect(message).toHaveBeenCalledWith("box-1", "Sent", 5));
  });

  it("uruchamia wyszukiwanie „Wszystkie wiadomości” w Odebranych", async () => {
    renderApp();
    fireEvent.click(await screen.findByText("Oferta Acme"));
    fireEvent.click(await screen.findByRole("button", { name: "Karta kontaktu: Ewa Wiśniewska" }));

    const dialog = await screen.findByRole("dialog", { name: "Karta kontaktu" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Wszystkie wiadomości" }));

    await waitFor(() => expect(search).toHaveBeenCalledWith("box-1", "INBOX", "od:ewa@acme.test", 1, 50));
    expect(screen.getByDisplayValue("od:ewa@acme.test")).toBeInTheDocument();
  });

  it("bez providera nie dodaje przycisków karty kontaktu", () => {
    const queryClient = new QueryClient();
    const client = {} as AvenClient;
    render(
      <ThemeProvider>
        <MailContext value={{ client, platform: "web", saveFile: vi.fn() }}>
          <QueryClientProvider client={queryClient}>
            <TooltipProvider>
              <ToastProvider>
                <MessageContent
                  accountId="box-1"
                  folder="INBOX"
                  message={openedMessage}
                  originalColors={false}
                  onCollapse={() => undefined}
                />
              </ToastProvider>
            </TooltipProvider>
          </QueryClientProvider>
        </MailContext>
      </ThemeProvider>,
    );
    expect(screen.queryByRole("button", { name: /Karta kontaktu/ })).not.toBeInTheDocument();
  });

  it("w nagłówku zwijanym umieszcza przycisk avatara przed przyciskiem zwijania", () => {
    const queryClient = new QueryClient();
    const client = {} as AvenClient;
    render(
      <ThemeProvider>
        <MailContext value={{ client, platform: "web", saveFile: vi.fn() }}>
          <QueryClientProvider client={queryClient}>
            <TooltipProvider>
              <ToastProvider>
                <ContactCardProvider
                  accountId="box-1"
                  ownAddress="anna@monorise.test"
                  folders={folders}
                  onSearch={vi.fn()}
                  onOpenMessage={vi.fn()}
                >
                  <MessageContent
                    accountId="box-1"
                    folder="INBOX"
                    message={openedMessage}
                    originalColors={false}
                    onCollapse={() => undefined}
                  />
                </ContactCardProvider>
              </ToastProvider>
            </TooltipProvider>
          </QueryClientProvider>
        </MailContext>
      </ThemeProvider>,
    );
    const avatarButton = screen.getByRole("button", { name: "Karta kontaktu: Ewa Wiśniewska" });
    const collapseButton = screen.getByRole("button", { expanded: true });
    expect(collapseButton.contains(avatarButton)).toBe(false);
    expect(avatarButton.nextElementSibling).toBe(collapseButton);
  });
});
