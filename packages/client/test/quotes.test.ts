import { describe, expect, it } from "vitest";
import { isForwarded, quoteForReply, splitHistory } from "../src/display/index.js";

const message = {
  from: { name: "Anna Nowak", address: "anna@acme.test" },
  date: "2026-12-26T09:00:00.000Z",
  text: "Kiedy dostawa?\n\nAnna",
};

describe("historia w wiadomości bez HTML", () => {
  it("zwija cytat razem z wierszem nad nim, także złamanym na dwa", () => {
    const quote = quoteForReply(message).trim();
    expect(splitHistory(`W piątek.${quoteForReply(message)}`)).toEqual({ text: "W piątek.", history: quote });
    const broken = "On Sat, Dec 26, 2026 at 10:00 AM Anna Nowak <anna@acme.test>\r\nwrote:\r\n\r\n> Kiedy?\r\n> \r\n";
    expect(splitHistory(`W piątek.\r\n\r\n${broken}`)).toEqual({
      text: "W piątek.",
      history: "On Sat, Dec 26, 2026 at 10:00 AM Anna Nowak <anna@acme.test>\nwrote:\n\n> Kiedy?\n>",
    });
    expect(splitHistory("Tak jak pisze Anna:\n> W piątek").text).toBe("Tak jak pisze Anna:");
  });

  it("zwija nagłówek Outlooka i wszystko pod nim", () => {
    const header = "Od: Anna\nWysłano: sobota, 26 grudnia 2026 10:00\nDo: Jan\nTemat: Dostawa";
    expect(splitHistory(`W piątek.\n\n________________________________\n${header}\n\nKiedy?`)).toEqual({
      text: "W piątek.",
      history: `________________________________\n${header}\n\nKiedy?`,
    });
    const original = "-----Original Message-----\nFrom: Anna\nKiedy?";
    expect(splitHistory(`W piątek.\n\n${original}`)).toEqual({ text: "W piątek.", history: original });
  });

  it("odpowiedzi między cytatami, sam cytat i zwykły tekst zostają widoczne", () => {
    for (const text of ["> Ile?\nPięć.\n> Kiedy?\nW piątek.", "> Kiedy?", "Cześć,\nOd: jutra\nTemat: urlop", ""]) {
      expect(splitHistory(text)).toEqual({ text, history: null });
    }
  });

  it("nie zwalnia przy bardzo długim tekście", () => {
    const text = `Start\n${"Od: Anna\n".repeat(50_000)}`;
    const started = performance.now();
    expect(splitHistory(text).history).toBeNull();
    expect(performance.now() - started).toBeLessThan(5000);
  });
});

it("przekazaną wiadomość poznaje po temacie", () => {
  expect(["Fwd: Faktura", "FW: Faktura", "PD: Faktura", " fwd : x"].every(isForwarded)).toBe(true);
  expect(["Re: Fwd: Faktura", "Forward", "Trasa: Kraków", null].some(isForwarded)).toBe(false);
});
