import type { FilesPage, MessageFiles } from "@aven/contracts";
import { describe, expect, it } from "vitest";
import {
  filePerson,
  filterFiles,
  groupByDate,
  mergeFiles,
  periodStart,
  type MailboxesPage,
} from "../src/display/index.js";

const anna = { name: "Anna Nowak", address: "anna@acme.test" };
const jan = { name: "Jan Kowalski", address: "jan@acme.test" };

const message = (uid: number, day: number, names: string[], more: Partial<MessageFiles> = {}): MessageFiles => ({
  folder: "INBOX",
  uid,
  subject: `Mail ${uid}`,
  from: jan,
  to: [anna],
  date: `2026-12-${String(day).padStart(2, "0")}T10:00:00.000Z`,
  files: names.map((filename, index) => ({
    id: String(index + 2),
    filename,
    contentType: "application/octet-stream",
    size: 100,
  })),
  ...more,
});
const part = (accountId: string, messages: MessageFiles[], page: Partial<FilesPage> = {}) => ({
  accountId,
  page: { messages, total: messages.length, page: 1, pageSize: 2, ...page },
  error: null,
});
const names = (pages: MailboxesPage<FilesPage>[], ids = ["anna", "biuro"]) =>
  mergeFiles(pages, ids).files.map(({ file }) => file.name);

describe("spis plików z kilku skrzynek", () => {
  it("układa pliki od najnowszych i odróżnia te same numery wiadomości w dwóch skrzynkach", () => {
    const { files } = mergeFiles(
      [
        {
          parts: [
            part("anna", [message(7, 20, ["a.pdf", "b.pdf"])]),
            part("biuro", [message(7, 22, ["c.pdf"]), message(3, 2, ["d.pdf"])]),
          ],
        },
      ],
      ["anna", "biuro"],
    );
    expect(files.map(({ accountId, file }) => `${accountId}:${file.name}`)).toEqual([
      "biuro:c.pdf",
      "anna:a.pdf",
      "anna:b.pdf",
      "biuro:d.pdf",
    ]);
    expect(new Set(files.map(({ file }) => file.key)).size).toBe(4);
    expect(files[1]!.file.source).toEqual({ folder: "INBOX", uid: 7, id: "2" });
  });

  it("starsze pliki czekają na dalsze strony drugiej skrzynki, a powtórzona wiadomość jest raz", () => {
    const first = {
      parts: [
        part("anna", [message(9, 20, ["a.pdf"]), message(8, 18, ["b.pdf"])], { total: 4 }),
        part("biuro", [message(2, 19, ["c.pdf"]), message(1, 5, ["d.pdf"])]),
      ],
    };
    expect(names([first])).toEqual(["a.pdf", "c.pdf", "b.pdf"]);
    const second = {
      parts: [part("anna", [message(8, 18, ["b.pdf"]), message(4, 3, ["e.pdf"])], { total: 4, page: 2 })],
    };
    expect(names([first, second])).toEqual(["a.pdf", "c.pdf", "b.pdf", "d.pdf", "e.pdf"]);
  });

  it("pokazuje pliki pozostałych skrzynek i mówi, która nie odpowiedziała", () => {
    const pages = [
      {
        parts: [part("anna", [message(1, 20, ["a.pdf"])]), { accountId: "biuro", page: null, error: "Złe hasło." }],
      },
    ];
    const library = mergeFiles(pages, ["anna", "biuro"]);
    expect(library.files).toHaveLength(1);
    expect(library.failed).toEqual([{ accountId: "biuro", error: "Złe hasło." }]);
  });
});

describe("wybór w „Załącznikach”", () => {
  const { files } = mergeFiles(
    [
      {
        parts: [
          part("anna", [
            message(5, 20, ["Zdjęcie hali.JPG", "plan.pdf", "cennik.csv", "paczka.zip"], { subject: "Budowa hali" }),
            message(4, 19, ["umowa.docx"], { folder: "Sent", from: anna, to: [jan] }),
          ]),
        ],
      },
    ],
    ["anna"],
  );
  const found = (...args: [Parameters<typeof filterFiles>[1], string]) =>
    filterFiles(files, ...args).map(({ file }) => file.name);

  it("wybiera rodzaj, a CSV liczy do arkuszy", () => {
    expect(found("image", "")).toEqual(["Zdjęcie hali.JPG"]);
    expect(found("sheet", "")).toEqual(["cennik.csv"]);
    expect(found("document", "")).toEqual(["umowa.docx"]);
    expect(found("other", "")).toEqual(["paczka.zip"]);
    expect(found("all", "")).toHaveLength(5);
  });

  it("szuka bez polskich znaków w nazwie, temacie i osobach naraz", () => {
    expect(found("all", "zdjecie KOWALSKI")).toEqual(["Zdjęcie hali.JPG"]);
    expect(found("pdf", "budowa")).toEqual(["plan.pdf"]);
    expect(found("all", "budowa umowa")).toEqual([]);
  });

  it("przy wysłanych plikach pokazuje odbiorcę", () => {
    expect(filePerson(files[0]!, "anna@acme.test")).toBe("Jan Kowalski");
    expect(filePerson(files[4]!, "Anna@acme.test")).toBe("Do: Jan Kowalski");
  });

  it("liczy początek okresu w dniach osoby", () => {
    const now = new Date(2026, 11, 27, 0, 30);
    expect(periodStart("week", now)).toBe("2026-12-20");
    expect(periodStart("month", now)).toBe("2026-11-27");
    expect(periodStart("year", now)).toBe("2025-12-27");
    expect(periodStart("all", now)).toBeUndefined();
  });

  it("dzieli pliki na grupy według daty", () => {
    const groups = groupByDate(files, ({ message: { date } }) => date, new Date(2026, 11, 20, 18));
    expect(groups.map(({ title, items }) => [title, items.length])).toEqual([
      ["Dzisiaj", 4],
      ["Wczoraj", 1],
    ]);
  });
});
