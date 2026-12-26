import { describe, expect, it } from "vitest";
import {
  insertSearchCondition,
  matchingSearchConditions,
  normalizeSearch,
  SEARCH_CONDITIONS,
  searchCountLabel,
  searchPlaceholder,
} from "../src/display/index.js";

describe("pomocniki wyszukiwania", () => {
  it("normalizuje tekst, usuwa znaki sterujące i odrzuca za krótkie frazy", () => {
    expect(normalizeSearch("")).toBeNull();
    expect(normalizeSearch("  a  ")).toBeNull();
    expect(normalizeSearch("\n\t ")).toBeNull();
    expect(normalizeSearch("  faktura  ")).toBe("faktura");
    expect(normalizeSearch("żółta\nłódź")).toBe("żółta łódź");
  });

  it("buduje podpowiedź pola i licznik wyników po polsku", () => {
    expect(searchPlaceholder("Odebrane")).toBe("Szukaj w folderze Odebrane");
    expect(searchCountLabel(0)).toBe("0 wiadomości");
    expect(searchCountLabel(1)).toBe("1 wiadomość");
    expect(searchCountLabel(2)).toBe("2 wiadomości");
    expect(searchCountLabel(5)).toBe("5 wiadomości");
    expect(searchCountLabel(22)).toBe("22 wiadomości");
  });

  it("dopasowuje i wstawia warunki wyszukiwania", () => {
    expect(matchingSearchConditions("")).toEqual(SEARCH_CONDITIONS);
    expect(matchingSearchConditions("faktura ")).toEqual([]);
    expect(matchingSearchConditions("od").map((item) => item.label)).toEqual(["od:"]);
    expect(matchingSearchConditions("ma:za").map((item) => item.label)).toEqual(["ma:załącznik"]);
    expect(matchingSearchConditions("fr").map((item) => item.label)).toEqual(["od:"]);
    expect(matchingSearchConditions("od:anna@acme.test")).toEqual([]);

    expect(insertSearchCondition("", { insert: "od:", aliases: ["od:", "from:"] })).toBe("od:");
    expect(insertSearchCondition("faktura o", { insert: "od:", aliases: ["od:", "from:"] })).toBe("faktura od:");
    expect(
      insertSearchCondition("faktura", { insert: "ma:załącznik", aliases: ["ma:załącznik", "has:attachment"] }),
    ).toBe("faktura ma:załącznik");
    expect(insertSearchCondition("ma:zal", { insert: "ma:załącznik", aliases: ["ma:załącznik", "ma:zalacznik"] })).toBe(
      "ma:załącznik",
    );
  });
});
