import type { MessageAuthentication } from "@aven/contracts";
import { describe, expect, it } from "vitest";
import { senderImages } from "../src/display/index.js";

const from = { name: "Biuro Bilans", address: "Biuro@bilans.test" };
const confirmed: MessageAuthentication = {
  spf: { result: "pass", domain: "bilans.test" },
  dkim: { result: "pass", domain: "bilans.test" },
  dmarc: { result: "pass", domain: "bilans.test" },
  server: "mx.acme.test",
  trusted: true,
};
const trusted = [{ address: "biuro@bilans.test" }];

describe("obrazy od zaufanych nadawców", () => {
  it("pokazuje je od razu tylko wtedy, gdy adres jest na liście, a serwer poczty potwierdził nadawcę", () => {
    expect(senderImages({ from, authentication: confirmed }, trusted)).toBe("show");
    expect(senderImages({ from, authentication: confirmed }, [])).toBe("offer");
    expect(senderImages({ from, authentication: confirmed }, [{ address: "inny@bilans.test" }])).toBe("offer");
  });

  it("wiadomość podszywająca się pod zaufany adres nie pokaże obrazów", () => {
    const fakes: (MessageAuthentication | undefined)[] = [
      undefined,
      { ...confirmed, dmarc: { result: "fail", domain: "bilans.test" } },
      // Wynik dopisany przez nadawcę, a nie przez serwer skrzynki
      { ...confirmed, trusted: false },
      // Potwierdzona domena, ale inna niż w adresie nadawcy
      {
        ...confirmed,
        spf: { result: "pass", domain: "oszust.test" },
        dkim: { result: "pass", domain: "oszust.test" },
        dmarc: null,
      },
    ];
    for (const authentication of fakes) {
      expect(senderImages({ from, authentication }, trusted)).toBe("unconfirmed");
      expect(senderImages({ from, authentication }, [])).toBe("ask");
    }
  });

  it("bez nadawcy pyta jak zwykle", () => {
    expect(senderImages({ from: null, authentication: confirmed }, trusted)).toBe("ask");
  });
});
