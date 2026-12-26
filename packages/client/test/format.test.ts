import { describe, expect, it } from "vitest";
import {
  folderLabel,
  formatAddresses,
  formatSize,
  listDate,
  listPerson,
  parseAddresses,
  prefixSubject,
  quoteForReply,
  forwardHeader,
  serverLabel,
} from "../src/display/index.js";

describe("adresy i tematy", () => {
  it("czyta listę adresów z nazwami i wskazuje błędne", () => {
    const withComma = [{ name: "Nowak, Anna", address: "anna@acme.com" }];
    expect(formatAddresses(withComma)).toBe('"Nowak, Anna" <anna@acme.com>');
    expect(parseAddresses(`${formatAddresses(withComma)}, marek@nowak.pl`).addresses).toEqual([
      ...withComma,
      { name: null, address: "marek@nowak.pl" },
    ]);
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
    const quoted = quoteForReply({
      text: "Cześć\n\nTermin 14 dni\n\n",
      from: { name: "Anna", address: "anna@acme.com" },
      date: "2026-11-23T09:41:00Z",
    });
    expect(quoted).toContain("Anna napisał(a):");
    expect(quoted).toMatch(/> Cześć\n>\n> Termin 14 dni$/);
  });

  it("nad przekazaną wiadomością pisze, od kogo i do kogo była", () => {
    const header = forwardHeader({
      from: { name: "Anna", address: "anna@acme.com" },
      date: "2026-11-23T09:41:00Z",
      subject: "Umowa",
      to: [{ name: null, address: "jan@acme.com" }],
      cc: [],
    });
    expect(header).toMatch(
      /^Przekazana wiadomość\nOd: Anna <anna@acme\.com>\nData: .+2026.+\nTemat: Umowa\nDo: jan@acme\.com$/,
    );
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

  it("w wysłanych i wersjach roboczych pokazuje odbiorców zamiast nadawcy", () => {
    const message = {
      from: { name: "Jan", address: "jan@acme.test" },
      to: [
        { name: "Anna", address: "anna@acme.test" },
        { name: null, address: "ewa@acme.test" },
      ],
    };
    expect(listPerson(message, "inbox")).toEqual({ title: "Jan", name: "Jan", address: "jan@acme.test" });
    expect(listPerson(message, "sent")).toEqual({
      title: "Do: Anna, ewa@acme.test",
      name: "Anna",
      address: "anna@acme.test",
    });
    expect(listPerson({ ...message, to: [] }, "drafts").title).toBe("(bez odbiorcy)");
  });

  it("opisuje serwer poczty w jednym wierszu", () => {
    expect(serverLabel({ host: "imap.acme.com", port: 993, security: "ssl" })).toBe("imap.acme.com, port 993, SSL/TLS");
  });
});
