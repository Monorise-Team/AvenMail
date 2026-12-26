import type { MessagePage, MessageSummary } from "@aven/contracts";
import { describe, expect, it } from "vitest";
import {
  changeMailboxes,
  loadMailboxesPage,
  mailboxNames,
  mergeMailboxes,
  nextMailboxesPage,
  rowNumber,
  rowsByMailbox,
  rowSource,
  threadInMailbox,
  type MailboxesPage,
  type MailboxPart,
} from "../src/display/index.js";

const MAX_UID = 2 ** 32 - 1;

const message = (uid: number, day: number, more: Partial<MessageSummary> = {}): MessageSummary => ({
  uid,
  messageId: `<${uid}-${day}@acme.test>`,
  inReplyTo: null,
  references: [],
  subject: `Mail ${uid}`,
  from: { name: "Jan Kowalski", address: "jan@acme.test" },
  to: [],
  date: `2026-12-${String(day).padStart(2, "0")}T10:00:00.000Z`,
  seen: false,
  flagged: false,
  answered: false,
  draft: false,
  hasAttachments: false,
  preview: null,
  size: 100,
  ...more,
});

const part = (accountId: string, messages: MessageSummary[], page: Partial<MessagePage> = {}): MailboxPart => ({
  accountId,
  page: { folder: "INBOX", messages, total: messages.length, page: 1, pageSize: 2, ...page },
  error: null,
});
const refused = (accountId: string): MailboxPart => ({ accountId, page: null, error: "Złe hasło." });
const days = (pages: readonly MailboxesPage[], ids = ["anna", "biuro"]) =>
  mergeMailboxes(pages, ids, true).threads.map(({ latest }) => latest.date.slice(8, 10));

describe("numery wierszy", () => {
  it("pierwsza skrzynka ma zwykłe UID, a następne nie wchodzą na siebie nawet przy największym UID", () => {
    expect(rowNumber(0, 7)).toBe(7);
    expect(rowSource(rowNumber(0, MAX_UID))).toEqual({ mailbox: 0, uid: MAX_UID });
    expect(rowSource(rowNumber(1, 0))).toEqual({ mailbox: 1, uid: 0 });
    expect(rowSource(rowNumber(40, MAX_UID))).toEqual({ mailbox: 40, uid: MAX_UID });
  });

  it("dzieli zaznaczone wiersze na skrzynki", () => {
    expect(rowsByMailbox([rowNumber(1, 5), 5, rowNumber(1, 6), rowNumber(9, 1)], ["anna", "biuro"])).toEqual([
      { accountId: "biuro", uids: [5, 6] },
      { accountId: "anna", uids: [5] },
    ]);
  });
});

describe("łączenie skrzynek", () => {
  it("układa wiadomości od najnowszej i liczy je razem", () => {
    const pages = [{ parts: [part("anna", [message(2, 20), message(1, 10)]), part("biuro", [message(1, 15)])] }];
    const { threads, total, failed } = mergeMailboxes(pages, ["anna", "biuro"], true);
    expect(threads.map(({ latest }) => latest.uid)).toEqual([2, rowNumber(1, 1), 1]);
    expect(total).toBe(3);
    expect(failed).toEqual([]);
  });

  it("nie łączy w jedną rozmowę wiadomości z dwóch skrzynek", () => {
    const first = message(1, 10, { messageId: "<umowa@acme.test>" });
    const reply = message(2, 11, { inReplyTo: "<umowa@acme.test>" });
    const pages = [{ parts: [part("anna", [reply, first]), part("biuro", [message(9, 12, { ...first, uid: 9 })])] }];
    const threads = mergeMailboxes(pages, ["anna", "biuro"], true).threads;
    expect(threads.map(({ messages }) => messages.map(({ uid }) => uid))).toEqual([[2, 1], [rowNumber(1, 9)]]);
    expect(threadInMailbox(threads[1]!).latest.uid).toBe(9);
    expect(threadInMailbox(threads[1]!).messages.map(({ uid }) => uid)).toEqual([9]);
    expect(threadInMailbox(threads[0]!)).toBe(threads[0]);
  });

  it("starsze niż granica skrzynki z dalszym ciągiem czekają na następną stronę", () => {
    const first = {
      parts: [part("anna", [message(9, 20), message(8, 18)], { total: 4 }), part("biuro", [message(1, 5)])],
    };
    expect(days([first])).toEqual(["20", "18"]);
    const next = nextMailboxesPage(first);
    expect(next).toEqual({ page: 2, accountIds: ["anna"] });
    const second = { parts: [part("anna", [message(7, 6), message(6, 4)], { total: 4, page: 2 })] };
    expect(nextMailboxesPage(second)).toBeUndefined();
    expect(days([first, second])).toEqual(["20", "18", "06", "05", "04"]);
  });

  it("skrzynka, która nie odpowiada, nie zatrzymuje pozostałych", () => {
    const first = { parts: [part("anna", [message(9, 20), message(8, 18)], { total: 4 }), refused("biuro")] };
    expect(mergeMailboxes([first], ["anna", "biuro"], true).failed).toEqual([
      { accountId: "biuro", error: "Złe hasło." },
    ]);
    expect(days([first])).toEqual(["20", "18"]);
    // Błąd przy dalszej stronie zostawia to, co już jest, i nie blokuje starszych z drugiej skrzynki
    const both = { parts: [first.parts[0]!, part("biuro", [message(1, 5)])] };
    expect(days([both, { parts: [refused("anna")] }])).toEqual(["20", "18", "05"]);
  });
});

describe("zmiana listy przed odpowiedzią serwera", () => {
  const pages = [{ parts: [part("anna", [message(1, 20)]), part("biuro", [message(1, 19), message(2, 18)])] }];

  it("zabiera wiadomości tylko z jednej skrzynki, także o tym samym UID", () => {
    const [page] = changeMailboxes(pages, "biuro", new Set([1]), { type: "archive" });
    expect(page!.parts.map((item) => item.page?.messages.map(({ uid }) => uid))).toEqual([[1], [2]]);
    expect(page!.parts.map((item) => item.page?.total)).toEqual([1, 1]);
  });

  it("zmienia znaczniki", () => {
    const [page] = changeMailboxes(pages, "anna", new Set([1]), { type: "flags", seen: true });
    expect(page!.parts.map((item) => item.page?.messages[0]?.seen)).toEqual([true, false]);
  });
});

it("krótka nazwa skrzynki zmienia się w adres, gdy pasuje do dwóch", () => {
  const names = mailboxNames([
    { id: "1", email: "Anna@acme.test" },
    { id: "2", email: "biuro@acme.test" },
    { id: "3", email: "anna@poczta.test" },
  ]);
  expect([...names.values()]).toEqual(["Anna@acme.test", "biuro", "anna@poczta.test"]);
});

describe("pobieranie strony ze skrzynek", () => {
  const inboxPage = (messages: MessageSummary[]): MessagePage => ({
    folder: "INBOX",
    messages,
    total: messages.length,
    page: 1,
    pageSize: 50,
  });

  it("zwraca wyniki i opis błędu, gdy zawiedzie jedna ze skrzynek", async () => {
    const okPage = inboxPage([message(1, 10)]);
    const result = await loadMailboxesPage(
      { page: 2, accountIds: ["anna", "biuro"] },
      async (accountId, pageNumber) => {
        expect(pageNumber).toBe(2);
        if (accountId === "biuro") throw new Error("odmowa");
        return okPage;
      },
      (error) => `Błąd: ${error instanceof Error ? error.message : String(error)}`,
    );
    expect(result.parts).toEqual([
      { accountId: "anna", page: okPage, error: null },
      { accountId: "biuro", page: null, error: "Błąd: odmowa" },
    ]);
  });

  it("rzuca pierwszy błąd, gdy zawiodą wszystkie skrzynki", async () => {
    const first = new Error("pierwsza");
    const second = new Error("druga");
    await expect(
      loadMailboxesPage({ page: 1, accountIds: ["anna", "biuro"] }, async (accountId) => {
        throw accountId === "anna" ? first : second;
      }),
    ).rejects.toBe(first);
  });

  it("zwraca wszystkie strony, gdy żadna skrzynka nie zgłosi błędu", async () => {
    const first = inboxPage([message(1, 10)]);
    const second = inboxPage([message(2, 12)]);
    const result = await loadMailboxesPage({ page: 1, accountIds: ["anna", "biuro"] }, async (accountId) =>
      accountId === "anna" ? first : second,
    );
    expect(result.parts).toEqual([
      { accountId: "anna", page: first, error: null },
      { accountId: "biuro", page: second, error: null },
    ]);
  });
});
