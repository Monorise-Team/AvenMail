import type { Folder, Newsletter, UnsubscribeOption } from "@aven/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  automaticSteps,
  leaveSenders,
  messagesOf,
  newestMessage,
  newsletterFolders,
  newsletterSenders,
  withoutMessages,
  type AutomaticStep,
} from "../src/display/index.js";
import { ApiError } from "../src/index.js";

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

  it("opisuje liczbę wiadomości i nieprzeczytanych", () => {
    expect(messagesOf({ uids: [1], unread: 0 })).toBe("1 wiadomość");
    expect(messagesOf({ uids: [1, 2], unread: 0 })).toBe("2 wiadomości");
    expect(messagesOf({ uids: [1, 2, 3], unread: 2 })).toBe("3 wiadomości, nieprzeczytane: 2");
  });

  it("pomija Wysłane, Wersje robocze, Spam i Kosz w wyborze folderu", () => {
    const folders: Folder[] = [
      { path: "INBOX", name: "INBOX", role: "inbox", unread: 0, total: 0, delimiter: "/" },
      { path: "Sent", name: "Sent", role: "sent", unread: 0, total: 0, delimiter: "/" },
      { path: "Drafts", name: "Drafts", role: "drafts", unread: 0, total: 0, delimiter: "/" },
      { path: "Archive", name: "Archive", role: "archive", unread: 0, total: 0, delimiter: "/" },
      { path: "Junk", name: "Junk", role: "junk", unread: 0, total: 0, delimiter: "/" },
      { path: "Trash", name: "Trash", role: "trash", unread: 0, total: 0, delimiter: "/" },
      { path: "Klienci", name: "Klienci", role: null, unread: 0, total: 0, delimiter: "/" },
    ];
    expect(newsletterFolders(folders).map(({ folder }) => folder.path)).toEqual(["INBOX", "Archive", "Klienci"]);
  });
});

describe("wypisywanie z wielu list", () => {
  const twoSteps = automaticSteps(
    {
      unsubscribe: [
        { type: "request", host: "sklep.test" },
        { type: "mail", url: "mailto:wypisz@sklep.test" },
      ],
    },
    true,
  );
  const sender = (key: string, name: string) => ({ key, name });

  it("po odmowie nadawcy próbuje wysłać wiadomość", async () => {
    const refusedError = new ApiError(502, { code: "UNSUBSCRIBE_FAILED", message: "", details: [] });
    const progress: [number, number][] = [];
    const leftKeys: string[] = [];
    const perform = vi.fn(async (_sender, step) => {
      if (step.type === "request") throw refusedError;
    });

    const result = await leaveSenders({
      plan: [{ sender: sender("a", "Sklep"), steps: twoSteps }],
      perform,
      onProgress: (current, total) => progress.push([current, total]),
      onLeft: (item) => leftKeys.push(item.key),
    });

    expect(result).toEqual({ left: 1, refused: [] });
    expect(perform.mock.calls.map(([, step]) => step.type)).toEqual(["request", "mail"]);
    expect(progress).toEqual([[1, 1]]);
    expect(leftKeys).toEqual(["a"]);
  });

  it("przy innym błędzie nie wysyła wiadomości", async () => {
    const timeout = new ApiError(504, { code: "MAIL_TIMEOUT", message: "", details: [] });
    const onLeft = vi.fn();
    const perform = vi.fn(async (_sender: { key: string; name: string }, _step: AutomaticStep) => {
      throw timeout;
    });

    const result = await leaveSenders({
      plan: [{ sender: sender("a", "Sklep"), steps: twoSteps }],
      perform,
      onLeft,
    });

    expect(result).toEqual({ left: 0, refused: ["Sklep"] });
    expect(perform.mock.calls.map(([, step]) => step.type)).toEqual(["request"]);
    expect(onLeft).not.toHaveBeenCalled();
  });

  it("po zatrzymaniu zostawia pozostałych nadawców", async () => {
    let stopped = false;
    const called: string[] = [];
    const onLeft = vi.fn();

    const result = await leaveSenders({
      plan: [
        { sender: sender("a", "Sklep"), steps: twoSteps.slice(0, 1) },
        { sender: sender("b", "Portal"), steps: twoSteps.slice(0, 1) },
        { sender: sender("c", "Kursy"), steps: twoSteps.slice(0, 1) },
      ],
      perform: async (item) => {
        called.push(item.key);
        stopped = true;
      },
      onLeft,
      isStopped: () => stopped,
    });

    expect(result).toEqual({ left: 1, refused: [] });
    expect(called).toEqual(["a"]);
    expect(onLeft).toHaveBeenCalledTimes(1);
    expect(onLeft).toHaveBeenCalledWith({ key: "a", name: "Sklep" });
  });
});
