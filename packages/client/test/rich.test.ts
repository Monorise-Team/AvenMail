import { describe, expect, it } from "vitest";
import {
  editorText,
  emailHtml,
  escapeHtml,
  htmlToText,
  isPlainHtml,
  messageHtml,
  quoteContent,
  textToHtml,
} from "../src/display/index.js";

describe("treść z formatowaniem", () => {
  it("zamienia zwykły tekst na akapity i z powrotem", () => {
    const text = 'Cześć Anno,\n\n5 < 7 & "tak"\nJan';
    expect(textToHtml(text)).toBe("<p>Cześć Anno,</p><p></p><p>5 &lt; 7 &amp; &quot;tak&quot;</p><p>Jan</p>");
    expect(htmlToText(emailHtml(textToHtml(text)))).toBe(text);
  });

  it("dodaje style tylko do znaczników z edytora", () => {
    expect(emailHtml("<p>a</p><p></p><pre><code>x</code></pre>")).toMatch(
      /^<div style="[^"]+"><p style="margin:0">a<\/p><p style="margin:0"><br><\/p><pre style="[^"]+"><code style="font-family:monospace">x<\/code><\/pre><\/div>$/,
    );
    expect(emailHtml('<p><img src="data:image/png;base64,AA=="></p>')).toContain(
      '<img style="max-width:100%;height:auto" src=',
    );
  });

  it("robi ze znaczników czytelny zwykły tekst", () => {
    const html = emailHtml(
      [
        "<h2>Plan</h2><p>Hej <strong>Anno</strong>,</p>",
        '<ul><li><p>oferta</p></li><li><p>umowa</p><ol start="3"><li><p>podpis</p></li><li><p></p></li></ol></li></ul>',
        "<blockquote><p>cytat</p><p>drugi</p></blockquote>",
        "<pre><code>a  b\nc</code></pre>",
        '<p>Zobacz <a href="https://acme.com/oferta">ofertę</a> i <a href="https://acme.com">acme.com</a></p>',
        '<p><img src="data:image/png;base64,AA==" alt="Wykres"></p>',
      ].join(""),
    );
    expect(htmlToText(html)).toBe(
      [
        "Plan",
        "Hej Anno,",
        "- oferta",
        "- umowa",
        "  3. podpis",
        "  4.",
        "> cytat",
        "> drugi",
        "a  b",
        "c",
        "Zobacz ofertę (https://acme.com/oferta) i acme.com",
        "[Wykres]",
      ].join("\n"),
    );
  });

  it("oddziela cudze akapity pustym wierszem i pomija to, czego nie widać", () => {
    const html = `<style>p{color:red}</style><!-- <b>x</b> --><div>Jeden</div><p>Dwa&nbsp;&#8211; trzy</p>
      <p>Cztery</p><table><tr><td>Netto</td><td>100 zł</td></tr><tr><td>Brutto</td><td>123 zł</td></tr></table>`;
    expect(htmlToText(html)).toBe("Jeden\n\nDwa – trzy\n\nCztery\nNetto 100 zł\nBrutto 123 zł");
  });

  it("cytuje odpowiedź ze znakiem „>”, a przekazaną wiadomość zostawia bez wcięcia", () => {
    const header = "Marta <marta@acme.test> napisał(a):";
    const html = "<p>Pierwszy</p><p>Drugi</p>";
    const reply = messageHtml("<p>Dzięki!</p>", quoteContent({ kind: "reply", header, html }));
    expect(reply).toContain(escapeHtml(header));
    expect(htmlToText(reply)).toBe(`Dzięki!\n\n${header}\n> Pierwszy\n>\n> Drugi`);
    expect(htmlToText(quoteContent({ kind: "forward", header: "Od: Marta\nTemat: Oferta", html }))).toBe(
      "Od: Marta\nTemat: Oferta\n\nPierwszy\n\nDrugi",
    );
  });

  // Zwykle poniżej 0,1 s, ale obciążona maszyna CI potrzebuje kilku; kod o czasie kwadratowym zajmuje ponad 20 s
  it("nie zawiesza się na uszkodzonym HTML", { timeout: 30_000 }, () => {
    const started = performance.now();
    htmlToText("<a href='".repeat(50_000) + '<img "'.repeat(50_000));
    htmlToText('<a href="https://acme.com">link</a>'.repeat(100_000));
    expect(performance.now() - started).toBeLessThan(10_000);
  });

  it("rozpoznaje zwykły HTML złożony tylko z akapitów, przełamań i tekstu", () => {
    expect(isPlainHtml("")).toBe(true);
    expect(isPlainHtml("<p>Anna Nowak</p><p>Acme</p>")).toBe(true);
    expect(isPlainHtml("<p></p>")).toBe(true);
    expect(isPlainHtml("<p>Anna<br>Acme<br/>Pozdrowienia<br />Jan</p>")).toBe(true);
    expect(isPlainHtml("<p>R&amp;D &lt;team&gt;&nbsp;&#8211; Acme</p>")).toBe(true);

    expect(isPlainHtml("<p><strong>Anna</strong></p>")).toBe(false);
    expect(isPlainHtml("<p><b>Anna</b></p>")).toBe(false);
    expect(isPlainHtml('<p><a href="https://acme.test">acme.test</a></p>')).toBe(false);
    expect(isPlainHtml("<ul><li><p>Anna</p></li></ul>")).toBe(false);
    expect(isPlainHtml('<p style="text-align:center">Anna</p>')).toBe(false);
    expect(isPlainHtml('<p class="sig">Anna</p>')).toBe(false);
    expect(isPlainHtml("<!-- komentarz --><p>Anna</p>")).toBe(false);
    expect(isPlainHtml("<p>Anna</p><div>Acme</div>")).toBe(false);

    const twoLines = "Anna Nowak\nAcme";
    expect(isPlainHtml(textToHtml(twoLines))).toBe(true);
    expect(editorText(textToHtml(twoLines))).toBe(twoLines);
  });
});
