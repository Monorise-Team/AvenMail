import type { Folder } from "@aven/contracts";
import { describe, expect, it } from "vitest";
import {
  flattenFolders,
  folderNameProblem,
  folderNodes,
  folderRemovalQuestion,
  folderTree,
  isOwnFolder,
  moveTargets,
  parentTargets,
  pathAfterMove,
} from "../src/display/index.js";

const folder = (path: string, change: Partial<Folder> = {}): Folder => ({
  path,
  name: path.split("/").at(-1)!,
  delimiter: "/",
  role: null,
  total: 0,
  unread: 0,
  ...change,
});

const FOLDERS = [
  folder("INBOX", { role: "inbox" }),
  folder("Archive", { role: "archive" }),
  folder("Trash", { role: "trash" }),
  folder("Klienci", { total: 2 }),
  folder("Klienci/Acme", { total: 12 }),
  folder("Klienci/Acme/Faktury"),
  folder("Projekty"),
];
const named = (path: string) => FOLDERS.find((item) => item.path === path)!;
const labels = (nodes: { pathLabel: string }[]) => nodes.map(({ pathLabel }) => pathLabel);

describe("folderTree", () => {
  it("rozdziela foldery systemowe i drzewo folderów osoby", () => {
    const { system, own } = folderTree(FOLDERS);
    expect(system.map(({ label }) => label)).toEqual(["Odebrane", "Archiwum", "Kosz"]);
    expect(flattenFolders(own).map(({ label, depth }) => [label, depth])).toEqual([
      ["Klienci", 0],
      ["Acme", 1],
      ["Faktury", 2],
      ["Projekty", 0],
    ]);
    expect(labels(flattenFolders(own))).toEqual(["Klienci", "Klienci / Acme", "Klienci / Acme / Faktury", "Projekty"]);
    expect(labels(flattenFolders(own, ({ folder: { path } }) => path === "Klienci"))).toEqual(["Klienci", "Projekty"]);
  });

  it("nie zagnieżdża w Odebranych serwera, który trzyma w nich wszystko", () => {
    const dotted = { delimiter: "." };
    const { own } = folderTree([
      folder("INBOX", { ...dotted, role: "inbox" }),
      folder("INBOX.Klienci", { ...dotted, name: "Klienci" }),
      folder("INBOX.Klienci.Acme", { ...dotted, name: "Acme" }),
    ]);
    expect(flattenFolders(own).map(({ pathLabel, depth }) => [pathLabel, depth])).toEqual([
      ["Klienci", 0],
      ["Klienci / Acme", 1],
    ]);
  });

  it("pokazuje nazwę nadrzędnego, którego nie ma na liście, ale pomija człony techniczne", () => {
    const { own } = folderTree([folder("Dawne/2019/Umowy"), folder("[Gmail]/Podróże")]);
    expect(labels(own)).toEqual(["Dawne / 2019 / Umowy", "Podróże"]);
  });
});

describe("zmiany folderów", () => {
  it("przenosi wiadomości wszędzie poza otwarty folder", () => {
    expect(labels(moveTargets(FOLDERS, "Klienci"))).not.toContain("Klienci");
    expect(labels(moveTargets(FOLDERS, "INBOX"))).toContain("Klienci / Acme");
  });

  it("nie pozwala przenieść folderu do niego samego, jego podfolderów ani tam, gdzie już jest", () => {
    const targets = parentTargets(FOLDERS, named("Klienci/Acme")).map((node) => node?.pathLabel ?? null);
    expect(targets).toEqual([null, "Archiwum", "Projekty"]);
    expect(parentTargets(FOLDERS, named("Klienci")).map((node) => node?.pathLabel)).toEqual(["Archiwum", "Projekty"]);
  });

  it("nie zmienia folderu systemowego ani takiego, w którym on leży", () => {
    const nested = [folder("Poczta"), folder("Poczta/Sent", { role: "sent" }), folder("Poczta/Inne")];
    expect(isOwnFolder(nested, nested[0]!)).toBe(false);
    expect(isOwnFolder(nested, nested[1]!)).toBe(false);
    expect(isOwnFolder(nested, nested[2]!)).toBe(true);
  });

  it("zna nową ścieżkę otwartego podfolderu", () => {
    expect(pathAfterMove("Klienci/Acme/Faktury", named("Klienci"), "Archive/Klienci")).toBe(
      "Archive/Klienci/Acme/Faktury",
    );
    expect(pathAfterMove("Klienci2", named("Klienci"), "Inne")).toBe("Klienci2");
  });

  it("sprawdza nazwę", () => {
    const problem = (name: string, parent: Folder | null = null, renamed?: Folder) =>
      folderNameProblem(FOLDERS, name, parent, renamed);
    expect(problem("Umowy")).toBeNull();
    expect(problem("  ")).toBe("Wpisz nazwę folderu");
    expect(problem("a".repeat(101))).toBe("Nazwa może mieć najwyżej 100 znaków");
    expect(problem("A/B")).toBe("Nazwa nie może zawierać znaku /");
    expect(problem("klienci")).toBe("Masz już tutaj folder o tej nazwie");
    expect(problem("Kosz")).toBe("Masz już tutaj folder o tej nazwie");
    expect(problem("acme", named("Klienci"))).toBe("Masz już tutaj folder o tej nazwie");
    expect(problem("Klienci", named("Projekty"))).toBeNull();
    // Zmiana samej wielkości liter
    expect(problem("KLIENCI", null, named("Klienci"))).toBeNull();
  });

  it("mówi, co się stanie z wiadomościami", () => {
    expect(folderRemovalQuestion(FOLDERS, named("Klienci"))).toBe(
      "Ze skrzynki zniknie ten folder i jego podfoldery (2). Wiadomości (14) trafią do Kosza.",
    );
    expect(folderRemovalQuestion(FOLDERS, named("Projekty"))).toBe(
      "Ten folder zniknie ze skrzynki. Jeśli są tam wiadomości, trafią do Kosza.",
    );
    const withoutTrash = FOLDERS.filter(({ role }) => role !== "trash");
    expect(folderRemovalQuestion(withoutTrash, named("Klienci/Acme"))).toContain("nie da się ich przywrócić");
    const gmail = [folder("[Gmail]/Kosz", { role: "trash" }), folder("Klienci", { total: 3 })];
    expect(folderRemovalQuestion(gmail, gmail[1]!)).toBe(
      "Ten folder zniknie ze skrzynki. Wiadomości (3) zostaną w folderze „Cała poczta”.",
    );
    expect(folderNodes(gmail)).toHaveLength(2);
  });
});
