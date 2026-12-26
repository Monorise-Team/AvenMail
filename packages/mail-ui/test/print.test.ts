import { emlFileName, readerDate } from "@aven/client/display";
import type { Message } from "@aven/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { printDocument, printMessage, printTitle } from "../src/lib/print.js";

const baseMessage: Message = {
  uid: 42,
  messageId: "<42@acme.test>",
  inReplyTo: null,
  references: [],
  subject: "Faktura: 12/2026 <pilne>",
  from: { name: "Anna <Dział>", address: "anna@acme.test" },
  to: [{ name: "Jan Kowalski", address: "jan@acme.test" }],
  cc: [{ name: "Marta", address: "marta@acme.test" }],
  bcc: [],
  replyTo: [],
  date: "2026-12-20T14:35:00.000Z",
  preview: "Podgląd",
  seen: true,
  flagged: false,
  answered: false,
  draft: false,
  hasAttachments: true,
  size: 2048,
  html: '<p onclick="x()">Treść wiadomości</p><script>alert(1)</script><details><summary>Starsza wiadomość</summary><p>Historia</p></details><img src="https://acme.test/logo.png" alt="Logo">',
  text: "Treść wiadomości",
  attachments: [
    { id: "1", filename: "<b>umowa</b>.pdf", contentType: "application/pdf", size: 2048, inline: false },
    { id: "2", filename: "inline.png", contentType: "image/png", size: 512, inline: true },
  ],
};

const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");

afterEach(() => {
  document.title = "";
  for (const frame of document.querySelectorAll("iframe")) frame.remove();
  vi.useRealTimers();
});

describe("printTitle", () => {
  it("czyści tytuł wydruku tak samo jak nazwę pliku .eml", () => {
    expect(printTitle(baseMessage)).toBe(emlFileName(baseMessage.subject, baseMessage.uid).replace(/\.eml$/, ""));
    expect(printTitle({ subject: "", uid: 9 })).toBe("wiadomość-9");
  });
});

describe("printDocument", () => {
  it("zawiera nagłówek, datę, treść i nazwy załączników bez treści plików i bez pustego UDW", () => {
    const html = printDocument(baseMessage, { remoteImages: false });
    const doc = parse(html);

    expect(doc.querySelector("h1.aven-print-subject")?.textContent).toBe("Faktura: 12/2026 <pilne>");
    const rows = [...doc.querySelectorAll(".aven-print-meta tr")].map((row) => [
      row.querySelector("th")?.textContent,
      row.querySelector("td")?.textContent,
    ]);
    expect(rows).toEqual([
      ["Od", '"Anna <Dział>" <anna@acme.test>'],
      ["Do", "Jan Kowalski <jan@acme.test>"],
      ["DW", "Marta <marta@acme.test>"],
      ["Data", readerDate(baseMessage.date)],
    ]);

    expect(doc.querySelector("#aven-page")?.textContent).toContain("Treść wiadomości");
    const attachments = [...doc.querySelectorAll(".aven-print-attachments li")].map((item) => item.textContent);
    expect(attachments).toEqual(["<b>umowa</b>.pdf (2 KB)"]);
    expect(html).not.toContain("inline.png");
    expect(html).toContain("@page{margin:15mm}");
    expect(html).toMatch(/#aven-page\{[^}]*print-color-adjust:exact\}/);
  });

  it("escapuje HTML w temacie, nazwach i plikach oraz nie zostawia skryptów", () => {
    const html = printDocument(baseMessage, { remoteImages: false });
    const doc = parse(html);

    expect(doc.querySelector("script")).toBeNull();
    expect(html).not.toMatch(/onclick|alert\(1\)/);
    expect(html).toContain("&lt;pilne&gt;");
    expect(html).toContain("&lt;b&gt;umowa&lt;/b&gt;.pdf");
    expect(html).toContain("default-src 'none';");
  });

  it("ukrywa obrazy z internetu bez zgody i pokazuje je po zgodzie", () => {
    const withoutConsent = printDocument(baseMessage, { remoteImages: false });
    expect(withoutConsent).toContain("img-src data:;");
    expect(withoutConsent).not.toContain("https://acme.test/logo.png");
    expect(parse(withoutConsent).querySelector(".aven-image")?.textContent).toBe("Logo");

    const withConsent = printDocument(baseMessage, { remoteImages: true });
    expect(withConsent).toContain("img-src data: https: http:;");
    expect(parse(withConsent).querySelector("img")?.getAttribute("src")).toBe("https://acme.test/logo.png");
  });

  it("rozwija elementy details", () => {
    const doc = parse(printDocument(baseMessage, { remoteImages: false }));
    expect(doc.querySelector("details")?.hasAttribute("open")).toBe(true);
    expect(doc.querySelector("details")?.textContent).toContain("Historia");
  });

  it("drukuje wiadomość tekstową jako zwykły tekst z zachowaniem wierszy", () => {
    const plain: Message = {
      ...baseMessage,
      html: null,
      text: "Wiersz 1\r\n<b>tekst</b>",
      attachments: [],
    };
    const doc = parse(printDocument(plain, { remoteImages: false }));
    expect(doc.querySelector(".aven-print-plain")?.textContent).toBe("Wiersz 1\n<b>tekst</b>");
    expect(doc.querySelector(".aven-print-plain b")).toBeNull();
    expect(doc.querySelector(".aven-print-attachments")).toBeNull();
  });
});

describe("printMessage", () => {
  it("drukuje w ramce poza ekranem bez skryptów, ustawia tytuł i sprząta po afterprint", async () => {
    document.title = "AvenMail";
    const printing = printMessage(baseMessage, { remoteImages: false });
    const frame = document.querySelector("iframe");
    expect(frame).not.toBeNull();
    expect(frame?.getAttribute("sandbox")).toBe("allow-same-origin allow-modals");
    expect(frame?.getAttribute("sandbox")).not.toContain("allow-scripts");
    expect(frame?.style.display).not.toBe("none");

    const printWindow = frame!.contentWindow!;
    const focus = vi.spyOn(printWindow, "focus").mockImplementation(() => undefined);
    const print = vi.spyOn(printWindow, "print").mockImplementation(() => undefined);
    frame!.dispatchEvent(new Event("load"));
    await printing;

    expect(focus).toHaveBeenCalledTimes(1);
    expect(print).toHaveBeenCalledTimes(1);
    expect(document.title).toBe(printTitle(baseMessage));

    printWindow.dispatchEvent(new Event("afterprint"));
    expect(document.querySelector("iframe")).toBeNull();
    expect(document.title).toBe("AvenMail");
  });

  it("usuwa poprzednią ramkę przy rozpoczęciu kolejnego drukowania", async () => {
    document.title = "AvenMail";
    const first = printMessage(baseMessage, { remoteImages: false });
    const firstFrame = document.querySelector("iframe")!;
    vi.spyOn(firstFrame.contentWindow!, "focus").mockImplementation(() => undefined);
    vi.spyOn(firstFrame.contentWindow!, "print").mockImplementation(() => undefined);
    firstFrame.dispatchEvent(new Event("load"));
    await first;
    expect(document.querySelectorAll("iframe")).toHaveLength(1);

    const second = printMessage({ ...baseMessage, uid: 43, subject: "Druga" }, { remoteImages: false });
    const frames = document.querySelectorAll("iframe");
    expect(frames).toHaveLength(1);
    expect(frames[0]).not.toBe(firstFrame);
    expect(document.title).toBe("AvenMail");

    vi.spyOn(frames[0]!.contentWindow!, "focus").mockImplementation(() => undefined);
    vi.spyOn(frames[0]!.contentWindow!, "print").mockImplementation(() => undefined);
    frames[0]!.dispatchEvent(new Event("load"));
    await second;
    expect(document.title).toBe("Druga");

    frames[0]!.contentWindow!.dispatchEvent(new Event("afterprint"));
    expect(document.querySelector("iframe")).toBeNull();
    expect(document.title).toBe("AvenMail");
  });
});
