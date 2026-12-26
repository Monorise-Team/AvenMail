import { describe, expect, it } from "vitest";
import {
  afterSave,
  attachmentsLabel,
  decodeText,
  draftFiles,
  emptyDraft,
  fileKind,
  fileLabel,
  limitConcurrency,
  pictureThumbnails,
  previewType,
  type MailFile,
} from "../src/display/index.js";

const file = (name: string, contentType = "application/octet-stream", size = 10): MailFile => ({
  key: name,
  name,
  size,
  contentType,
  source: { folder: "INBOX", uid: 7, id: name },
});

describe("pliki", () => {
  it("rozpoznaje rodzaj po nazwie, a bez rozszerzenia po typie", () => {
    expect(fileKind(file("Faktura 12.PDF"))).toBe("pdf");
    expect(fileKind(file("IMG_2041.jpg"))).toBe("image");
    expect(fileKind(file("zestawienie.xlsx"))).toBe("sheet");
    expect(fileKind(file("skan", "image/jpeg"))).toBe("image");
    expect(fileKind(file("program.exe"))).toBe("other");
    expect(fileLabel(file("zestawienie.xlsx"))).toBe("XLSX");
    expect(fileLabel(file("skan", "image/jpeg"))).toBe("JPEG");
    expect(fileLabel(file("załącznik"))).toBe("Plik");
  });

  it("nigdy nie pokazuje HTML i SVG, także gdy udają zdjęcie", () => {
    expect(previewType(file("strona.html", "text/html"))).toBeNull();
    expect(previewType(file("strona", "text/html"))).toBeNull();
    expect(previewType(file("logo.svg", "image/svg+xml"))).toBeNull();
    expect(previewType(file("logo", "image/svg+xml"))).toBeNull();
    // Rozszerzenie wygrywa, więc przeglądarka dostanie JPEG, a nie dokument
    expect(previewType(file("zdjęcie.jpg", "text/html"))).toBe("image/jpeg");
    expect(previewType(file("dane.xml", "image/svg+xml"))).toBe("text/plain");
    expect(previewType(file("umowa.pdf"))).toBe("application/pdf");
  });

  it("miniatury pobiera do limitu, a zdjęć z urządzenia nie liczy", () => {
    const photos = [file("a.jpg", "", 60), file("b.pdf", "", 5), file("c.jpg", "", 60), file("d.png", "", 40)];
    expect([...pictureThumbnails(photos, 100)]).toEqual(["a.jpg", "d.png"]);
    const local = { ...file("nowe.png", "", 500), source: new Blob(["x"]) };
    expect([...pictureThumbnails([local], 100)]).toEqual(["nowe.png"]);
  });

  it("zapis wersji roboczej nie zmienia klucza ani źródła miniatury", () => {
    const photo = new Blob(["png"], { type: "image/png" });
    const stored = { folder: "INBOX", uid: 7, id: "2" };
    const draft = {
      ...emptyDraft,
      attachments: [
        { name: "nowe.png", size: 3, file: photo },
        { name: "umowa.pdf", size: 9, ref: stored },
      ],
    };
    // Serwer oddaje najpierw pliki ze skrzynki, a potem nowe
    const save = (from: typeof draft, uid: number, names: string[]) =>
      afterSave(from, from, {
        folder: "Drafts",
        uid,
        attachments: names.map((filename, index) => ({
          id: String(index + 2),
          filename,
          contentType: "x/y",
          size: 3,
          inline: false,
        })),
      }) as typeof draft;
    const before = draftFiles(draft.attachments);
    const after = draftFiles(
      save(save(draft, 20, ["umowa.pdf", "nowe.png"]), 21, ["nowe.png", "umowa.pdf"]).attachments,
    );
    expect(after.map(({ key }) => key)).toEqual(before.map(({ key }) => key));
    expect(after[0]).toMatchObject({ contentType: "image/png", source: photo });
    expect(after[1]!.source).toEqual({ folder: "Drafts", uid: 21, id: "3" });
  });

  it("czyta polskie litery z pliku w UTF-8, windows-1250 i ISO-8859-2", () => {
    const bytes = (...codes: number[]) => new Uint8Array(codes).buffer;
    expect(decodeText(new TextEncoder().encode("Zażółć gęślą jaźń").buffer)).toBe("Zażółć gęślą jaźń");
    expect(decodeText(bytes(0x9c, 0x9f, 0xb9, 0xea))).toBe("śźąę");
    expect(decodeText(bytes(0xb6, 0xbc, 0xb1, 0xea))).toBe("śźąę");
    expect(decodeText(bytes(0xff, 0xfe, 0x05, 0x01))).toBe("ą");
  });

  it("uruchamia najwyżej tyle zadań naraz, także po błędzie", async () => {
    const inTurn = limitConcurrency(2);
    let running = 0;
    let most = 0;
    const task = (fails: boolean) => async () => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 1));
      running -= 1;
      if (fails) throw new Error("x");
      return 1;
    };
    const results = await Promise.allSettled([true, false, false, true, false].map((fails) => inTurn(task(fails))));
    expect(results.map(({ status }) => status)).toEqual([
      "rejected",
      "fulfilled",
      "fulfilled",
      "rejected",
      "fulfilled",
    ]);
    expect(most).toBe(2);
  });

  it("odmienia liczbę załączników", () => {
    expect([1, 2, 5, 12, 22, 25].map(attachmentsLabel)).toEqual([
      "1 załącznik",
      "2 załączniki",
      "5 załączników",
      "12 załączników",
      "22 załączniki",
      "25 załączników",
    ]);
  });
});
