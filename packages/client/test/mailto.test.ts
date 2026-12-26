import { describe, expect, it } from "vitest";
import { draftFromMailto, emptyDraft, isMailto } from "../src/display/index.js";

describe("linki mailto", () => {
  it("rozpoznaje link bez względu na wielkość liter", () => {
    expect(isMailto(" MAILTO:jan@acme.test")).toBe(true);
    expect(isMailto("https://acme.test/?q=mailto:jan@acme.test")).toBe(false);
  });

  it("wypełnia odbiorców, temat i treść", () => {
    expect(
      draftFromMailto(
        "mailto:jan@acme.test,ewa@acme.test?cc=ola%40acme.test&subject=Zam%C3%B3wienie%20%26%20faktura&body=Dzie%C5%84%20dobry%2C%0D%0Aprosz%C4%99%20o%20ofert%C4%99",
      ),
    ).toEqual({
      ...emptyDraft,
      to: "jan@acme.test,ewa@acme.test",
      cc: "ola@acme.test",
      subject: "Zamówienie & faktura",
      text: "Dzień dobry,\nproszę o ofertę",
    });
  });

  it("nie łamie się na uszkodzonym linku, plus zostawia plusem i pomija inne pola", () => {
    expect(draftFromMailto("mailto:jan+biuro@acme.test?subject=100%&attach=/etc/passwd")).toEqual({
      ...emptyDraft,
      to: "jan+biuro@acme.test",
      subject: "100%",
    });
    expect(draftFromMailto("mailto:?to=jan@acme.test&subject=a%0D%0ABcc:%20x@acme.test")).toEqual({
      ...emptyDraft,
      to: "jan@acme.test",
      subject: "a Bcc: x@acme.test",
    });
  });
});
