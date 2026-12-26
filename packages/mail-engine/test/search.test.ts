import type { ImapFlow } from "imapflow";
import { searchCompiler, type SearchAttribute } from "imapflow/lib/search-compiler.js";
import { describe, expect, it } from "vitest";
import { searchQuery } from "../src/index.js";

const fakeConnection = {
  capabilities: new Set<string>(),
  enabled: new Set<string>(),
} as unknown as ImapFlow;

function renderAttrs(attrs: readonly SearchAttribute[]): string {
  return attrs
    .map((attr) => {
      if (Array.isArray(attr)) return `(${renderAttrs(attr)})`;
      if (attr.type === "LITERAL") {
        const text = Buffer.isBuffer(attr.value) ? attr.value.toString("utf8") : String(attr.value ?? "");
        return JSON.stringify(text);
      }
      return String(attr.value ?? "");
    })
    .join(" ");
}

function compile(text: string): string {
  const query = searchQuery(text);
  if (!query) return "";
  return renderAttrs(searchCompiler(fakeConnection, query));
}

describe("searchQuery", () => {
  it("zwraca jedno kryterium TEXT dla pojedynczego słowa", () => {
    expect(searchQuery("faktura")).toEqual({ text: "faktura" });
  });

  it("łączy wiele słów jednoelementowym or (iloczyn logiczny AND)", () => {
    expect(searchQuery("a b c")).toEqual({
      text: "a",
      or: [{ text: "b", or: [{ text: "c" }] }],
    });
    expect(compile("a b c")).toBe("TEXT a (TEXT b TEXT c)");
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

  it("obsługuje warunki po polsku i angielsku bez względu na wielkość i polskie litery", () => {
    expect(searchQuery("OD:anna@acme.test")).toEqual({ from: "anna@acme.test" });
    expect(searchQuery("from:anna@acme.test")).toEqual({ from: "anna@acme.test" });
    expect(searchQuery("do:piotr@acme.test")).toEqual({
      or: [{ to: "piotr@acme.test" }, { cc: "piotr@acme.test" }],
    });
    expect(searchQuery("to:piotr@acme.test")).toEqual({
      or: [{ to: "piotr@acme.test" }, { cc: "piotr@acme.test" }],
    });
    expect(searchQuery("temat:Faktura")).toEqual({ subject: "Faktura" });
    expect(searchQuery("SUBJECT:Invoice")).toEqual({ subject: "Invoice" });
    expect(searchQuery("ma:załącznik")).toEqual({ header: { "Content-Type": "multipart/mixed" } });
    expect(searchQuery("MA:zalacznik")).toEqual({ header: { "Content-Type": "multipart/mixed" } });
    expect(searchQuery("has:attachment")).toEqual({ header: { "Content-Type": "multipart/mixed" } });
    expect(searchQuery("jest:nieprzeczytane")).toEqual({ seen: false });
    expect(searchQuery("is:unread")).toEqual({ seen: false });
    expect(searchQuery("jest:przeczytane")).toEqual({ seen: true });
    expect(searchQuery("is:read")).toEqual({ seen: true });
    expect(searchQuery("jest:gwiazdka")).toEqual({ flagged: true });
    expect(searchQuery("is:starred")).toEqual({ flagged: true });
    expect(searchQuery("po:2026-12-01")).toEqual({ since: new Date(Date.UTC(2026, 11, 1)) });
    expect(searchQuery("after:1.12.2026")).toEqual({ since: new Date(Date.UTC(2026, 11, 1)) });
    expect(searchQuery("przed:2026-12-31")).toEqual({ before: new Date(Date.UTC(2026, 11, 31)) });
    expect(searchQuery("before:01.01.2027")).toEqual({ before: new Date(Date.UTC(2027, 0, 1)) });
  });

  it("obsługuje cudzysłowy w wartościach i frazach oraz puste lub niedomknięte cudzysłowy", () => {
    expect(searchQuery('od:"Jan Kowalski" "faktura korygująca"')).toEqual({
      from: "Jan Kowalski",
      text: "faktura korygująca",
    });
    expect(compile('od:"Jan Kowalski" "faktura korygująca"')).toBe(
      'CHARSET UTF-8 FROM Jan Kowalski TEXT "faktura korygująca"',
    );
    expect(searchQuery('"" od:""')).toBeNull();
    expect(searchQuery('"faktura vat')).toEqual({ text: "faktura vat" });
  });

  it("łączy powtarzające się warunki bez nadpisywania kluczy", () => {
    expect(compile("od:anna@acme.test od:piotr@acme.test")).toBe("FROM anna@acme.test FROM piotr@acme.test");
    expect(compile("temat:faktura temat:grudzien")).toBe("SUBJECT faktura SUBJECT grudzien");
    expect(compile("do:anna@acme.test do:piotr@acme.test")).toBe(
      "OR TO anna@acme.test CC anna@acme.test NOT NOT OR TO piotr@acme.test CC piotr@acme.test",
    );
    expect(compile("do:anna@acme.test do:piotr@acme.test do:ewa@acme.test")).toBe(
      "OR TO anna@acme.test CC anna@acme.test NOT NOT (OR TO piotr@acme.test CC piotr@acme.test NOT NOT OR TO ewa@acme.test CC ewa@acme.test)",
    );
    expect(compile("po:2026-12-01 przed:2026-12-31 ma:załącznik jest:gwiazdka faktura")).toBe(
      "SINCE 01-Dec-2026 BEFORE 31-Dec-2026 HEADER CONTENT-TYPE multipart/mixed FLAGGED TEXT faktura",
    );
  });

  it("traktuje nieznane prefiksy, puste wartości i błędne daty jak zwykły tekst", () => {
    expect(searchQuery("https://acme.test")).toEqual({ text: "https://acme.test" });
    expect(searchQuery("od:")).toEqual({ text: "od:" });
    expect(searchQuery("po:2026-02-30")).toEqual({ text: "po:2026-02-30" });
    expect(searchQuery("przed:2025-02-29")).toEqual({ text: "przed:2025-02-29" });
    expect(searchQuery("po:31.04.2026")).toEqual({ text: "po:31.04.2026" });
    expect(searchQuery("ma:obraz")).toEqual({ text: "ma:obraz" });
    expect(searchQuery("jest:inne")).toEqual({ text: "jest:inne" });
  });
});
