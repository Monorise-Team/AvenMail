/** Szczegóły wiadomości i podgląd źródła jako zwykły tekst. */
import type { AvenClient } from "@aven/client";
import type { Me, Message, MessageDetails } from "@aven/contracts";
import { ThemeProvider } from "@monorise-team/ui";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MailApp } from "../src/index.js";

const me: Me = {
  account: { id: "acc", email: "piotr@acme.test" },
  employee: { id: "emp", firstName: "Piotr", lastName: "Nowak", fullName: "Piotr Nowak", jobTitle: null },
  organization: { id: "org", name: "Acme" },
  capabilities: {
    hasProductAccess: true,
    readMail: true,
    sendMail: true,
    manageMailboxes: true,
    manageTemplates: true,
  },
  apps: { products: [], portal: false },
  support: null,
};

const message: Message = {
  uid: 9,
  messageId: "<msg-9@bank.test>",
  subject: "Wyciąg: 12/2026",
  from: { name: "Bank", address: "noreply@bank.test" },
  to: [{ name: "Piotr", address: "piotr@acme.test" }],
  cc: [],
  bcc: [],
  replyTo: [],
  inReplyTo: null,
  references: [],
  date: "2026-12-20T10:00:00.000Z",
  preview: "Wyciąg",
  seen: true,
  flagged: false,
  answered: false,
  draft: false,
  hasAttachments: false,
  size: 1024,
  html: null,
  text: "Wyciąg za grudzień",
  attachments: [],
};

const details: MessageDetails = {
  from: { name: "Bank", address: "noreply@bank.test" },
  sender: { name: "Mailer", address: "bounce@vendor.test" },
  replyTo: [{ name: "Pomoc", address: "pomoc@bank.test" }],
  returnPath: "bounce@bank.test",
  to: [{ name: "Piotr", address: "piotr@acme.test" }],
  cc: [],
  date: "2026-12-20T10:00:00.000Z",
  receivedAt: "2026-12-20T10:00:05.000Z",
  messageId: "<msg-9@bank.test>",
  size: 1024,
  authentication: {
    spf: { result: "pass", domain: "bank.test" },
    dkim: { result: "pass", domain: "bank.test" },
    dmarc: { result: "pass", domain: "bank.test" },
    server: "mx.acme.test",
    trusted: true,
  },
  mailer: "AvenMail",
};

const rawWithScript = "From: noreply@bank.test\r\nSubject: Test\r\n\r\n<script>alert(1)</script>";

const messageDetails = vi.fn<AvenClient["mail"]["messageDetails"]>();
const messageSource = vi.fn<AvenClient["mail"]["messageSource"]>();
const saveFile = vi.fn();

function renderApp() {
  const client = {
    session: { me: async () => me },
    accounts: { list: async () => [{ id: "box", email: "piotr@acme.test", displayName: null }] },
    mail: {
      folders: async () => [{ path: "INBOX", name: "INBOX", role: "inbox", unread: 0, total: 1, delimiter: "/" }],
      messages: async () => ({ folder: "INBOX", messages: [message], total: 1, page: 1, pageSize: 50 }),
      message: async () => message,
      messageDetails,
      messageSource,
    },
  } as unknown as AvenClient;
  render(
    <ThemeProvider>
      <MailApp client={client} platform="desktop" saveFile={saveFile} />
    </ThemeProvider>,
  );
}

beforeEach(() => {
  window.location.hash = "";
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  messageDetails.mockReset().mockResolvedValue(details);
  messageSource.mockReset().mockResolvedValue(new TextEncoder().encode(rawWithScript).buffer);
  saveFile.mockReset().mockResolvedValue("Wyciąg 12 2026.eml");
});

describe("szczegóły wiadomości", () => {
  it(
    "pokazuje werdykt, ponawia błąd, wyświetla źródło ze <script> jako tekst i zapisuje .eml",
    { timeout: 15_000 },
    async () => {
      messageDetails
        .mockRejectedValueOnce(new Error("offline"))
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValueOnce(details);
      renderApp();

      fireEvent.click(await screen.findByText("Wyciąg: 12/2026"));
      fireEvent.keyDown(await screen.findByRole("button", { name: "Więcej działań" }), { key: "Enter" });
      fireEvent.click(await screen.findByRole("menuitem", { name: "Szczegóły wiadomości" }));

      const dialog = await screen.findByRole("dialog", { name: "Szczegóły wiadomości" });
      expect(await within(dialog).findByText("Nie udało się pobrać szczegółów")).toBeInTheDocument();

      fireEvent.click(within(dialog).getByRole("button", { name: "Spróbuj ponownie" }));
      expect(await within(dialog).findByText("Nadawca potwierdzony")).toBeInTheDocument();
      expect(
        within(dialog).getByText("Serwer Twojej poczty sprawdził, że wiadomość wysłano z domeny bank.test."),
      ).toBeInTheDocument();
      expect(within(dialog).getAllByText("pass (bank.test)", { selector: "dd" })).toHaveLength(3);

      fireEvent.click(within(dialog).getByRole("button", { name: "Pokaż źródło" }));
      expect(await within(dialog).findByText(/<script>alert\(1\)<\/script>/)).toBeInTheDocument();
      expect(dialog.querySelector("script")).toBeNull();

      fireEvent.click(within(dialog).getByRole("button", { name: "Pobierz .eml" }));
      await waitFor(() => expect(saveFile).toHaveBeenCalledTimes(1));
      const [savedName, savedData] = saveFile.mock.calls[0]!;
      expect(savedName).toBe("Wyciąg 12 2026.eml");
      expect(new TextDecoder().decode(savedData as ArrayBuffer)).toBe(rawWithScript);
      expect(await within(dialog).findByText("Zapisano w folderze Pobrane: Wyciąg 12 2026.eml")).toBeInTheDocument();
    },
  );
});
