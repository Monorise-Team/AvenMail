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

  it("obrazy z treści wychodzą jako części wiadomości, każdy raz i przed plikami", async () => {
    const png = Buffer.from("obraz").toString("base64");
    const jpg = Buffer.from("zdjęcie").toString("base64");
    const { raw } = await composeMessage(
      sender,
      {
        to: [{ name: null, address: "jan@acme.test" }],
        cc: [],
        bcc: [],
        subject: "Plan",
        text: "Plan w treści",
        html:
          `<p>data:image/png;base64,${png}</p><img alt="a > b" src="data:image/png;base64,${png}">` +
          `<img src="data:image/jpeg;base64,${jpg}"><img src='data:image/png;base64,${png}'><img src="https://acme.test/a.png">`,
      },
      [{ filename: "umowa.pdf", contentType: "application/pdf", content: Buffer.from("pdf") }],
    );
    const parsed = await simpleParser(raw, { keepCidLinks: true });
    expect(parsed.text?.trim()).toBe("Plan w treści");
    expect(parsed.attachments.map(({ filename, contentDisposition }) => [filename, contentDisposition])).toEqual([
      ["obraz-1.png", "inline"],
      ["obraz-2.jpg", "inline"],
      ["umowa.pdf", "attachment"],
    ]);
    const [first, second] = parsed.attachments;
    expect(first!.content.toString()).toBe("obraz");
    const html = parsed.html as string;
    expect([...html.matchAll(/src=["']([^"']+)/g)].map((match) => match[1])).toEqual([
      `cid:${first!.cid}`,
      `cid:${second!.cid}`,
      `cid:${first!.cid}`,
      "https://acme.test/a.png",
    ]);
    // Napis w treści to nie obraz
    expect(html).toContain(`<p>data:image/png;base64,${png}</p>`);
  });
});
