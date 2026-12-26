import type { Thread } from "@aven/client/display";
import type { Folder, MessagePage, MessageSummary, ThreadMessage } from "@aven/contracts";
import { describe, expect, it } from "vitest";
import {
  actionTargetUids,
  findThreadGroup,
  folderHint,
  threadPosition,
  threadPositionLabel,
  threadsForFolder,
  uniqueMessages,
  unreadUidsOnOpen,
} from "../src/threads";

const summary = (uid: number, overrides: Partial<MessageSummary> = {}): MessageSummary => ({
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

const item = (folder: string, uid: number, overrides: Partial<MessageSummary> = {}): ThreadMessage => ({
  ...summary(uid, overrides),
  folder,
});

const page = (folder: string, messages: MessageSummary[], number = 1): MessagePage => ({
  folder,
  messages,
  total: messages.length,
  page: number,
  pageSize: 50,
});

const folders: Folder[] = [
  { path: "INBOX", name: "INBOX", role: "inbox", delimiter: "/", total: 2, unread: 1 },
  { path: "Sent", name: "Sent", role: "sent", delimiter: "/", total: 1, unread: 0 },
  { path: "Klienci", name: "Klienci", role: null, delimiter: "/", total: 3, unread: 0 },
];

describe("rozmowy na telefonie", () => {
  it("grupuje wiadomości poza Wersjami roboczymi i przy włączonym ustawieniu", () => {
    const m1 = summary(1);
    const m2 = summary(2, { inReplyTo: "<1@acme.test>", references: ["<1@acme.test>"] });

    expect(threadsForFolder([m2, m1], true, "inbox")).toHaveLength(1);
    expect(threadsForFolder([m2, m1], false, "inbox")).toHaveLength(2);
    expect(threadsForFolder([m2, m1], true, "drafts")).toHaveLength(2);
  });

  it("odnajduje grupę w zapisanych stronach i usuwa duplikaty między stronami", () => {
    const m1 = summary(1);
    const m2 = summary(2, { inReplyTo: "<1@acme.test>", references: ["<1@acme.test>"] });
    const pages = [page("INBOX", [m2], 1), page("INBOX", [m2, m1], 2)];

    expect(uniqueMessages(pages).map((entry) => entry.uid)).toEqual([2, 1]);
    expect(findThreadGroup([pages], 1, true, "inbox")?.messages.map((entry) => entry.uid)).toEqual([2, 1]);
    expect(findThreadGroup([pages], 1, false, "inbox")).toBeNull();
    expect(findThreadGroup([pages], 1, true, "drafts")).toBeNull();
    expect(findThreadGroup([pages], 99, true, "inbox")).toBeNull();
  });

  it("wylicza pozycję i sąsiadów z uwzględnieniem folderu", () => {
    const items = [item("INBOX", 10), item("Sent", 10), item("INBOX", 20)];

    expect(threadPosition(undefined, { folder: "INBOX", uid: 10 })).toBeNull();
    expect(threadPosition([item("INBOX", 10)], { folder: "INBOX", uid: 10 })).toBeNull();
    expect(threadPosition(items, { folder: "Archive", uid: 10 })).toBeNull();

    const first = threadPosition(items, { folder: "INBOX", uid: 10 });
    expect(first).toEqual({ index: 1, total: 3, older: null, newer: items[1] });
    expect(threadPositionLabel(first!)).toBe("1 z 3 w rozmowie");

    const middle = threadPosition(items, { folder: "Sent", uid: 10 });
    expect(middle).toEqual({ index: 2, total: 3, older: items[0], newer: items[2] });
    expect(threadPositionLabel(middle!)).toBe("2 z 3 w rozmowie");

    const last = threadPosition(items, { folder: "INBOX", uid: 20 });
    expect(last).toEqual({ index: 3, total: 3, older: items[1], newer: null });
  });

  it("wybiera wiadomości do przeniesienia albo usunięcia", () => {
    const m1 = summary(1);
    const m2 = summary(2);
    const group: Thread = { latest: m2, messages: [m2, m1] };

    expect(
      actionTargetUids({
        folder: "INBOX",
        originFolder: "INBOX",
        uid: 2,
        groupThreads: true,
        folderRole: "inbox",
        group,
      }),
    ).toEqual([2, 1]);
    expect(
      actionTargetUids({
        folder: "Sent",
        originFolder: "INBOX",
        uid: 2,
        groupThreads: true,
        folderRole: "sent",
        group,
      }),
    ).toEqual([2]);
    expect(
      actionTargetUids({
        folder: "INBOX",
        originFolder: "INBOX",
        uid: 2,
        groupThreads: false,
        folderRole: "inbox",
        group,
      }),
    ).toEqual([2]);
    expect(
      actionTargetUids({
        folder: "INBOX",
        originFolder: "INBOX",
        uid: 2,
        groupThreads: true,
        folderRole: "drafts",
        group,
      }),
    ).toEqual([2]);
    expect(
      actionTargetUids({
        folder: "INBOX",
        originFolder: "INBOX",
        uid: 2,
        groupThreads: true,
        folderRole: "inbox",
        group: { latest: m2, messages: [m2] },
      }),
    ).toEqual([2]);
    expect(
      actionTargetUids({
        folder: "INBOX",
        originFolder: "INBOX",
        uid: 9,
        groupThreads: true,
        folderRole: "inbox",
        group,
      }),
    ).toEqual([9]);
  });

  it("zbiera nieprzeczytane wiadomości wątku tylko w folderze wejściowym", () => {
    const m1 = summary(1, { seen: false });
    const m2 = summary(2, { seen: true });
    const m3 = summary(3, { seen: false });
    const group: Thread = { latest: m3, messages: [m3, m2, m1] };

    expect(
      unreadUidsOnOpen({
        message: m3,
        folder: "INBOX",
        originFolder: "INBOX",
        groupThreads: true,
        folderRole: "inbox",
        group,
      }),
    ).toEqual([3, 1]);
    expect(
      unreadUidsOnOpen({
        message: m2,
        folder: "INBOX",
        originFolder: "INBOX",
        groupThreads: true,
        folderRole: "inbox",
        group,
      }),
    ).toEqual([3, 1]);
    expect(
      unreadUidsOnOpen({
        message: m3,
        folder: "Sent",
        originFolder: "INBOX",
        groupThreads: true,
        folderRole: "sent",
        group,
      }),
    ).toEqual([3]);
    expect(
      unreadUidsOnOpen({
        message: m3,
        folder: "INBOX",
        originFolder: "INBOX",
        groupThreads: false,
        folderRole: "inbox",
        group,
      }),
    ).toEqual([3]);
  });

  it("opisuje folder wiadomości różny od folderu wejściowego", () => {
    expect(folderHint(folders, "INBOX", "INBOX")).toBeNull();
    expect(folderHint(folders, "Sent", "INBOX")).toBe("Wysłane");
    expect(folderHint(folders, "Klienci", "INBOX")).toBe("Klienci");
    expect(folderHint(folders, "Inny", "INBOX")).toBe("Inny");
  });
});
