/** Kilka pisanych wiadomości naraz: odpowiedź pod wiadomością, okno w rogu i paski. */
import type { AvenClient } from "@aven/client";
import type { DraftResult, MailAccount, Me, MessageSummary } from "@aven/contracts";
import { ThemeProvider } from "@monorise-team/ui";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MailApp } from "../src/index.js";
import { openedComposer, toolbarButton, writeContent } from "./editor.js";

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
  to: [{ name: "Anna Nowak", address: "anna@acme.test" }],
  date: `2026-12-20T10:0${uid}:00.000Z`,
  seen: true,
  flagged: false,
  answered: false,
  draft: false,
  hasAttachments: false,
  preview: "",
  size: 100,
});
const inbox = [summary(2, "Dostawa"), summary(1, "Umowa")];

const saveDraft = vi.fn<AvenClient["mail"]["saveDraft"]>();
const change = vi.fn<AvenClient["mail"]["change"]>();
const signOut = vi.fn(async () => null);

async function openApp() {
  const client = {
    session: { me: async () => anna, signOut },
    accounts: { list: async () => [{ id: "box-1", email: "anna@acme.test", displayName: null }] as MailAccount[] },
    mail: {
      folders: async () => [
        { path: "INBOX", name: "INBOX", role: "inbox", total: 2, unread: 0, delimiter: "/" },
        { path: "Drafts", name: "Drafts", role: "drafts", total: 0, unread: 0, delimiter: "/" },
        { path: "Archive", name: "Archive", role: "archive", total: 0, unread: 0, delimiter: "/" },
      ],
      messages: async (_: string, folder: string) => {
        const messages = folder === "INBOX" ? inbox : [];
        return { folder, messages, total: messages.length, page: 1, pageSize: 50 };
      },
      message: async (_: string, __: string, uid: number) => ({
        ...inbox.find((item) => item.uid === uid)!,
        cc: [],
        bcc: [],
        replyTo: [],
        html: null,
        text: `Treść ${uid}`,
        attachments: [],
      }),
      thread: async () => [],
      contacts: async () => [],
      saveDraft,
      change,
    },
  } as unknown as AvenClient;
  render(
    <ThemeProvider>
      <MailApp client={client} platform="web" />
    </ThemeProvider>,
  );
  await screen.findByText("Umowa");
}

const row = (subject: string) =>
  within(document.querySelector<HTMLElement>(`[data-uid="${inbox.find((item) => item.subject === subject)!.uid}"]`)!);
async function openMessage(subject: "Umowa" | "Dostawa") {
  fireEvent.click(row(subject).getByText(subject));
  await screen.findByText(subject === "Umowa" ? "Treść 1" : "Treść 2");
}
async function reply() {
  fireEvent.click(toolbarButton("Odpowiedz"));
  await waitFor(() => openedComposer());
  return openedComposer();
}
const content = (composer: HTMLElement) => within(composer).getByLabelText("Treść");

beforeEach(() => {
  window.location.hash = "";
  window.localStorage.clear();
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  saveDraft.mockReset().mockResolvedValue({ folder: "Drafts", uid: 7, attachments: [] } satisfies DraftResult);
  change.mockReset().mockResolvedValue({ moved: { folder: "Archive", uids: [101] }, permanently: false });
  signOut.mockClear();
});

describe("pisanie obok poczty", () => {
  it("odpowiedź stoi pod wiadomością, zwija się przy innej i wraca z tą samą treścią", async () => {
    await openApp();
    await openMessage("Umowa");
    const composer = await reply();
    expect(composer.closest("article")).not.toBeNull();
    expect(composer).toHaveAttribute("role", "region");
    writeContent(content(composer), "<p>Podpisujemy</p>");

    await openMessage("Dostawa");
    const bar = await screen.findByRole("button", { name: "Rozwiń: Re: Umowa" });
    expect(bar.closest("article")).toBeNull();

    await openMessage("Umowa");
    await waitFor(() => expect(openedComposer().closest("article")).not.toBeNull());
    // To cały czas ten sam element, więc nie ginie ani treść, ani kursor
    expect(openedComposer()).toBe(composer);
    expect(content(composer)).toHaveTextContent("Podpisujemy");
  });

  it("odpowiedź bez zmian znika razem z wiadomością, a ponowne „Odpowiedz” nie zaczyna drugiej", async () => {
    await openApp();
    await openMessage("Umowa");
    const first = await reply();
    expect(await reply()).toBe(first);

    await openMessage("Dostawa");
    await waitFor(() => expect(document.querySelector("[data-composer]")).toBeNull());
    expect(saveDraft).not.toHaveBeenCalled();
  });

  it("pasek i okno wymieniają się miejscami, a rozwinięte jest tylko jedno", async () => {
    await openApp();
    for (const subject of ["Oferta", "Faktura"]) {
      fireEvent.click(screen.getByRole("button", { name: "Napisz" }));
      fireEvent.change(within(openedComposer()).getByLabelText("Temat"), { target: { value: subject } });
    }
    expect(screen.getByRole("dialog", { name: "Faktura" })).toBe(openedComposer());

    fireEvent.click(screen.getByRole("button", { name: "Rozwiń: Oferta" }));
    expect(screen.getByRole("dialog", { name: "Oferta" })).toBe(openedComposer());
    fireEvent.click(within(openedComposer()).getByRole("button", { name: "Zwiń" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getAllByRole("button", { name: /^Rozwiń: / })).toHaveLength(2);
  });

  it("„Otwórz w oknie” zostawia treść, a skróty działają na poczcie, nie z okna pisania", async () => {
    await openApp();
    await openMessage("Umowa");
    const composer = await reply();
    writeContent(content(composer), "<p>Dzień dobry</p>");
    fireEvent.click(within(composer).getByRole("button", { name: "Otwórz w oknie" }));
    expect(screen.getByRole("dialog", { name: "Re: Umowa" })).toBe(composer);
    expect(content(composer)).toHaveTextContent("Dzień dobry");

    fireEvent.keyDown(within(composer).getByRole("button", { name: "Zwiń" }), { key: "e" });
    expect(change).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "e" });
    await waitFor(() =>
      expect(change).toHaveBeenCalledWith("box-1", { folder: "INBOX", uids: [1], action: { type: "archive" } }),
    );
    expect(screen.getByRole("dialog", { name: "Re: Umowa" })).toBe(composer);
  });

  it("wylogowanie zapisuje zaczęte wiadomości, a po błędzie zostawia osobę zalogowaną", async () => {
    await openApp();
    fireEvent.click(screen.getByRole("button", { name: "Napisz" }));
    fireEvent.change(within(openedComposer()).getByLabelText("Temat"), { target: { value: "Oferta" } });
    fireEvent.click(within(openedComposer()).getByRole("button", { name: "Zwiń" }));

    saveDraft.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(screen.getByRole("button", { name: "Wyloguj" }));
    expect(await screen.findByRole("dialog", { name: "Oferta" })).toBeInTheDocument();
    expect(signOut).not.toHaveBeenCalled();

    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Wyloguj" })));
    await waitFor(() => expect(signOut).toHaveBeenCalledTimes(1));
    expect(saveDraft).toHaveBeenCalledTimes(2);
  });
});
