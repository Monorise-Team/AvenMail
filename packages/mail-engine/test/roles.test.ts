import { describe, expect, it } from "vitest";
import { folderRoles } from "../src/index.js";

const folder = (path: string, extra: { specialUse?: string; source?: "extension" | "name"; flags?: string[] } = {}) => {
  const parts = path.split("/");
  return {
    path,
    name: parts.at(-1)!,
    parentPath: parts.slice(0, -1).join("/"),
    flags: new Set(extra.flags),
    specialUse: extra.specialUse,
    specialUseSource: extra.source,
  };
};
const rolesOf = (...folders: ReturnType<typeof folder>[]) => Object.fromEntries(folderRoles(folders));

describe("role folderów", () => {
  it("bierze ze znaczników serwera, a bez nich z typowych nazw", () => {
    expect(
      rolesOf(
        folder("INBOX"),
        folder("Foo", { specialUse: "\\Sent", source: "extension" }),
        folder("INBOX/Kosz"),
        folder("Elementy usunięte"),
        folder("Archiwum"),
        folder("Klienci"),
      ),
    ).toEqual({ INBOX: "inbox", Foo: "sent", "INBOX/Kosz": "trash", Archiwum: "archive" });
  });

  it("znacznik serwera jest ważniejszy od nazwy, a każdą rolę ma jeden folder", () => {
    expect(
      rolesOf(
        folder("Wysłane", { specialUse: "\\Sent", source: "name" }),
        folder("Poczta wychodząca", { specialUse: "\\Sent", source: "extension" }),
      ),
    ).toEqual({ "Poczta wychodząca": "sent" });
  });

  it("podfolder o nazwie „Archiwum” to zwykły folder osoby", () => {
    expect(rolesOf(folder("Klienci"), folder("Klienci/Archiwum", { specialUse: "\\Archive", source: "name" }))).toEqual(
      {},
    );
  });

  it("pomija człony ścieżki, w których nic nie może leżeć", () => {
    expect(rolesOf(folder("Trash", { flags: ["\\Noselect"] }), folder("Kosz"))).toEqual({ Kosz: "trash" });
  });
});
