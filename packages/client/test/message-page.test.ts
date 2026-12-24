import { describe, expect, it } from "vitest";
import { messagePage } from "../src/display/index.js";

describe("strona z treścią wiadomości", () => {
  it("blokuje skrypty i formularze, a obrazy z internetu wpuszcza dopiero po zgodzie", () => {
    const blocked = messagePage("<p>x</p>", { remoteImages: false, target: "phone" });
    expect(blocked).toContain("default-src 'none'; img-src data:;");
    expect(blocked).toContain("form-action 'none'");
    expect(messagePage("<p>x</p>", { remoteImages: true, target: "phone" })).toContain("img-src data: https:;");
  });

  it("kolor linków ustępuje stylom nadawcy", () => {
    for (const target of ["frame", "phone"] as const) {
      expect(messagePage("", { remoteImages: false, target })).toContain(":where(a[href]){color:");
    }
  });
});
