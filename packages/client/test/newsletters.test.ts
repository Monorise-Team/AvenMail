import type { Newsletter, UnsubscribeOption } from "@aven/contracts";
import { describe, expect, it } from "vitest";
import { automaticSteps, newestMessage, newsletterSenders, withoutMessages } from "../src/display/index.js";

const from = (name: string | null, address: string, uids: number[], day: number): Newsletter => ({
  from: { name, address },
  subject: "Nowości",
  date: `2026-12-${String(day).padStart(2, "0")}T10:00:00.000Z`,
  unsubscribe: [{ type: "request", host: "sklep.test" }],
  uids,
  unread: 0,
});
const lists = new Map([
  ["box-1", { newsletters: [from("Sklep Żółty", "oferty@sklep.test", [9, 4], 10)] }],
  ["box-2", { newsletters: [from(null, "Oferty@sklep.test", [3], 20), from("Kursy", "hej@kursy.test", [8, 7], 22)] }],
  ["box-3", undefined],
]);

describe("nadawcy newsletterów", () => {
  it("łączy skrzynki, szuka bez polskich znaków i sortuje", () => {
    expect(newsletterSenders(lists, "count", "").map(({ key }) => key)).toEqual([
      "box-2/hej@kursy.test",
      "box-1/oferty@sklep.test",
      "box-2/oferty@sklep.test",
    ]);
    expect(newsletterSenders(lists, "date", "sklep").map(({ name }) => name)).toEqual([
      "Oferty@sklep.test",
      "Sklep Żółty",
    ]);
    expect(newsletterSenders(lists, "date", "zolty oferty").map(({ accountId }) => accountId)).toEqual(["box-1"]);
  });

  it("nadawca znika ze spisu razem z ostatnią wiadomością", () => {
    const list = lists.get("box-2")!;
    expect(withoutMessages(list, [3, 8]).newsletters.map(({ uids }) => uids)).toEqual([[7]]);
    expect(newestMessage(list.newsletters[1]!, "INBOX")).toEqual({ folder: "INBOX", uid: 8 });
  });

  it("sam wykonuje prośbę i wiadomość, a stronę zostawia osobie", () => {
    const all: UnsubscribeOption[] = [
      { type: "request", host: "sklep.test" },
      { type: "mail", url: "mailto:wypisz@sklep.test" },
      { type: "page", host: "sklep.test", url: "https://sklep.test/u" },
    ];
    const types = (canSend: boolean, unsubscribe = all) =>
      automaticSteps({ unsubscribe }, canSend).map(({ type }) => type);
    expect(types(true)).toEqual(["request", "mail"]);
    expect(types(false)).toEqual(["request"]);
    expect(types(true, all.slice(2))).toEqual([]);
  });
});
