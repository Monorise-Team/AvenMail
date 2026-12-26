import type { Folder, MessagePage, MessageSummary } from "@aven/contracts";
import { describe, expect, it } from "vitest";
import { changePages, movedLabel, moveTargets, removesPermanently } from "../src/display/index.js";

const folder = (path: string, role: Folder["role"] = null): Folder => ({
  path,
  name: path,
  delimiter: "/",
  role,
  unread: 0,
  total: 0,
});

const folders = [folder("INBOX", "inbox"), folder("Star", "flagged"), folder("Trash", "trash"), folder("Faktury")];

const message = (uid: number): MessageSummary => ({
  uid,
  messageId: null,
  inReplyTo: null,
  references: [],
  subject: `Mail ${uid}`,
  from: null,
  to: [],
  date: "2026-12-20T10:00:00.000Z",
  seen: false,
  flagged: false,
  answered: false,
  draft: false,
  hasAttachments: false,
  preview: null,
  size: 1,
});

const page = (number: number, uids: number[]): MessagePage => ({
  folder: "INBOX",
  messages: uids.map(message),
  total: 4,
  page: number,
  pageSize: 2,
});

describe("działania na wiadomościach", () => {
  it("proponuje tylko foldery, do których da się przenieść", () => {
    expect(moveTargets(folders, "INBOX").map(({ folder: { path } }) => path)).toEqual(["Trash", "Faktury"]);
  });

  it("wie, kiedy usunięcie jest na stałe", () => {
    expect(removesPermanently(folders, "INBOX")).toBe(false);
    expect(removesPermanently(folders, "Trash")).toBe(true);
    expect(removesPermanently([folder("INBOX", "inbox")], "INBOX")).toBe(true);
  });

  it("zmienia listę od razu, także na dalszych stronach", () => {
    const pages = [page(1, [9, 8]), page(2, [7, 6])];
    const read = changePages(pages, new Set([8, 7]), { type: "flags", seen: true });
    expect(read.flatMap(({ messages }) => messages.filter(({ seen }) => seen).map(({ uid }) => uid))).toEqual([8, 7]);
    const moved = changePages(pages, new Set([8, 7]), { type: "archive" });
    expect(moved.map(({ total, messages }) => [total, messages.map(({ uid }) => uid)])).toEqual([
      [2, [9]],
      [2, [6]],
    ]);
  });

  it("mówi, co się stało", () => {
    expect(movedLabel(1, "Kosz")).toBe("Przeniesiono wiadomość do folderu „Kosz”");
    expect(movedLabel(12, "Archiwum")).toBe("Przeniesiono 12 wiadomości do folderu „Archiwum”");
  });
});
