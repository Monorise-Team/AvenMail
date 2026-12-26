import { describe, expect, it } from "vitest";
import { searchQuery } from "../src/index.js";

describe("searchQuery", () => {
  it("zwraca jedno kryterium TEXT dla pojedynczego słowa", () => {
    expect(searchQuery("faktura")).toEqual({ text: "faktura" });
  });

  it("łączy wiele słów jednoelementowym or (iloczyn logiczny AND)", () => {
    expect(searchQuery("a b c")).toEqual({
      text: "a",
      or: [{ text: "b", or: [{ text: "c" }] }],
    });
  });

  it("przycina odstępy i usuwa duplikaty bez rozróżniania wielkości liter", () => {
    expect(searchQuery("  Żółta   łódź\tżółta\nŁÓDŹ  ")).toEqual({
      text: "Żółta",
      or: [{ text: "łódź" }],
    });
  });

  it("ogranicza zapytanie do 8 unikalnych słów", () => {
    const query = searchQuery("s1 s2 s3 s4 s5 s6 s7 s8 s9 s10");
    const words: string[] = [];
    let current = query;
    while (current) {
      if (current.text) words.push(current.text);
      current = current.or?.[0] ?? null;
    }
    expect(words).toEqual(["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8"]);
  });

  it("zwraca null dla pustego tekstu albo samych odstępów", () => {
    expect(searchQuery("")).toBeNull();
    expect(searchQuery("   \t\n  ")).toBeNull();
  });
});
