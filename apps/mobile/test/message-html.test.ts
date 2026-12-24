import { describe, expect, it } from "vitest";
import { cleanMessageHtml, linkTarget } from "../src/message-html";

const clean = (html: string, remoteImages = false) => cleanMessageHtml(html, { remoteImages }).html;

describe("czyszczenie HTML wiadomości", () => {
  it("zostawia wygląd newslettera: tabele, style i kolory", () => {
    const html =
      '<table width="280" bgcolor="#ffffff"><tbody><tr><td style="padding:8px"><b>Oferta</b> &amp; plan</td></tr></tbody></table>';
    expect(clean(html)).toBe(html);
    expect(clean("<html><head><style>.a > b{color:red}</style></head><body><p>x</p></body></html>")).toBe(
      "<style>.a > b{color:red}</style><p>x</p>",
    );
  });

  it("zwęża elementy szersze niż telefon, a małe i warunki ekranu zostawia", () => {
    expect(clean('<table width="600" style="color:red; width:600px;min-width: 600px"></table>')).toBe(
      '<table width="100%" style="color:red; width:100%;min-width:0"></table>',
    );
    expect(clean('<td width="50%" style="max-width:600px;border-width:400px"><img width="600"></td>')).toBe(
      '<td width="50%" style="max-width:600px;border-width:400px"><img width="600"></td>',
    );
    expect(clean("<style>@media ( min-width:600px){.a{width:640px!important}}.b{width:200px}</style>")).toBe(
      "<style>@media ( min-width:600px){.a{width:100%!important}}.b{width:200px}</style>",
    );
  });

  it("usuwa skrypty, ramki i formularze, a tekst formularza zostawia", () => {
    expect(clean("<p>a</p><script>alert(1)</script><iframe src=x>b</iframe><svg><script>1</script></svg>")).toBe(
      "<p>a</p>",
    );
    expect(clean('<form action="https://zle.test"><p>Hasło</p><input name="p"><button>Wyślij</button></form>')).toBe(
      "<p>Hasło</p>Wyślij",
    );
    expect(clean('<meta http-equiv="refresh" content="0;url=https://zle.test"><base href="https://zle.test">x')).toBe(
      "x",
    );
  });

  it("nie gubi treści po niezamkniętym albo zagnieżdżonym znaczniku", () => {
    expect(clean("<div><noscript><p>ukryte</div><p>widoczne</p>")).toBe("<div></div><p>widoczne</p>");
    expect(clean("<object><object>1</object>2</object><p>3</p>")).toBe("<p>3</p>");
  });

  it("usuwa obsługę zdarzeń i niebezpieczne adresy, także zapisane z ukrytymi znakami", () => {
    expect(clean('<a href="https://acme.test/?a=1&amp;b=2" onclick="x()" target="_top">x</a>')).toBe(
      '<a href="https://acme.test/?a=1&amp;b=2">x</a>',
    );
    for (const href of ["javascript:alert(1)", "java&#9;script:alert(1)", " &#1;javascript:x", "data:text/html,x"]) {
      expect(clean(`<a href="${href}">x</a>`)).toBe("<a>x</a>");
    }
    expect(clean('<img src="javascript:x" onerror="y()" alt="Logo">')).toBe('<img alt="Logo">');
  });

  it("nie pozwala wyjść z atrybutu, tekstu ani arkusza stylów", () => {
    expect(clean("<p title='\"><script>1</script>'>&lt;script&gt;</p>")).toBe(
      '<p title="&quot;&gt;&lt;script&gt;1&lt;/script&gt;">&lt;script&gt;</p>',
    );
    expect(clean("<style>a{}</styl</style><p>x</p>")).toBe("<style>a{}<\\/styl</style><p>x</p>");
  });

  it("ukrywa obrazy z internetu bez zgody i pobiera je tylko przez HTTPS", () => {
    const html = '<img src="http://acme.test/a.png"><img src="data:image/png;base64,AA=="><img src="cid:logo">';
    expect(cleanMessageHtml(html, { remoteImages: false })).toEqual({
      html: '<img><img src="data:image/png;base64,AA=="><img>',
      hasRemoteImages: true,
    });
    expect(clean(html, true)).toContain('<img src="https://acme.test/a.png">');
    expect(cleanMessageHtml('<img src="data:image/png;base64,AA==">', { remoteImages: false }).hasRemoteImages).toBe(
      false,
    );
    expect(cleanMessageHtml('<td background="https://acme.test/t.png">', { remoteImages: false }).hasRemoteImages).toBe(
      true,
    );
  });
});

describe("adresy w wiadomości", () => {
  it("otwiera strony poza aplikacją, pisze na adres e-mail i pomija resztę", () => {
    expect(linkTarget("about:blank")).toEqual({ kind: "page" });
    expect(linkTarget("about:blank#oferta")).toEqual({ kind: "page" });
    expect(linkTarget("https://acme.test/plan")).toEqual({ kind: "open", url: "https://acme.test/plan" });
    expect(linkTarget("mailto:anna%40acme.test?subject=x")).toEqual({ kind: "write", to: "anna@acme.test" });
    expect(linkTarget("mailto:%zz")).toEqual({ kind: "write", to: "%zz" });
    for (const url of ["intent://x#Intent;end", "file:///etc/passwd", "javascript:x", "avenmail://oauth/callback"]) {
      expect(linkTarget(url)).toEqual({ kind: "ignore" });
    }
  });
});
