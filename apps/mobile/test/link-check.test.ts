import { describe, expect, it } from "vitest";
import { checkMessageLinks, findSuspiciousLink } from "../src/link-check";

describe("sprawdzanie linków w HTML na telefonie", () => {
  it("zbiera tekst linku, opis obrazu i encje oraz pomija ukryte znaczniki", () => {
    const html = [
      '<p><a href="https://zla.test/">www.mbank.pl</a></p>',
      '<p><a href="https://zla2.test/"><img src="https://cdn.test/btn.png" alt="www.pko.pl"></a></p>',
      '<p><a href="https://zla3.test/?a=1&amp;b=2">mbank.pl</a></p>',
      '<noscript><a href="https://ukryty.test/">www.ukryty.pl</a></noscript>',
      '<script>var x = "<a href=\\"https://skrypt.test/\\">www.skrypt.pl</a>";</script>',
      "<style>.x{color:red}</style>",
      '<template><a href="https://szablon.test/">www.szablon.pl</a></template>',
    ].join("");

    const analysis = checkMessageLinks(html);
    expect(analysis.warnings).toEqual([
      { text: "www.mbank.pl", host: "zla.test", reason: "other-address" },
      { text: "www.pko.pl", host: "zla2.test", reason: "other-address" },
      { text: "mbank.pl", host: "zla3.test", reason: "other-address" },
    ]);
  });

  it("dopasowuje adres znormalizowany przez widok strony", () => {
    const analysis = checkMessageLinks(
      [
        '<a href="https://ZLA.TEST:443/a/../login#sekcja">www.mbank.pl</a>',
        '<a href="http://0xcb007105/">Zaloguj się</a>',
        '<a href="https://żółw.pl">www.mbank.pl</a>',
        '<a href="https://acme.test/oferta">Zobacz ofertę</a>',
      ].join(""),
    );

    expect(findSuspiciousLink(analysis, "https://zla.test/login")).toEqual({
      text: "www.mbank.pl",
      host: "zla.test",
      reason: "other-address",
    });
    expect(findSuspiciousLink(analysis, "http://203.0.113.5/")).toEqual({
      text: "Zaloguj się",
      host: "203.0.113.5",
      reason: "ip-address",
    });
    expect(findSuspiciousLink(analysis, "https://xn--w-uga1v8h.pl/")).toEqual({
      text: "www.mbank.pl",
      host: "xn--w-uga1v8h.pl",
      reason: "other-address",
    });
    expect(findSuspiciousLink(analysis, "https://acme.test/oferta")).toBeNull();
    expect(findSuspiciousLink(analysis, "tel:+48123456789")).toBeNull();
  });

  it("wykrywa oszukany adres nawet wtedy, gdy nie pasuje do ścieżki z wiadomości", () => {
    const analysis = checkMessageLinks('<a href="https://acme.test/">Bezpieczny</a>');
    expect(findSuspiciousLink(analysis, "https://mbank.pl@zla.test/")).toEqual({
      text: "mbank.pl",
      host: "zla.test",
      reason: "misleading-name",
    });
    expect(findSuspiciousLink(analysis, "https://xn--80ak6aa92e.com/")).toEqual({
      text: "аррӏе.com",
      host: "xn--80ak6aa92e.com",
      reason: "lookalike",
    });
  });
});
