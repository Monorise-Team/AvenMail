import { describe, expect, it } from "vitest";
import {
  adaptDeclarations,
  adaptElement,
  adaptStyleSheet,
  isBackdrop,
  parseColor,
  type ColorScope,
  type MessageMode,
} from "../src/display/index.js";

const adapt = (css: string, mode: MessageMode, scope: ColorScope = "page", remoteImages = false) =>
  adaptDeclarations(css, { mode, remoteImages, scope });

/** Kontrast WCAG koloru z tłem karty w trybie ciemnym. */
function contrast(color: string, background: string): number {
  const luminance = (value: string) => {
    const { r, g, b } = parseColor(value)!;
    const [red, green, blue] = [r, g, b].map((channel) => {
      const part = channel / 255;
      return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
  };
  const [light, dark] = [luminance(color), luminance(background)].sort((a, b) => b - a);
  return (light! + 0.05) / (dark! + 0.05);
}

describe("kolory CSS", () => {
  it("czyta zapisy z wiadomości, a zmienne i słowa kluczowe pomija", () => {
    expect(parseColor("#fff")).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseColor("RGB(0, 128 ,255)")).toEqual({ r: 0, g: 128, b: 255, a: 1 });
    expect(parseColor("rgb(0 0 0 / 50%)")).toEqual({ r: 0, g: 0, b: 0, a: 0.5 });
    expect(parseColor("hsl(120, 100%, 50%)")).toEqual({ r: 0, g: 255, b: 0, a: 1 });
    expect(parseColor("windowtext")).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    for (const value of ["inherit", "var(--x)", "none", "transparent", "#12345", "rgb(a,b,c)", ""]) {
      expect(parseColor(value)).toBeNull();
    }
  });
});

describe("wiadomość na karcie aplikacji", () => {
  it("białe tło znika w obu trybach", () => {
    for (const mode of ["light", "dark"] as const) {
      expect(adapt("background:#ffffff", mode)).toEqual({ css: "background:transparent", scope: "page" });
      expect(adapt("background-color:white !important", mode).css).toBe("background-color:transparent !important");
    }
  });

  it("szare tło zostaje lekkim odcieniem, a tło całej wiadomości znika", () => {
    expect(adapt("background:#f0f0f0", "light").css).toMatch(/^background:rgba\(0, 0, 0, 0\.0\d+\)$/);
    expect(adapt("background:#f0f0f0", "dark").css).toMatch(/^background:rgba\(255, 255, 255, 0\.0\d+\)$/);
    expect(
      adaptDeclarations("background:#eee", { mode: "light", remoteImages: false, scope: "page", backdrop: true }),
    ).toEqual({ css: "background:transparent", scope: "page" });
    expect(isBackdrop("TABLE", "100%", null)).toBe(true);
    expect(isBackdrop("table", null, "margin:0;width: 100%")).toBe(true);
    expect(isBackdrop("table", "600", null)).toBe(false);
    expect(isBackdrop("div", "100%", null)).toBe(false);
  });

  it("w trybie jasnym nie rusza tekstu ani obramowań", () => {
    const css = "color:#1f497d;border:1px solid #ccc";
    expect(adapt(css, "light").css).toBe(css);
  });

  it("w trybie ciemnym każdy ciemny tekst da się przeczytać, a jasny zostaje", () => {
    for (const color of ["#000000", "#1f497d", "#cc0000", "#0000ff", "#333", "purple", "#6b7280", "green"]) {
      const { css } = adapt(`color:${color}`, "dark");
      expect(contrast(css.slice("color:".length), "#14222c"), color).toBeGreaterThan(4.5);
    }
    expect(adapt("color:#ffffff", "dark").css).toBe("color:#ffffff");
  });

  it("kolorowe tło nadawcy zostaje razem z tym, co na nim leży", () => {
    const header = adapt("background:#a93226;color:#fff", "dark");
    expect(header).toEqual({ css: "background:#a93226;color:#fff", scope: "island" });
    expect(adapt("color:#000;background:#fff", "dark", header.scope).css).toBe("color:#000;background:#fff");
  });

  it("jasne kolorowe tło w trybie ciemnym ciemnieje i zostawia czytelny tekst", () => {
    const { css, scope } = adapt("background:#fff3cd;color:#664d03", "dark");
    const [background, color] = css.split(";").map((part) => part.split(":")[1]!);
    expect(scope).toBe("tinted");
    expect(contrast(color!, background!)).toBeGreaterThan(4.5);
  });

  it("biały przycisk z kolorowym napisem zostaje biały", () => {
    const css = "background:#fff;color:#a93226;border-radius:4px";
    expect(adapt(css, "dark")).toEqual({ css, scope: "island" });
  });

  it("nie zmienia adresów obrazów, a obraz w tle zatrzymuje dopasowanie", () => {
    const image = 'background:url("data:image/png;base64,AA;red==") #fff';
    expect(adapt(image, "dark")).toEqual({ css: image, scope: "island" });
    const remote = "background:url(https://acme.test/white.png) #fff";
    expect(adapt(remote, "dark").css).toBe("background:url(https://acme.test/white.png) transparent");
    expect(adapt(remote, "dark", "page", true).scope).toBe("island");
  });

  it("dopasowuje arkusz razem z warunkami i pomija tryb kolorów nadawcy", () => {
    const sheet = ".a, .b{background:#fff;color:#000}@media (max-width:600px){.a{color:#000!important}}";
    const css = adaptStyleSheet(`:root{color-scheme:light dark}${sheet}`, { mode: "dark", remoteImages: false });
    expect(css).toBe(
      ":root{}.a, .b{background:transparent;color:#eeeeee}@media (max-width:600px){.a{color:#eeeeee!important}}",
    );
  });

  it("dopasowuje stare atrybuty tabel i czcionek", () => {
    const options = { mode: "dark", remoteImages: false, scope: "page" } as const;
    const none = { style: null, bgcolor: null, color: null, image: false };
    expect(adaptElement({ ...none, bgcolor: "FFFFFF" }, options)).toMatchObject({ bgcolor: null, style: null });
    expect(adaptElement({ ...none, bgcolor: "#003366" }, options)).toMatchObject({
      bgcolor: "#003366",
      scope: "island",
    });
    expect(adaptElement({ ...none, bgcolor: "#eeeeee" }, options).style).toMatch(/^background-color:rgba\(255/);
    expect(adaptElement({ ...none, color: "#000000" }, options).color).toBe("#eeeeee");
  });
});
