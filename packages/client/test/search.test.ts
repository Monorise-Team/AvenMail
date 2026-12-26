import { describe, expect, it } from "vitest";
import { normalizeSearch, searchCountLabel, searchPlaceholder } from "../src/display/index.js";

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
});
