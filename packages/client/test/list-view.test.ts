import type { MessageSummary } from "@aven/contracts";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  canShowStarredFirst,
  DEFAULT_LIST_GROUPING,
  filteredSearch,
  filterEmptyState,
  groupingLabel,
  groupList,
  LIST_FILTER_LABELS,
  LIST_FILTERS,
  LIST_GROUPINGS,
  rowNumber,
  SEARCH_MAX_LENGTH,
  STARRED_FIRST_LABEL,
  STARRED_SEARCH,
  visibleThreads,
  withStarred,
  type Thread,
} from "../src/display/index.js";

const thread = (uid: number, overrides: Partial<MessageSummary> = {}): Thread => {
  const message: MessageSummary = {
    uid,
    messageId: `<${uid}@acme.test>`,
    inReplyTo: null,
    references: [],
    subject: `Temat ${uid}`,
    from: { name: "Anna Nowak", address: "anna@acme.test" },
    to: [{ name: "Jan Kowalski", address: "jan@acme.test" }],
    date: "2026-12-20T10:00:00.000Z",
    seen: true,
    flagged: false,
    answered: false,
    draft: false,
    hasAttachments: false,
    preview: null,
    size: 100,
    ...overrides,
  };
  return { latest: message, messages: [message] };
};

const localIso = (year: number, month: number, day: number, hour = 12, minute = 0): string =>
  new Date(year, month - 1, day, hour, minute).toISOString();

describe("widok listy", () => {
  beforeAll(() => {
    vi.stubEnv("TZ", "Europe/Warsaw");
  });

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it("ma stałe listy filtrów i grupowań oraz etykiety zależne od folderu", () => {
    expect(LIST_FILTERS).toEqual(["all", "unread", "starred", "attachments", "read"]);
    expect(LIST_FILTER_LABELS.unread).toBe("Nieprzeczytane");
    expect(LIST_GROUPINGS).toEqual(["date", "sender", "none"]);
    expect(DEFAULT_LIST_GROUPING).toBe("date");
    expect(groupingLabel("date", "inbox")).toBe("Według daty");
    expect(groupingLabel("sender", "inbox")).toBe("Według nadawcy");
    expect(groupingLabel("sender", "sent")).toBe("Według odbiorcy");
    expect(groupingLabel("sender", "drafts")).toBe("Według odbiorcy");
    expect(groupingLabel("none", "sent")).toBe("Bez grup");
    expect(filterEmptyState("unread").title).toBe("Wszystko przeczytane");
    expect(filterEmptyState("starred").description).toBe("W tym folderze nie ma wiadomości z gwiazdką.");
    expect(filterEmptyState("attachments").description).toBe("W tym folderze nie ma wiadomości z załącznikiem.");
    expect(filterEmptyState("read").description).toBe("W tym folderze nie ma przeczytanych wiadomości.");
  });

  it("buduje zapytanie z filtrem na początku i przycina je do limitu", () => {
    expect(filteredSearch("all", null)).toBeNull();
    expect(filteredSearch("all", "   ")).toBeNull();
    expect(filteredSearch("all", " faktura ")).toBe("faktura");
    expect(filteredSearch("unread", null)).toBe("jest:nieprzeczytane");
    expect(filteredSearch("starred", "umowa")).toBe("jest:gwiazdka umowa");
    expect(filteredSearch("attachments", "pdf")).toBe("ma:załącznik pdf");
    expect(filteredSearch("read", "raport")).toBe("jest:przeczytane raport");

    const longQuery = "a".repeat(SEARCH_MAX_LENGTH + 20);
    const combined = filteredSearch("unread", longQuery)!;
    expect(combined.length).toBeLessThanOrEqual(SEARCH_MAX_LENGTH);
    expect(combined.startsWith("jest:nieprzeczytane ")).toBe(true);
  });

  it("grupuje po lokalnych dniach wokół poniedziałku i pierwszego dnia miesiąca", () => {
    // Czwartek 1 października 2026
    const now = new Date(2026, 9, 1, 14, 0);
    const items = [
      thread(1, { date: localIso(2026, 10, 1, 8, 0) }),
      thread(2, { date: localIso(2026, 9, 30, 23, 59) }),
      thread(3, { date: localIso(2026, 9, 28, 0, 1) }),
      thread(4, { date: localIso(2026, 9, 27, 23, 59) }),
      thread(5, { date: localIso(2026, 9, 21, 0, 0) }),
      thread(6, { date: localIso(2026, 9, 20, 12, 0) }),
    ];

    const groups = groupList(items, "date", "inbox", { now });
    expect(groups.map((g) => [g.title, g.threads.map((t) => t.latest.uid)])).toEqual([
      ["Dzisiaj", [1]],
      ["Wczoraj", [2]],
      ["W tym tygodniu", [3]],
      ["W zeszłym tygodniu", [4, 5]],
      ["Wrzesień", [6]],
    ]);
  });

  it("w poniedziałek nie tworzy pustego „W tym tygodniu” i poprawnie przechodzi na przełomie miesiąca i roku", () => {
    // Poniedziałek 19 października 2026
    const monday = new Date(2026, 9, 19, 10, 0);
    const octoberGroups = groupList(
      [
        thread(1, { date: localIso(2026, 10, 19, 9, 0) }),
        thread(2, { date: localIso(2026, 10, 18, 22, 0) }),
        thread(3, { date: localIso(2026, 10, 12, 10, 0) }),
        thread(4, { date: localIso(2026, 10, 11, 20, 0) }),
        thread(5, { date: localIso(2026, 10, 1, 8, 0) }),
        thread(6, { date: localIso(2026, 8, 15, 12, 0) }),
      ],
      "date",
      "inbox",
      { now: monday },
    );
    expect(octoberGroups.map((g) => [g.title, g.threads.map((t) => t.latest.uid)])).toEqual([
      ["Dzisiaj", [1]],
      ["Wczoraj", [2]],
      ["W zeszłym tygodniu", [3]],
      ["W tym miesiącu", [4, 5]],
      ["Sierpień", [6]],
    ]);

    // Czwartek 1 stycznia 2026
    const newYear = new Date(2026, 0, 1, 10, 0);
    const yearGroups = groupList(
      [
        thread(1, { date: localIso(2026, 1, 1, 8, 0) }),
        thread(2, { date: localIso(2025, 12, 31, 23, 0) }),
        thread(3, { date: localIso(2025, 12, 29, 9, 0) }),
        thread(4, { date: localIso(2025, 12, 22, 9, 0) }),
        thread(5, { date: localIso(2025, 12, 21, 9, 0) }),
        thread(6, { date: localIso(2025, 11, 5, 9, 0) }),
      ],
      "date",
      "inbox",
      { now: newYear },
    );
    expect(yearGroups.map((g) => [g.title, g.threads.map((t) => t.latest.uid)])).toEqual([
      ["Dzisiaj", [1]],
      ["Wczoraj", [2]],
      ["W tym tygodniu", [3]],
      ["W zeszłym tygodniu", [4]],
      ["Grudzień 2025", [5]],
      ["Listopad 2025", [6]],
    ]);
  });

  it("liczy dni kalendarzowo przy zmianie czasu letniego i zimowego", () => {
    expect(new Date(2026, 2, 28, 12, 0).getTimezoneOffset()).not.toBe(new Date(2026, 2, 29, 12, 0).getTimezoneOffset());
    // 29 marca 2026: w Polsce przesunięcie z 02:00 na 03:00 (doba ma 23 godziny)
    const afterSpring = new Date(2026, 2, 29, 12, 0);
    const springGroups = groupList(
      [thread(1, { date: localIso(2026, 3, 28, 23, 30) }), thread(2, { date: localIso(2026, 3, 29, 0, 30) })],
      "date",
      "inbox",
      { now: afterSpring },
    );
    expect(springGroups.map((g) => [g.title, g.threads.map((t) => t.latest.uid)])).toEqual([
      ["Dzisiaj", [2]],
      ["Wczoraj", [1]],
    ]);

    // 25 października 2026: cofnięcie z 03:00 na 02:00 (doba ma 25 godzin)
    const afterAutumn = new Date(2026, 9, 25, 23, 30);
    const autumnGroups = groupList(
      [thread(1, { date: localIso(2026, 10, 25, 0, 15) }), thread(2, { date: localIso(2026, 10, 24, 23, 45) })],
      "date",
      "inbox",
      { now: afterAutumn },
    );
    expect(autumnGroups.map((g) => [g.title, g.threads.map((t) => t.latest.uid)])).toEqual([
      ["Dzisiaj", [1]],
      ["Wczoraj", [2]],
    ]);
  });

  it("daje przyszłe daty do „Dzisiaj”, błędne na koniec jako „Bez daty” i nie dubluje grup", () => {
    const now = new Date(2026, 11, 20, 12, 0);
    const msg1 = { ...thread(1, { date: localIso(2026, 12, 25, 9, 0), seen: false }).latest };
    const msg2 = { ...thread(2, { date: localIso(2026, 12, 20, 8, 0), seen: false }).latest };
    const multiUnread: Thread = { latest: msg1, messages: [msg1, msg2] };

    const groups = groupList(
      [
        thread(3, { date: "nie-data", seen: false }),
        thread(4, { date: localIso(2026, 12, 19, 10, 0), seen: true }),
        multiUnread,
        thread(5, { date: localIso(2026, 12, 19, 8, 0), seen: false }),
        thread(6, { date: "", seen: true }),
        thread(7, { date: localIso(2026, 12, 20, 9, 0), seen: true }),
      ],
      "date",
      "inbox",
      { now },
    );

    expect(groups.map((g) => ({ title: g.title, uids: g.threads.map((t) => t.latest.uid), unread: g.unread }))).toEqual(
      [
        { title: "Dzisiaj", uids: [1, 7], unread: 1 },
        { title: "Wczoraj", uids: [4, 5], unread: 1 },
        { title: "Bez daty", uids: [3, 6], unread: 1 },
      ],
    );
  });

  it("grupuje po nadawcy bez rozróżniania wielkości liter i po odbiorcy w Wysłanych", () => {
    const items = [
      thread(1, {
        from: { name: "Anna Nowak", address: "Anna@Acme.test" },
        to: [{ name: "Jan Kowalski", address: "jan@acme.test" }],
        seen: false,
      }),
      thread(2, {
        from: { name: "Piotr Zieliński", address: "piotr@acme.test" },
        to: [{ name: "Ewa Maj", address: "EWA@acme.test" }],
        seen: true,
      }),
      thread(3, {
        from: { name: "A. Nowak", address: "anna@acme.test" },
        to: [{ name: "Jan Kowalski", address: "JAN@acme.test" }],
        seen: false,
      }),
    ];

    const bySender = groupList(items, "sender", "inbox");
    expect(
      bySender.map((g) => ({ id: g.id, title: g.title, uids: g.threads.map((t) => t.latest.uid), unread: g.unread })),
    ).toEqual([
      { id: "sender:anna@acme.test", title: "Anna Nowak", uids: [1, 3], unread: 2 },
      { id: "sender:piotr@acme.test", title: "Piotr Zieliński", uids: [2], unread: 0 },
    ]);

    const byRecipient = groupList(items, "sender", "sent");
    expect(byRecipient.map((g) => ({ id: g.id, title: g.title, uids: g.threads.map((t) => t.latest.uid) }))).toEqual([
      { id: "sender:jan@acme.test", title: "Jan Kowalski", uids: [1, 3] },
      { id: "sender:ewa@acme.test", title: "Ewa Maj", uids: [2] },
    ]);
  });

  it("zwraca jedną grupę bez tytułu dla „none”, pustą tablicę bez wiadomości i pomija zwinięte", () => {
    expect(groupList([], "date", "inbox")).toEqual([]);
    const items = [thread(1, { seen: false }), thread(2, { seen: true })];
    const flat = groupList(items, "none", "inbox");
    expect(flat).toHaveLength(1);
    expect(flat[0]).toMatchObject({ id: "all", title: "", unread: 1 });
    expect(flat[0]!.threads.map((t) => t.latest.uid)).toEqual([1, 2]);

    const groups = groupList(
      [
        thread(1, { from: { name: "Anna", address: "anna@acme.test" } }),
        thread(2, { from: { name: "Jan", address: "jan@acme.test" } }),
        thread(3, { from: { name: "Anna", address: "anna@acme.test" } }),
      ],
      "sender",
      "inbox",
    );
    expect(visibleThreads(groups, (group) => group.id === "sender:anna@acme.test").map((t) => t.latest.uid)).toEqual([
      2,
    ]);
  });

  it("sprawdza, kiedy wolno pokazać „Z gwiazdką na górze” i dzieli zapytanie z filtrem", () => {
    expect(STARRED_FIRST_LABEL).toBe("Z gwiazdką na górze");
    expect(STARRED_SEARCH).toBe(filteredSearch("starred", null));

    for (const role of ["inbox", "sent", "archive", "all", null, undefined] as const) {
      expect(canShowStarredFirst(role)).toBe(true);
      expect(canShowStarredFirst(role, "all", null)).toBe(true);
      expect(canShowStarredFirst(role, "all", "   ")).toBe(true);
      expect(canShowStarredFirst(role, "unread", null)).toBe(false);
      expect(canShowStarredFirst(role, "starred", null)).toBe(false);
      expect(canShowStarredFirst(role, "all", "faktura")).toBe(false);
    }
    for (const role of ["drafts", "junk", "trash"] as const) {
      expect(canShowStarredFirst(role)).toBe(false);
      expect(canShowStarredFirst(role, "all", null)).toBe(false);
    }
  });

  it("dopisuje starsze wiadomości z gwiazdką, łączy odpowiedzi w obrębie skrzynki i zachowuje referencję", () => {
    const newer = thread(10, { date: "2026-12-20T12:00:00.000Z" });
    const reply = thread(20, {
      messageId: "<reply@acme.test>",
      inReplyTo: "<old@acme.test>",
      references: ["<old@acme.test>"],
      date: "2026-12-19T12:00:00.000Z",
    });
    const oldStarred = thread(1, {
      messageId: "<old@acme.test>",
      date: "2025-11-01T10:00:00.000Z",
      flagged: true,
    });
    const standaloneStarred = thread(2, {
      messageId: "<alone@acme.test>",
      date: "2025-10-01T10:00:00.000Z",
      flagged: true,
    });
    const lostStar = thread(3, {
      messageId: "<lost@acme.test>",
      date: "2025-09-01T10:00:00.000Z",
      flagged: false,
    });
    const rows = [newer, reply];

    // Bez nowych wiadomości z gwiazdką zwraca dokładnie tę samą tablicę
    expect(withStarred(rows, [], true)).toBe(rows);
    expect(withStarred(rows, [lostStar], true)).toBe(rows);
    expect(withStarred(rows, [thread(10, { flagged: true })], true)).toBe(rows);
    expect(withStarred(rows, null, true)).toBe(rows);

    // Z grupowaniem stara wiadomość łączy się z odpowiedzią na jej miejscu, a osobna idzie na koniec
    const merged = withStarred(rows, [oldStarred, standaloneStarred, lostStar], true);
    expect(merged.map((item) => item.messages.map((m) => m.uid))).toEqual([[10], [20, 1], [2]]);
    // Wiersz bez dopisanych wiadomości zostaje tym samym obiektem
    expect(merged[0]).toBe(newer);

    // Bez grupowania każda dodana wiadomość jest osobnym wierszem na końcu
    const flat = withStarred(rows, [oldStarred, standaloneStarred, lostStar, oldStarred], false);
    expect(flat.map((item) => item.messages.map((m) => m.uid))).toEqual([[10], [20], [1], [2]]);

    // Dwie skrzynki o tym samym Message-ID nie łączą się
    const box0Reply = thread(rowNumber(0, 20), {
      messageId: "<reply0@acme.test>",
      inReplyTo: "<same@acme.test>",
      references: ["<same@acme.test>"],
      date: "2026-12-19T12:00:00.000Z",
    });
    const box1Other = thread(rowNumber(1, 30), {
      messageId: "<other1@acme.test>",
      date: "2026-12-18T12:00:00.000Z",
    });
    const box1Starred = thread(rowNumber(1, 5), {
      messageId: "<same@acme.test>",
      date: "2025-11-01T10:00:00.000Z",
      flagged: true,
    });
    const box0Starred = thread(rowNumber(0, 6), {
      messageId: "<same@acme.test>",
      date: "2025-11-02T10:00:00.000Z",
      flagged: true,
    });
    const cross = withStarred([box0Reply, box1Other], [box1Starred, box0Starred], true);
    expect(cross.map((item) => item.messages.map((m) => m.uid))).toEqual([
      [rowNumber(0, 20), rowNumber(0, 6)],
      [rowNumber(1, 30)],
      [rowNumber(1, 5)],
    ]);
  });

  it("ustawia grupę „Z gwiazdką” jako pierwszą we wszystkich grupowaniach i nie zmienia listy bez gwiazdek", () => {
    const now = new Date(2026, 11, 20, 12, 0);
    const plain = [
      thread(1, { date: localIso(2026, 12, 20, 10, 0), seen: false }),
      thread(2, { date: localIso(2026, 12, 19, 10, 0), seen: true }),
    ];
    expect(groupList(plain, "date", "inbox", { now, starredFirst: true })).toEqual(
      groupList(plain, "date", "inbox", { now }),
    );
    expect(groupList(plain, "sender", "inbox", { starredFirst: true })).toEqual(groupList(plain, "sender", "inbox"));
    expect(groupList(plain, "none", "inbox", { starredFirst: true })).toEqual(groupList(plain, "none", "inbox"));

    const olderMsg = thread(11, {
      date: localIso(2026, 12, 10, 9, 0),
      flagged: true,
      seen: false,
    }).latest;
    const newerReply = thread(12, {
      date: localIso(2026, 12, 19, 15, 0),
      flagged: false,
      seen: true,
    }).latest;
    const starredConversation: Thread = { latest: newerReply, messages: [newerReply, olderMsg] };
    const starredNewest = thread(13, {
      date: localIso(2026, 12, 20, 11, 0),
      flagged: true,
      seen: true,
      from: { name: "Ewa Maj", address: "ewa@acme.test" },
    });
    const starredOldest = thread(14, {
      date: localIso(2026, 12, 1, 8, 0),
      flagged: true,
      seen: false,
      from: { name: "Piotr Lis", address: "piotr@acme.test" },
    });
    const regular = thread(15, {
      date: localIso(2026, 12, 20, 9, 0),
      seen: false,
      from: { name: "Jan Kowalski", address: "jan@acme.test" },
    });
    const all = [regular, starredOldest, starredConversation, starredNewest];

    const byDate = groupList(all, "date", "inbox", { now, starredFirst: true });
    expect(
      byDate.map((g) => ({ id: g.id, title: g.title, uids: g.threads.map((t) => t.latest.uid), unread: g.unread })),
    ).toEqual([
      { id: "starred", title: "Z gwiazdką", uids: [13, 12, 14], unread: 2 },
      { id: "today", title: "Dzisiaj", uids: [15], unread: 1 },
    ]);

    const bySender = groupList(all, "sender", "inbox", { now, starredFirst: true });
    expect(bySender.map((g) => ({ id: g.id, title: g.title, uids: g.threads.map((t) => t.latest.uid) }))).toEqual([
      { id: "starred", title: "Z gwiazdką", uids: [13, 12, 14] },
      { id: "sender:jan@acme.test", title: "Jan Kowalski", uids: [15] },
    ]);

    const flat = groupList(all, "none", "inbox", { now, starredFirst: true });
    expect(
      flat.map((g) => ({ id: g.id, title: g.title, uids: g.threads.map((t) => t.latest.uid), unread: g.unread })),
    ).toEqual([
      { id: "starred", title: "Z gwiazdką", uids: [13, 12, 14], unread: 2 },
      { id: "all", title: "Pozostałe", uids: [15], unread: 1 },
    ]);

    // Gdy wszystkie rozmowy mają gwiazdkę, nie tworzy pustej grupy „Pozostałe”
    const onlyStarred = groupList([starredOldest, starredNewest], "none", "inbox", { now, starredFirst: true });
    expect(onlyStarred.map((g) => ({ id: g.id, title: g.title, uids: g.threads.map((t) => t.latest.uid) }))).toEqual([
      { id: "starred", title: "Z gwiazdką", uids: [13, 14] },
    ]);
  });
});
