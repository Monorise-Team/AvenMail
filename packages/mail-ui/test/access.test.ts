import { describe, expect, it } from "vitest";
import { normalizeMailPathname, readAccountParam, sanitizeReturnTo } from "../src/lib/access.js";

describe("bezpieczny powrót po logowaniu", () => {
  it("normalizuje prefiks /mail, czyści auth_error i chroni returnTo przed otwartym przekierowaniem", () => {
    expect(normalizeMailPathname("/mail")).toBe("/");
    expect(normalizeMailPathname("/mail/")).toBe("/");
    expect(normalizeMailPathname("/mail/inbox")).toBe("/inbox");
    expect(sanitizeReturnTo("/mail", "?account=acc-1&auth_error=expired")).toBe("/?account=acc-1");
    expect(sanitizeReturnTo("//evil.test/login")).toBe("/");
    expect(readAccountParam("?account=019a-1")).toBe("019a-1");
    expect(readAccountParam("?account=   ")).toBeNull();
  });
});
