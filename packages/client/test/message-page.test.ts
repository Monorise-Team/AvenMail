import { describe, expect, it } from "vitest";
import {
  bodyStyle,
  cleanCss,
  hasRemoteCssImage,
  isSafeLink,
  isTrackingImage,
  messagePage,
  normalizeUrl,
  type PageColors,
} from "../src/display/index.js";

const card: PageColors = { mode: "dark", text: "#eeeeee", link: "#88ccff", border: "#444444" };

describe("strona z treścią wiadomości", () => {
  it("blokuje skrypty i formularze, a obrazy z internetu wpuszcza dopiero po zgodzie", () => {
    const blocked = messagePage("<p>x</p>", { remoteImages: false, target: "phone", colors: card });
    expect(blocked).toContain("default-src 'none'; img-src data:;");
    expect(blocked).toContain("form-action 'none'");
    const phone = messagePage("<p>x</p>", { remoteImages: true, target: "phone", colors: card });
    expect(phone).toContain("img-src data: https:;");
  });

  it("na karcie jest przezroczysta w trybie aplikacji, a oryginał to biała kartka", () => {
    for (const target of ["frame", "phone"] as const) {
      const page = messagePage("", { remoteImages: false, target, colors: card });
      expect(page).toContain(":root{color-scheme:dark;background:transparent}");
      // Kolor linków ustępuje stylom nadawcy
      expect(page).toContain(":where(a[href]){color:#88ccff}");
      const original = messagePage("", { remoteImages: false, target, colors: null });
      expect(original).toContain(":root{color-scheme:light;background:#ffffff}");
    }
  });
});

describe("czyszczenie stylów i adresów", () => {
  it("usuwa ze stylów wszystko, co wczytuje albo uruchamia", () => {
    expect(cleanCss('@import url("https://zle.test/a.css");.a{color:red}')).toBe(".a{color:red}");
    expect(cleanCss("width:expression(alert(1));behavior:url(x);-moz-binding:url(y)")).not.toMatch(
      /expression|behavior|binding/,
    );
    expect(cleanCss("</style><script>")).toBe("<\\/style><script>");
  });

  it("wysokość okna zamienia na piksele, a tryb ciemny systemu wyłącza", () => {
    expect(cleanCss("height:100vh;min-height:50.5dvh;width:10vmax")).toBe("height:800px;min-height:404px;width:80px");
    expect(cleanCss("@media (prefers-color-scheme: dark){a{}}")).toBe("@media (max-width:0){a{}}");
    expect(cleanCss("width:50vw;margin:.a100vh")).toBe("width:50vw;margin:.a100vh");
  });

  it("rozpoznaje piksele śledzące, ale nie zwykłe obrazy", () => {
    const image = { src: "https://acme.test/a.png", width: null, height: null, style: null };
    expect(isTrackingImage(image)).toBe(false);
    expect(isTrackingImage({ ...image, width: "600", height: "1" })).toBe(false);
    expect(isTrackingImage({ ...image, width: "1", height: "1" })).toBe(true);
    expect(isTrackingImage({ ...image, style: "width:1px; height:1px" })).toBe(true);
    expect(isTrackingImage({ ...image, style: "display:none" })).toBe(true);
    expect(isTrackingImage({ ...image, src: "https://acme.test/wf/open?upn=1" })).toBe(true);
    expect(isTrackingImage({ ...image, src: "data:image/gif;base64,R0=", width: "1", height: "1" })).toBe(false);
  });

  it("przepuszcza tylko zwykłe linki", () => {
    expect(isSafeLink(normalizeUrl(" java\nscript:x"))).toBe(false);
    for (const url of ["https://acme.test", "mailto:anna@acme.test", "tel:+48", "#a"]) {
      expect(isSafeLink(url)).toBe(true);
    }
    expect(hasRemoteCssImage("background: url( 'https://acme.test/t.png')")).toBe(true);
    expect(hasRemoteCssImage("background:url(data:image/png;base64,AA)")).toBe(false);
  });

  it("wygląd znacznika <body> składa z arkusza i atrybutów", () => {
    const sheet = "p{margin:0}body, td{color:#333;background-color:#111;font:14px Arial}.body{background:red}";
    expect(bodyStyle({ style: "padding:8px", text: "ffffff", bgcolor: null, sheet })).toBe(
      "background-color:#111;color:#ffffff;padding:8px",
    );
    expect(bodyStyle({ style: null, text: null, bgcolor: "112233", sheet: "" })).toBe("background-color:#112233");
    expect(bodyStyle({ style: null, text: null, bgcolor: "red;x:url(y)", sheet: "" })).toBeNull();
  });
});
