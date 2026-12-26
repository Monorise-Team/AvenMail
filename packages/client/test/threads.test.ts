import type { MessageSummary } from "@aven/contracts";
import { describe, expect, it } from "vitest";
import { groupThreads, mayHaveThread, threadSenders } from "../src/display/index.js";

const msg = (uid: number, overrides: Partial<MessageSummary> = {}): MessageSummary => ({
  uid,
  messageId: `<${uid}@acme.test>`,
  inReplyTo: null,
  references: [],
  subject: `Temat ${uid}`,
  from: { name: "Anna Nowak", address: "anna@acme.test" },
  to: [{ name: "Jan Kowalski", address: "jan@acme.test" }],
  date: `2026-12-20T10:0${uid}:00.000Z`,
  seen: true,
  flagged: false,
  answered: false,
  draft: false,
  hasAttachments: false,
  preview: null,
  size: 100,
  ...overrides,
});

describe("grupowanie rozmów", () => {
  it("łączy wiadomości po References niezależnie od kolejności wejściowej", () => {
    const first = msg(1, { date: "2026-12-20T10:01:00.000Z", subject: "Dostawa" });
    const second = msg(2, {
      date: "2026-12-20T10:02:00.000Z",
      subject: "Re: Dostawa",
      inReplyTo: "<1@acme.test>",
      references: ["<1@acme.test>"],
    });
    const third = msg(3, {
      date: "2026-12-20T10:03:00.000Z",
      subject: "Re: Dostawa",
      inReplyTo: "<2@acme.test>",
      references: ["<1@acme.test>", "<2@acme.test>"],
    });

    const threads = groupThreads([second, third, first]);
    expect(threads).toHaveLength(1);
    expect(threads[0]!.latest.uid).toBe(3);
    expect(threads[0]!.messages.map((item) => item.uid)).toEqual([3, 2, 1]);
  });

  it("łączy wiadomości mimo luki w łańcuchu (brakującej środkowej wiadomości)", () => {
    const first = msg(1, { date: "2026-12-20T10:01:00.000Z" });
    const third = msg(3, {
      date: "2026-12-20T10:03:00.000Z",
      inReplyTo: "<missing-2@acme.test>",
      references: ["<1@acme.test>", "<missing-2@acme.test>"],
    });
    const fourth = msg(4, {
      date: "2026-12-20T10:04:00.000Z",
      inReplyTo: "<3@acme.test>",
      references: ["<missing-2@acme.test>", "<3@acme.test>"],
    });

    const threads = groupThreads([fourth, first, third]);
    expect(threads).toHaveLength(1);
    expect(threads[0]!.messages.map((item) => item.uid)).toEqual([4, 3, 1]);
  });

  it("nie grupuje osobnych wiadomości o tym samym temacie", () => {
    const invoice1 = msg(1, { subject: "Faktura", date: "2026-12-20T10:01:00.000Z" });
    const invoice2 = msg(2, { subject: "Faktura", date: "2026-12-20T10:02:00.000Z" });

    const threads = groupThreads([invoice2, invoice1]);
    expect(threads).toHaveLength(2);
    expect(threads.map((thread) => thread.latest.uid)).toEqual([2, 1]);
  });

  it("nigdy nie grupuje wersji roboczych", () => {
    const original = msg(1, { date: "2026-12-20T10:01:00.000Z" });
    const draft = msg(2, {
      draft: true,
      date: "2026-12-20T10:02:00.000Z",
      inReplyTo: "<1@acme.test>",
      references: ["<1@acme.test>"],
    });

    const threads = groupThreads([draft, original]);
    expect(threads).toHaveLength(2);
    expect(threads.map((thread) => thread.latest.uid)).toEqual([2, 1]);
  });

  it("zachowuje kolejność według miejsca najnowszej wiadomości na wejściu", () => {
    const a1 = msg(1, { date: "2026-12-20T10:01:00.000Z" });
    const a3 = msg(3, { date: "2026-12-20T10:03:00.000Z", references: ["<1@acme.test>"] });
    const b2 = msg(2, { date: "2026-12-20T10:02:00.000Z" });

    const threads = groupThreads([b2, a3, a1]);
    expect(threads.map((thread) => thread.latest.uid)).toEqual([2, 3]);
  });

  it("wypisuje unikalnych nadawców od najstarszej wiadomości, a w Wysłanych odbiorców", () => {
    const m1 = msg(1, {
      date: "2026-12-20T10:01:00.000Z",
      from: { name: "Anna Nowak", address: "anna@acme.test" },
      to: [{ name: "Jan Kowalski", address: "jan@acme.test" }],
    });
    const m2 = msg(2, {
      date: "2026-12-20T10:02:00.000Z",
      references: ["<1@acme.test>"],
      from: { name: "Jan Kowalski", address: "jan@acme.test" },
      to: [{ name: "Ewa Maj", address: "ewa@acme.test" }],
    });
    const m3 = msg(3, {
      date: "2026-12-20T10:03:00.000Z",
      references: ["<1@acme.test>", "<2@acme.test>"],
      from: { name: "Anna Nowak", address: "ANNA@acme.test" },
      to: [{ name: "Jan Kowalski", address: "jan@acme.test" }],
    });

    const thread = groupThreads([m3, m2, m1])[0]!;
    expect(threadSenders(thread, "inbox")).toBe("Anna Nowak, Jan Kowalski");
    expect(threadSenders(thread, "sent")).toBe("Do: Jan Kowalski, Ewa Maj");
    expect(threadSenders({ latest: m1, messages: [m1] }, "sent")).toBe("Do: Jan Kowalski");
  });

  it("sprawdza, czy warto pytać serwer o resztę rozmowy", () => {
    const newsletter = msg(1);
    const singleGroup = { latest: newsletter, messages: [newsletter] };
    expect(mayHaveThread(newsletter, singleGroup)).toBe(false);
    expect(mayHaveThread(msg(2, { inReplyTo: "<1@acme.test>" }))).toBe(true);
    expect(mayHaveThread(msg(3, { references: ["<1@acme.test>"] }))).toBe(true);
    expect(mayHaveThread(msg(4, { answered: true }))).toBe(true);
    expect(mayHaveThread(newsletter, { latest: newsletter, messages: [newsletter, msg(5)] })).toBe(true);
    expect(mayHaveThread(msg(6, { draft: true, inReplyTo: "<1@acme.test>", answered: true }))).toBe(false);
  });
});
