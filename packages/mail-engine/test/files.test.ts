import type { MessageStructureObject } from "imapflow";
import { describe, expect, it } from "vitest";
import { attachmentFilename, fileParts } from "../src/files.js";

const part = (part: string, type: string, more: Partial<MessageStructureObject> = {}): MessageStructureObject =>
  ({ part, type, ...more }) as MessageStructureObject;
const attached = (filename: string): Partial<MessageStructureObject> => ({
  disposition: "attachment",
  dispositionParameters: { filename },
});
const ids = (node: MessageStructureObject) => fileParts(node).map((found) => found.part);

describe("pliki w budowie wiadomości", () => {
  it("bierze załączniki, a pomija treść i obraz wstawiony w treść", () => {
    const message = part("", "multipart/mixed", {
      childNodes: [
        part("1", "multipart/related", {
          childNodes: [
            part("1.1", "text/html"),
            part("1.2", "image/png", { id: "<logo@acme.test>", disposition: "inline" }),
            // Apple Mail dołącza tak zwykłe pliki; bez obrazu w treści nie da się ich pominąć
            part("1.3", "application/pdf", { id: "<umowa@acme.test>", parameters: { name: "umowa.pdf" } }),
          ],
        }),
        part("2", "application/zip", attached("plany.zip")),
        part("3", "text/plain", attached("notatka.txt")),
      ],
    });
    expect(ids(message)).toEqual(["1.3", "2", "3"]);
  });

  it("dołączona wiadomość to jeden plik, bez plików, które ma w środku", () => {
    const message = part("", "multipart/mixed", {
      childNodes: [
        part("1", "text/plain"),
        part("2", "message/rfc822", { childNodes: [part("2.1", "application/pdf", attached("w-srodku.pdf"))] }),
      ],
    });
    expect(ids(message)).toEqual(["2"]);
    expect(attachmentFilename({ contentType: "message/rfc822" })).toBe("wiadomość.eml");
    expect(attachmentFilename({ contentType: "application/pdf" })).toBeNull();
  });

  it("wiadomość może być samym plikiem albo nie mieć żadnego", () => {
    expect(fileParts(part("1", "application/pdf", attached("faktura.pdf")))).toHaveLength(1);
    expect(fileParts(part("1", "text/plain", { parameters: { name: "tresc.txt" } }))).toEqual([]);
    expect(fileParts(undefined)).toEqual([]);
  });
});
