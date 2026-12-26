import { describe, expect, it } from "vitest";
import { parseMessage, previewText } from "../src/text.js";

const TEXT = "Zażółć gęślą jaźń „tak”";
const CP1250: Record<string, number> = {
  ą: 0xb9,
  ć: 0xe6,
  ę: 0xea,
  ł: 0xb3,
  ń: 0xf1,
  ó: 0xf3,
  ś: 0x9c,
  ź: 0x9f,
  ż: 0xbf,
  "„": 0x84,
  "”": 0x94,
};
const cp1250 = (text: string) => Buffer.from([...text].map((letter) => CP1250[letter] ?? letter.charCodeAt(0)));

const message = (headers: string, body: Buffer | string) =>
  Buffer.concat([
    Buffer.from(`From: Anna <anna@acme.test>\r\nSubject: Plan\r\n${headers}\r\n`),
    typeof body === "string" ? Buffer.from(body) : body,
  ]);
const type = (value: string) => `MIME-Version: 1.0\r\nContent-Type: ${value}\r\nContent-Transfer-Encoding: 8bit\r\n`;

describe("polskie znaki w treści", () => {
  it.each([
    ["UTF-8 bez podanego kodowania", message(type("text/plain"), TEXT)],
    ["UTF-8 podpisane jako iso-8859-1", message(type("text/plain; charset=iso-8859-1"), TEXT)],
    ["windows-1250 bez podanego kodowania", message(type("text/plain"), cp1250(TEXT))],
    ["windows-1250 bez żadnych nagłówków MIME", message("", cp1250(TEXT))],
    ["windows-1250 podpisane jako iso-8859-2", message(type('text/plain; charset="iso-8859-2"'), cp1250(TEXT))],
    [
      "windows-1250 podpisane jako UTF-8",
      message(type("text/plain;\r\n charset=utf-8;\r\n format=flowed"), cp1250(TEXT)),
    ],
    ["poprawne windows-1250", message(type("text/plain; charset=windows-1250"), cp1250(TEXT))],
  ])("czyta %s", async (_, source) => {
    expect((await parseMessage(source)).text?.trim()).toBe(TEXT);
  });

  it("bierze kodowanie ze strony HTML, gdy brakuje go w nagłówku", async () => {
    const page = Buffer.concat([
      Buffer.from('<meta http-equiv="Content-Type" content="text/html; charset=windows-1250"><p>'),
      cp1250(TEXT),
    ]);
    expect((await parseMessage(message(type("text/html"), page))).html).toContain(TEXT);
  });

  it("nie zmienia poprawnych wiadomości w innych językach", async () => {
    for (const text of ["Ääkköset à Zürich, größer", "Привет, Анна", "こんにちは 👋🏽", "Â£ i ×"]) {
      expect((await parseMessage(message(type("text/plain; charset=utf-8"), text))).text?.trim()).toBe(text);
    }
  });
});

describe("podgląd na liście", () => {
  it("usuwa niewidoczne wypełniacze, a emoji zostawia w całości", () => {
    expect(previewText(`Promocje${"\u034f\u200c\u00a0\u2007\u00ad".repeat(80)}\n\n Rodzina 👨‍👩‍👧 i 🇵🇱`)).toBe(
      "Promocje Rodzina 👨‍👩‍👧 i 🇵🇱",
    );
    expect(previewText("\u200b \u200d \ufeff")).toBeNull();
  });

  it("nie ucina w środku znaku", () => {
    const preview = previewText("👨‍👩‍👧".repeat(500))!;
    expect(preview.length % "👨‍👩‍👧".length).toBe(0);
    expect(previewText("ż".repeat(500))).toBe("ż".repeat(200));
  });
});
