import type { Contact, Folder, MessageSummary } from "@aven/contracts";
import { describe, expect, it } from "vitest";
import {
  contactFolders,
  contactFromQuery,
  contactSearches,
  contactSearchFolder,
  mergeContactMessages,
  sameCompany,
  SEARCH_MAX_LENGTH,
} from "../src/display/index.js";

const folder = (path: string, role: Folder["role"] = null): Folder => ({
  path,
  name: path,
  role,
  delimiter: "/",
  total: 10,
  unread: 0,
});

const folders: Folder[] = [
  folder("INBOX", "inbox"),
  folder("Sent", "sent"),
  folder("Drafts", "drafts"),
  folder("Trash", "trash"),
  folder("Junk", "junk"),
  folder("Flagged", "flagged"),
  folder("All", "all"),
  folder("Archive", "archive"),
  folder("Klienci/Acme", null),
];

const summary = (uid: number, overrides: Partial<MessageSummary> = {}): MessageSummary => ({
  uid,
  messageId: `<${uid}@acme.test>`,
  inReplyTo: null,
  references: [],
  subject: `Wiadomość ${uid}`,
  from: { name: "Ewa Wiśniewska", address: "ewa@acme.test" },
  to: [{ name: "Anna Nowak", address: "anna@monorise.test" }],
  date: "2026-12-20T10:00:00.000Z",
  seen: true,
  flagged: false,
  answered: false,
  draft: false,
  hasAttachments: false,
  preview: null,
  size: 100,
  ...overrides,
});

describe("contactFolders i contactSearchFolder", () => {
  it("szuka w Odebranych i Wysłanych oraz w otwartym folderze odebranej poczty", () => {
    expect(contactFolders(folders, "INBOX")).toEqual({ received: ["INBOX"], sent: "Sent" });
    expect(contactFolders(folders, "Archive")).toEqual({ received: ["INBOX", "Archive"], sent: "Sent" });
    expect(contactFolders(folders, "Klienci/Acme")).toEqual({ received: ["INBOX", "Klienci/Acme"], sent: "Sent" });

    for (const nonReceived of ["Sent", "Drafts", "Trash", "Junk", "Flagged", "All"]) {
      expect(contactFolders(folders, nonReceived)).toEqual({ received: ["INBOX"], sent: "Sent" });
      expect(contactSearchFolder(folders, nonReceived)).toBe("INBOX");
    }
    expect(contactSearchFolder(folders, "Klienci/Acme")).toBe("Klienci/Acme");
    expect(contactFolders([folder("INBOX", "inbox")], "INBOX")).toEqual({ received: ["INBOX"], sent: null });
  });
});

describe("contactSearches i contactFromQuery", () => {
  it("buduje zapytania dla wiadomości i załączników bez zbędnego cytowania", () => {
    expect(contactSearches("o'brien+faktury@acme.test", folders, "Archive")).toEqual([
      { kind: "messages", folder: "INBOX", query: "od:o'brien+faktury@acme.test" },
      { kind: "messages", folder: "Archive", query: "od:o'brien+faktury@acme.test" },
      { kind: "messages", folder: "Sent", query: "do:o'brien+faktury@acme.test" },
      { kind: "files", folder: "INBOX", query: "od:o'brien+faktury@acme.test ma:załącznik" },
      { kind: "files", folder: "Archive", query: "od:o'brien+faktury@acme.test ma:załącznik" },
    ]);
    expect(contactFromQuery("o'brien+faktury@acme.test")).toBe("od:o'brien+faktury@acme.test");
  });

  it("cytuje spacje, cudzysłowy i ukośniki oraz odrzuca za długie lub błędne adresy", () => {
    expect(contactFromQuery('a "b"\\c@acme.test')).toBe('od:"a \\"b\\"\\\\c@acme.test"');
    expect(contactSearches("ewa@acme.test\n", folders, "INBOX")).toEqual([]);
    const tooLong = `${"a".repeat(SEARCH_MAX_LENGTH)}@acme.test`;
    expect(contactSearches(tooLong, folders, "INBOX")).toEqual([]);
    expect(contactFromQuery(tooLong)).toBeNull();
    // Sama końcówka ` ma:załącznik` przekracza limit mimo poprawnego `od:<adres>`
    const boundary = `${"a".repeat(SEARCH_MAX_LENGTH - 12)}@acme.test`;
    expect(contactSearches(boundary, folders, "INBOX")).toEqual([]);
  });
});

describe("mergeContactMessages", () => {
  it("sortuje od najnowszych, usuwa duplikaty messageId, zachowuje folder i limit", () => {
    const merged = mergeContactMessages(
      [
        {
          folder: "INBOX",
          messages: [
            summary(1, { messageId: "<DUP@acme.test>", date: "2026-12-22T10:00:00.000Z" }),
            summary(2, { messageId: null, date: "2026-12-21T10:00:00.000Z" }),
          ],
        },
        {
          folder: "Sent",
          messages: [
            summary(9, { messageId: "dup@acme.test", date: "2026-12-22T10:00:00.000Z" }),
            summary(10, { messageId: "<10@acme.test>", date: "2026-12-23T10:00:00.000Z" }),
            summary(2, { messageId: null, date: "2026-12-20T10:00:00.000Z" }),
          ],
        },
      ],
      3,
    );
    expect(merged.map((item) => [item.folder, item.uid])).toEqual([
      ["Sent", 10],
      ["INBOX", 1],
      ["INBOX", 2],
    ]);
  });
});

describe("sameCompany", () => {
  const contacts: Contact[] = [
    { name: "Ewa", address: "ewa@acme.test" },
    { name: "Anna", address: "anna@acme.test" },
    { name: "Jan", address: "JAN@ACME.TEST" },
    { name: "Jan drugi", address: "jan@acme.test" },
    { name: "Marek", address: "marek@inne.test" },
    { name: "Piotr", address: "piotr@acme.test" },
  ];

  it("zwraca inne osoby z tej samej domeny bez osoby i właściciela skrzynki", () => {
    expect(sameCompany(contacts, "EWA@acme.test", "ANNA@ACME.TEST", 5)).toEqual([
      { name: "Jan", address: "JAN@ACME.TEST" },
      { name: "Piotr", address: "piotr@acme.test" },
    ]);
    expect(sameCompany(contacts, "ewa@acme.test", "anna@acme.test", 1)).toEqual([
      { name: "Jan", address: "JAN@ACME.TEST" },
    ]);
  });

  it("zwraca pustą listę dla publicznych domen pocztowych", () => {
    const publicContacts: Contact[] = [
      { name: "A", address: "a@gmail.com" },
      { name: "B", address: "b@outlook.com" },
      { name: "C", address: "c@wp.pl" },
      { name: "D", address: "d@onet.pl" },
      { name: "E", address: "e@o2.pl" },
      { name: "F", address: "f@interia.pl" },
      { name: "G", address: "g@icloud.com" },
      { name: "H", address: "h@proton.me" },
    ];
    for (const domain of [
      "gmail.com",
      "outlook.com",
      "wp.pl",
      "onet.pl",
      "o2.pl",
      "interia.pl",
      "icloud.com",
      "proton.me",
    ]) {
      expect(sameCompany(publicContacts, `test@${domain}`, "owner@acme.test")).toEqual([]);
    }
  });
});
