import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { readDraftRequest, readSendRequest } from "@/server/attachments";

/** Treść formularza w zapisie Expo: nazwa pliku zawsze przez `encodeURIComponent` (`expo/src/winter/fetch`). */
function phoneForm(filename: string): string {
  return [
    "--granica",
    'content-disposition: form-data; name="message"',
    "",
    JSON.stringify({ to: [{ name: null, address: "anna@acme.test" }], subject: "Umowa", text: "" }),
    "--granica",
    `content-disposition: form-data; name="files"; filename="${filename}"`,
    "content-type: application/pdf",
    "",
    "plik",
    "--granica--",
    "",
  ].join("\r\n");
}

async function fileName(filename: string, client?: string): Promise<string | null> {
  const request = new NextRequest("http://aven.localhost:3000/api/v1/accounts/1/send", {
    method: "POST",
    headers: {
      "content-type": "multipart/form-data; boundary=granica",
      ...(client ? { "x-monorise-client": client } : {}),
    },
    body: phoneForm(filename),
  });
  const { files } = await readSendRequest(request);
  expect(files.map(({ content }) => content.toString())).toEqual(["plik"]);
  return files[0]!.filename;
}

describe("nazwy plików wysłanych z telefonu", () => {
  it("odczytuje zapis Expo, a nazwy z przeglądarki nie rusza", async () => {
    const encoded = encodeURIComponent("Żółty plan 100%.pdf");
    expect(await fileName(encoded, "avenmail-mobile/1.2.0")).toBe("Żółty plan 100%.pdf");
    expect(await fileName("Rabat%20.pdf")).toBe("Rabat%20.pdf");
  });

  it("zepsuty zapis i ścieżka nie przechodzą dalej", async () => {
    expect(await fileName("100%.pdf", "avenmail-mobile/1.2.0")).toBe("100%.pdf");
    expect(await fileName(encodeURIComponent("../../umowa.pdf"), "avenmail-mobile/1.2.0")).toBe("umowa.pdf");
  });

  it("wersja robocza z telefonu też odczytuje nazwy plików z Expo", async () => {
    const encoded = encodeURIComponent("Szkic oferty 2026.pdf");
    const request = new NextRequest("http://aven.localhost:3000/api/v1/accounts/1/drafts", {
      method: "POST",
      headers: {
        "content-type": "multipart/form-data; boundary=granica",
        "x-monorise-client": "avenmail-mobile/1.2.0",
      },
      body: [
        "--granica",
        'content-disposition: form-data; name="message"',
        "",
        JSON.stringify({ subject: "Szkic" }),
        "--granica",
        `content-disposition: form-data; name="files"; filename="${encoded}"`,
        "content-type: application/pdf",
        "",
        "plik",
        "--granica--",
        "",
      ].join("\r\n"),
    });
    const { message, files } = await readDraftRequest(request);
    expect(message).toMatchObject({ to: [], cc: [], bcc: [], subject: "Szkic", text: "", attachments: [] });
    expect(files.map(({ filename }) => filename)).toEqual(["Szkic oferty 2026.pdf"]);
  });
});
