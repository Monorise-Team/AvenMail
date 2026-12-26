import { HISTORY_CLASS, messageHtml, quoteContent } from "@aven/client/display";
import { describe, expect, it } from "vitest";
import { messageDocument } from "../src/index.js";

function textOf(element: Element): string {
  const texts: string[] = [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) texts.push(walker.currentNode.nodeValue!);
  return texts.join(" ").replace(/\s+/g, " ").trim();
}

/** Tekst nad zwiniętą historią i w niej; `null`, gdy nic nie jest zwinięte. */
function fold(html: string): { own: string; history: string } | null {
  const { page } = messageDocument(html, { remoteImages: false, colors: null, foldHistory: true });
  const message = new DOMParser().parseFromString(page, "text/html").querySelector("#aven-page > div")!;
  const details = message.querySelectorAll(`.${HISTORY_CLASS}`);
  if (details.length === 0) return null;
  expect(details).toHaveLength(1);
  details[0]!.querySelector("summary")!.remove();
  const history = textOf(details[0]!);
  details[0]!.remove();
  return { own: textOf(message), history };
}

const OWN = "<div>Dostawa będzie w piątek.</div>";
const WROTE = "W dniu sob., 26 gru 2026 o 10:00 Anna Nowak &lt;anna@acme.test&gt; napisał(a):";
const FOLDED = {
  own: "Dostawa będzie w piątek.",
  history: "W dniu sob., 26 gru 2026 o 10:00 Anna Nowak <anna@acme.test> napisał(a): Kiedy dostawa?",
};
const OUTLOOK_ROWS =
  "<b>Od:</b> Anna Nowak &lt;anna@acme.test&gt;<br><b>Wysłano:</b> sobota, 26 grudnia 2026 10:00<br><b>Do:</b> Jan<br><b>Temat:</b> Dostawa";
const OUTLOOK = {
  own: "Dostawa będzie w piątek.",
  history:
    "Od: Anna Nowak <anna@acme.test> Wysłano: sobota, 26 grudnia 2026 10:00 Do: Jan Temat: Dostawa Kiedy dostawa?",
};

describe("cytowana historia w wiadomości HTML", () => {
  it.each([
    [
      "Gmail",
      `<div dir="ltr">Dostawa będzie w piątek.</div><br><div class="gmail_quote gmail_quote_container"><div dir="ltr" class="gmail_attr">${WROTE}<br></div><blockquote class="gmail_quote" style="margin:0 0 0 .8ex"><div>Kiedy dostawa?</div></blockquote></div>`,
    ],
    [
      "AvenMail",
      messageHtml(
        OWN,
        quoteContent({
          kind: "reply",
          header: WROTE.replace("&lt;", "<").replace("&gt;", ">"),
          html: "Kiedy dostawa?",
        }),
      ),
    ],
    [
      "Apple Mail",
      `<html><body>Dostawa będzie w piątek.<br><div><br><blockquote type="cite"><div>${WROTE}</div><br><div>Kiedy dostawa?</div></blockquote></div><br></body></html>`,
    ],
    [
      "Thunderbird",
      `<p>Dostawa będzie w piątek.</p><div class="moz-cite-prefix">${WROTE}<br></div><blockquote type="cite" cite="mid:1@acme.test"><p>Kiedy dostawa?</p></blockquote>`,
    ],
    [
      "Yahoo",
      `<div class="ydp1"><div>Dostawa będzie w piątek.</div><div><br></div></div><div id="ydp2" class="ydp2yahoo_quoted yahoo_quoted"><div><div>${WROTE}</div><div>&nbsp;</div><div><div>Kiedy dostawa?</div></div></div></div>`,
    ],
    ["inny program", `Dostawa będzie w piątek.<br><br>${WROTE}<br><blockquote>Kiedy dostawa?</blockquote>`],
  ])("zwija cytat z programu %s razem z wierszem nad nim", (_, html) => {
    expect(fold(html)).toEqual(FOLDED);
  });

  it.each([
    [
      "Outlook",
      `<div class="WordSection1"><p>Dostawa będzie w piątek.</p><p>&nbsp;</p><div><div style="border:none;border-top:solid #E1E1E1 1.0pt"><p>${OUTLOOK_ROWS}</p></div></div><p>Kiedy dostawa?</p></div>`,
    ],
    [
      "Outlook w przeglądarce",
      `${OWN}<div id="appendonsend"></div><hr style="width:98%"><div id="divRplyFwdMsg" dir="ltr"><font>${OUTLOOK_ROWS}</font></div><div>Kiedy dostawa?</div>`,
    ],
    [
      "Outlook na telefonie",
      `${OWN}<div id="ms-outlook-mobile-signature"></div><div id="mail-editor-reference-message-container"><div><div style="border-top:1pt solid">${OUTLOOK_ROWS}</div></div><div>Kiedy dostawa?</div></div>`,
    ],
  ])("zwija nagłówek i całą resztę z programu %s", (_, html) => {
    expect(fold(html)).toEqual(OUTLOOK);
  });

  it("odpowiedzi między cytatami zostają widoczne, a zwija się tylko koniec", () => {
    const inline = `<div class="gmail_quote"><div class="gmail_attr">${WROTE}</div><blockquote>Ile?</blockquote><div>Pięć sztuk.</div><blockquote>Kiedy?</blockquote></div>`;
    expect(fold(OWN + inline)).toBeNull();
    const mixed = `<div>Tak:</div><blockquote type="cite">Ile?</blockquote><div>Pięć sztuk.</div><blockquote type="cite">Kiedy?</blockquote>`;
    expect(fold(mixed)).toEqual({ own: "Tak: Ile? Pięć sztuk.", history: "Kiedy?" });
    expect(fold(`<p>Tak:</p><blockquote type="cite">Ile?</blockquote><p>Pięć sztuk.</p>`)).toBeNull();
  });

  it("sam cytat, przekazana wiadomość i zwykły cytat w tekście zostają widoczne", () => {
    expect(fold(`<div class="gmail_quote">${WROTE}<blockquote>Kiedy dostawa?</blockquote></div>`)).toBeNull();
    const forwarded = `<div class="gmail_attr">---------- Forwarded message ---------<br>From: Anna</div>Faktura`;
    expect(fold(`<div>Do wiadomości</div><div class="gmail_quote">${forwarded}</div>`)).toBeNull();
    const own = quoteContent({ kind: "forward", header: "Przekazana wiadomość\nOd: Anna", html: "Faktura" });
    expect(fold(messageHtml("<p>Do wiadomości</p>", own))).toBeNull();
    expect(fold("<p>Jak mówi przysłowie:</p><blockquote>Kto pyta, nie błądzi.</blockquote>")).toBeNull();
    expect(fold("<p>Od: poniedziałku pracujemy krócej.</p><p>Temat: godziny</p>")).toBeNull();
  });

  it("podpis pod cytatem zostaje, a dłuższa rozmowa zwija się w jednym miejscu", () => {
    const quote = `<blockquote type="cite"><p>Tak</p><p>${WROTE}</p><blockquote type="cite">Kiedy dostawa?</blockquote></blockquote>`;
    const signature = '<div class="gmail_signature">Jan, magazyn</div>';
    expect(fold(`${OWN}<p>${WROTE}</p>${quote}${signature}`)).toEqual({
      own: "Dostawa będzie w piątek. Jan, magazyn",
      history: expect.stringMatching(/^W dniu .*Tak.*Kiedy dostawa\?$/),
    });
  });

  it("bez zgody aplikacji nic nie zwija", () => {
    const html = `${OWN}<blockquote type="cite">Kiedy?</blockquote>`;
    const { page } = messageDocument(html, { remoteImages: false, colors: null });
    expect(page).not.toContain(HISTORY_CLASS);
  });

  it("radzi sobie z bardzo długą wiadomością", () => {
    const quotes = "<div>Tak</div><blockquote type=cite>Ile?</blockquote>".repeat(4000);
    const nested = '<div class="gmail_quote">'.repeat(400) + "x" + "</div>".repeat(400);
    expect(fold(`${OWN}${quotes}<p>Koniec</p>${nested}`)?.history).toBe("x");
  }, 20_000);
});
