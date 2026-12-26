import type { DateGroup, LibraryFile } from "@aven/client/display";
import { describe, expect, it } from "vitest";
import { buildFileRows, gridColumns } from "../src/file-rows";

function file(key: string): LibraryFile {
  return {
    accountId: "acc-1",
    message: {
      folder: "INBOX",
      uid: 1,
      subject: "Temat",
      from: { name: "Anna", address: "anna@acme.test" },
      to: [{ name: "Jan", address: "jan@acme.test" }],
      date: "2026-12-20T10:00:00.000Z",
      files: [{ id: "2", filename: `${key}.pdf`, contentType: "application/pdf", size: 100 }],
    },
    file: {
      key,
      name: `${key}.pdf`,
      size: 100,
      contentType: "application/pdf",
      source: { folder: "INBOX", uid: 1, id: "2" },
    },
  };
}

const groups: DateGroup<LibraryFile>[] = [
  { id: "today", title: "Dzisiaj", items: [file("a"), file("b"), file("c")] },
  { id: "yesterday", title: "Wczoraj", items: [file("d"), file("e")] },
];

describe("wiersze listy w „Załącznikach”", () => {
  it("dobiera liczbę kolumn: co najmniej dwie, a więcej na szerszym ekranie", () => {
    expect(gridColumns(0)).toBe(2);
    expect(gridColumns(320)).toBe(2);
    expect(gridColumns(390)).toBe(2);
    expect(gridColumns(493)).toBe(2);
    expect(gridColumns(494)).toBe(3);
    expect(gridColumns(660)).toBe(4);
  });

  it("dzieli siatkę na dwie kolumny i zaczyna nowy wiersz od każdej grupy", () => {
    const rows = buildFileRows(groups, "grid", 2);
    expect(
      rows.map((row) =>
        row.kind === "header" ? row.title : row.kind === "grid" ? row.items.map((x) => x.file.key) : row.key,
      ),
    ).toEqual(["Dzisiaj", ["a", "b"], ["c"], "Wczoraj", ["d", "e"]]);
  });

  it("dzieli siatkę na trzy kolumny bez łączenia grup", () => {
    const rows = buildFileRows(groups, "grid", 3);
    expect(
      rows.map((row) =>
        row.kind === "header" ? row.title : row.kind === "grid" ? row.items.map((x) => x.file.key) : row.key,
      ),
    ).toEqual(["Dzisiaj", ["a", "b", "c"], "Wczoraj", ["d", "e"]]);
  });

  it("buduje wiersze listy i oznacza pierwszy wiersz każdej grupy", () => {
    const rows = buildFileRows(groups, "list", 2);
    expect(
      rows.map((row) =>
        row.kind === "header" ? `H:${row.title}` : row.kind === "item" ? `${row.item.file.key}:${row.first}` : "",
      ),
    ).toEqual(["H:Dzisiaj", "a:true", "b:false", "c:false", "H:Wczoraj", "d:true", "e:false"]);
  });
});
