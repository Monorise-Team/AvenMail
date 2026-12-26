import type { ImapFlow } from "imapflow";
import { searchCompiler, type SearchAttribute } from "imapflow/lib/search-compiler.js";
import { describe, expect, it } from "vitest";
import { buildThreadSearchQuery, parseMessageIds } from "../src/index.js";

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

describe("parseMessageIds", () => {
  it("parsuje identyfikatory w nawiasach, zawinięte linie i bez nawiasów", () => {
    expect(parseMessageIds("<a@acme.test>\r\n\t<b@acme.test> <c@acme.test>")).toEqual([
      "<a@acme.test>",
      "<b@acme.test>",
      "<c@acme.test>",
    ]);
    expect(parseMessageIds("<a@acme.test><b@acme.test>")).toEqual(["<a@acme.test>", "<b@acme.test>"]);
    expect(parseMessageIds("raw@acme.test <bracketed@acme.test>")).toEqual([
      "<raw@acme.test>",
      "<bracketed@acme.test>",
    ]);
    expect(parseMessageIds("<20261226.bez-malpy>")).toEqual(["<20261226.bez-malpy>"]);
  });

  it("usuwa duplikaty, ignoruje śmieci i identyfikatory dłuższe niż 998 znaków", () => {
    const exact = `${"a".repeat(998 - "<@x>".length)}@x`;
    const tooLong = `${"b".repeat(999 - "<@x>".length)}@x`;
    expect(
      parseMessageIds(`<> <nie identyfikator> smiec (komentarz) <a@acme.test> <a@acme.test> <${exact}> <${tooLong}>`),
    ).toEqual(["<a@acme.test>", `<${exact}>`]);
    expect(parseMessageIds(null)).toEqual([]);
    expect(parseMessageIds(undefined)).toEqual([]);
    expect(parseMessageIds("")).toEqual([]);
  });
});

describe("buildThreadSearchQuery", () => {
  it("kompiluje się poprawnie przez imapflow jako alternatywa nagłówków", () => {
    const query = buildThreadSearchQuery(["<root@acme.test>", "<reply@acme.test>"], "<reply@acme.test>");
    const compiled = renderAttrs(searchCompiler(fakeConnection, query));
    expect(compiled).toContain("OR");
    expect(compiled).toContain("HEADER MESSAGE-ID <root@acme.test>");
    expect(compiled).toContain("HEADER IN-REPLY-TO <root@acme.test>");
    expect(compiled).toContain("HEADER MESSAGE-ID <reply@acme.test>");
    expect(compiled).toContain("HEADER IN-REPLY-TO <reply@acme.test>");
    expect(compiled).toContain("HEADER REFERENCES <root@acme.test>");
    expect(compiled).toContain("HEADER REFERENCES <reply@acme.test>");
  });
});
