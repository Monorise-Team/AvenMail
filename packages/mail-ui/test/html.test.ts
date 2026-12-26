import type { PageColors } from "@aven/client/display";
import { describe, expect, it } from "vitest";
import { messageDocument } from "../src/index.js";

const card: PageColors = { mode: "dark", text: "#eeeeee", link: "#88ccff", border: "#444444" };
const open = (html: string, options: { remoteImages?: boolean; colors?: PageColors | null } = {}) => {
  const { page, hasRemoteImages } = messageDocument(html, { remoteImages: false, colors: card, ...options });
  const document = new DOMParser().parseFromString(page, "text/html");
  return { page, hasRemoteImages, body: document.querySelector("#aven-page > div")! };
};

describe("bezpieczny HTML wiadomości", () => {
  it("usuwa skrypty, formularze i obsługę zdarzeń", () => {
    const { page, body } = open(
      '<p onclick="x()">Cześć</p><script>alert(1)</script><form action="https://zle.test"><input name="p">Hasło</form><iframe src="https://zle.test"></iframe><svg><script>1</script></svg>',
    );
    expect(page).not.toMatch(/alert|onclick|<form|<input|<iframe|<svg|zle\.test/);
    expect(body.textContent).toBe("CześćHasło");
  });

  it("zostawia tylko bezpieczne linki i nie zdradza im strony", () => {
    const { body } = open(
      '<a href="java&#9;script:alert(1)">a</a><a href="https://acme.test/" target="_top">b</a><a href="#c">c</a>',
    );
    const links = [...body.querySelectorAll("a")].map((link) => link.outerHTML);
    expect(links).toEqual([
      "<a>a</a>",
      '<a href="https://acme.test/" rel="noopener noreferrer">b</a>',
      '<a href="#c" target="_self">c</a>',
    ]);
  });

  it("obrazy z internetu pokazuje dopiero po zgodzie, a pikseli śledzących nigdy", () => {
    const html =
      '<img src="https://acme.test/a.png" alt="Baner"><img src="https://acme.test/p.gif" width="1" height="1"><img src="data:image/png;base64,AA==">';
    const hidden = open(html);
    expect(hidden.page).toContain("img-src data:;");
    expect(hidden.page).not.toContain("acme.test");
    expect(hidden.hasRemoteImages).toBe(true);
    expect(hidden.body.querySelector(".aven-image")?.textContent).toBe("Baner");
    const shown = open(html, { remoteImages: true });
    expect(shown.page).toContain("img-src data: https: http:;");
    expect([...shown.body.querySelectorAll("img")].map((image) => image.getAttribute("src"))).toEqual([
      "https://acme.test/a.png",
      "data:image/png;base64,AA==",
    ]);
    expect(open('<img src="https://acme.test/p.gif" width="1" height="1">').hasRemoteImages).toBe(false);
  });

  it("wykrywa obrazy z internetu także w tle", () => {
    expect(open('<table background="https://acme.test/t.png"></table>').hasRemoteImages).toBe(true);
    expect(open('<p style="background:url(https://acme.test/t.png)">x</p>').hasRemoteImages).toBe(true);
    expect(open("<style>p{background:url(https://acme.test/t.png)}</style>").hasRemoteImages).toBe(true);
    expect(open("<p>x</p>").hasRemoteImages).toBe(false);
  });
});

describe("wygląd wiadomości na karcie", () => {
  const newsletter =
    '<html><head><style>body{background:#f4f4f4}.t{color:#000}</style></head><body><table width="100%" bgcolor="#eeeeee"><tr><td><table width="600" bgcolor="#ffffff"><tr><td class="t" style="background:#a93226;color:#fff"><b style="color:#000">Oferta</b></td></tr></table></td></tr></table></body></html>';

  it("zdejmuje białą kartkę i szare tło, a kolory marki zostawia", () => {
    const { page, body } = open(newsletter);
    expect(body.getAttribute("style")).toBe("background:transparent");
    expect(body.querySelectorAll("[bgcolor]")).toHaveLength(0);
    expect(body.querySelector("td.t")?.getAttribute("style")).toBe("background:#a93226;color:#fff");
    expect(body.querySelector("b")?.getAttribute("style")).toBe("color:#000");
    expect(page).toContain(".t{color:#eeeeee}");
  });

  it("oryginalne kolory zostawia bez zmian", () => {
    const { page, body } = open(newsletter, { colors: null });
    expect(body.getAttribute("style")).toBe("background:#f4f4f4");
    expect(body.querySelectorAll("[bgcolor]")).toHaveLength(2);
    expect(page).toContain(".t{color:#000}");
  });

  it("wiadomość z ciemnym tłem dostaje odstęp i zachowuje jasny tekst", () => {
    const { body } = open('<body bgcolor="#112233" text="#ffffff"><p style="background:#fff;color:#000">x</p></body>');
    expect(body.classList.contains("aven-filled")).toBe(true);
    expect(body.getAttribute("bgcolor")).toBe("#112233");
    expect(body.querySelector("p")?.getAttribute("style")).toBe("background:#fff;color:#000");
  });
});
