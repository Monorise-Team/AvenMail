import { describe, expect, it } from "vitest";
import {
  folderLabel,
  formatSize,
  listDate,
  parseAddresses,
  prefixSubject,
  quoteForReply,
  serverLabel,
} from "../src/display/index.js";

describe("adresy i tematy", () => {
  it("czyta listę adresów z nazwami i wskazuje błędne", () => {
    expect(parseAddresses("Anna Kowalska <anna@acme.com>, marek@nowak.pl; zly-adres")).toEqual({
      addresses: [
        { name: "Anna Kowalska", address: "anna@acme.com" },
        { name: null, address: "marek@nowak.pl" },
      ],
      invalid: ["zly-adres"],
    });
  });

  it("nie dubluje Re: i Fwd:", () => {
    expect(prefixSubject("Re", "Faktura")).toBe("Re: Faktura");
    expect(prefixSubject("Re", "RE: Faktura")).toBe("RE: Faktura");
    expect(prefixSubject("Fwd", "Plan")).toBe("Fwd: Plan");
  });

  it("cytuje odpowiedź linijka po linijce", () => {
    const quoted = quoteForReply(
      "Cześć\nTermin 14 dni",
      { name: "Anna", address: "anna@acme.com" },
      "2026-11-23T09:41:00Z",
    );
    expect(quoted).toContain("Anna napisał(a):");
    expect(quoted).toContain("> Cześć\n> Termin 14 dni");
  });

  it("w liście pokazuje godzinę dla dzisiejszych i datę dla starszych", () => {
    const now = new Date("2026-11-23T12:00:00");
    expect(listDate("2026-11-23T09:41:00", now)).toMatch(/09:41|9:41/);
    expect(listDate("2025-01-05T09:41:00", now)).toMatch(/2025/);
  });

  it("nazywa znane foldery po polsku, a własne tak jak serwer", () => {
    expect(folderLabel({ name: "Junk", role: "junk" })).toBe("Spam");
    expect(folderLabel({ name: "Faktury", role: null })).toBe("Faktury");
    expect(formatSize(116_736)).toBe("114 KB");
  });

  it("opisuje serwer poczty w jednym wierszu", () => {
    expect(serverLabel({ host: "imap.acme.com", port: 993, security: "ssl" })).toBe("imap.acme.com, port 993, SSL/TLS");
  });
});
