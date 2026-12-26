import { simpleParser } from "mailparser";
import { describe, expect, it } from "vitest";
import { composeMessage } from "../src/index.js";

const sender = { email: "anna@acme.test", displayName: "Anna Nowak" };

describe("składanie wiadomości", () => {
  it("dla wysyłki pomija nagłówek Bcc i nadaje Message-ID", async () => {
    const { messageId, raw } = await composeMessage(
      sender,
      {
        to: [{ name: "Jan", address: "jan@acme.test" }],
        cc: [],
        bcc: [{ name: "Ewa", address: "ewa@acme.test" }],
        subject: "Oferta",
        text: "W załączniku oferta.",
      },
      [],
      { keepBcc: false },
    );

    expect(messageId).toMatch(/@/);
    expect(raw.toString("utf8")).not.toContain("ewa@acme.test");
    const parsed = await simpleParser(raw);
    expect(parsed.bcc).toBeUndefined();
    expect(parsed.messageId).toBe(messageId);
  });

  it("dla wersji roboczej zachowuje Bcc, pozwala nie mieć odbiorców i utrzymuje kolejność plików", async () => {
    const empty = await composeMessage(
      sender,
      {
        to: [],
        cc: [],
        bcc: [{ name: "Ewa", address: "ewa@acme.test" }],
        subject: "",
        text: "Szkic",
      },
      [
        { filename: "pierwszy.txt", contentType: "text/plain", content: Buffer.from("jeden") },
        { filename: "drugi.txt", contentType: "text/plain", content: Buffer.from("dwa") },
      ],
      { keepBcc: true },
    );

    expect(empty.messageId).toMatch(/@/);
    const parsed = await simpleParser(empty.raw);
    expect(parsed.messageId).toBe(empty.messageId);
    expect(parsed.to).toBeUndefined();
    expect(parsed.bcc).toMatchObject({ value: [{ name: "Ewa", address: "ewa@acme.test" }] });
    expect(parsed.attachments.map((attachment) => attachment.filename)).toEqual(["pierwszy.txt", "drugi.txt"]);
  });
});
