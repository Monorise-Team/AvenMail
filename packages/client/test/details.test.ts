import { describe, expect, it } from "vitest";
import {
  decodeSourcePreview,
  emlFileName,
  formatAuthenticationCheck,
  senderVerdict,
  SOURCE_PREVIEW_MAX_BYTES,
} from "../src/display/index.js";

describe("senderVerdict", () => {
  it("potwierdza nadawcę, gdy DMARC ma wynik pass", () => {
    expect(
      senderVerdict(
        {
          spf: { result: "fail", domain: "other.test" },
          dkim: null,
          dmarc: { result: "pass", domain: "acme.com" },
          server: "mx.acme.test",
          trusted: true,
        },
        "anna@acme.com",
      ),
    ).toEqual({
      tone: "success",
      title: "Nadawca potwierdzony",
      description: "Serwer Twojej poczty sprawdził, że wiadomość wysłano z domeny acme.com.",
    });
  });

  it("potwierdza nadawcę, gdy DKIM albo SPF ma wynik pass dla domeny z From", () => {
    expect(
      senderVerdict(
        {
          spf: null,
          dkim: { result: "pass", domain: "acme.com" },
          dmarc: null,
          server: "mx.acme.test",
          trusted: true,
        },
        "anna@acme.com",
      ).tone,
    ).toBe("success");

    expect(
      senderVerdict(
        {
          spf: { result: "pass", domain: "acme.com" },
          dkim: { result: "fail", domain: "other.test" },
          dmarc: null,
          server: "mx.acme.test",
          trusted: true,
        },
        "anna@acme.com",
      ).tone,
    ).toBe("success");
  });

  it("nie potwierdza, gdy pass dotyczy innej domeny niż From", () => {
    expect(
      senderVerdict(
        {
          spf: { result: "pass", domain: "mailer.vendor.test" },
          dkim: { result: "pass", domain: "mailer.vendor.test" },
          dmarc: null,
          server: "mx.acme.test",
          trusted: true,
        },
        "anna@acme.com",
      ),
    ).toEqual({
      tone: "neutral",
      title: "Brak danych o nadawcy",
      description: "Serwer Twojej poczty nie podał wyniku sprawdzenia.",
    });
  });

  it("nie potwierdza wyniku, którego nie podał serwer skrzynki", () => {
    const verdict = senderVerdict(
      {
        spf: null,
        dkim: null,
        dmarc: { result: "pass", domain: "bank.test" },
        server: "mx.google.com",
        trusted: false,
      },
      "kontakt@bank.test",
    );
    expect(verdict.tone).toBe("neutral");
    expect(verdict.title).toBe("Nie wiadomo, kto wysłał");
    expect(verdict.description).toContain("serwer mx.google.com");
  });

  it("uznaje domenę nadrzędną, ale nie obcą o podobnej nazwie", () => {
    const tone = (domain: string) =>
      senderVerdict(
        { spf: null, dkim: null, dmarc: { result: "pass", domain }, server: "mx.acme.test", trusted: true },
        "faktury@biuro.bank.test",
      ).tone;
    expect(tone("bank.test")).toBe("success");
    expect(tone("ank.test")).toBe("neutral");
    expect(tone("evil.test")).toBe("neutral");
  });

  it("ostrzega, gdy DMARC ma wynik fail albo wszystkie sprawdzenia nie przeszły", () => {
    const warning = {
      tone: "warning",
      title: "Nadawca niepotwierdzony",
      description: "Ktoś mógł podszyć się pod nadawcę. Zachowaj ostrożność przy linkach i załącznikach.",
    };
    expect(
      senderVerdict(
        {
          spf: { result: "pass", domain: "evil.test" },
          dkim: null,
          dmarc: { result: "fail", domain: "acme.com" },
          server: "mx.acme.test",
          trusted: true,
        },
        "anna@acme.com",
      ),
    ).toEqual(warning);

    expect(
      senderVerdict(
        {
          spf: { result: "softfail", domain: "acme.com" },
          dkim: { result: "fail", domain: "acme.com" },
          dmarc: { result: "none", domain: null },
          server: "mx.acme.test",
          trusted: true,
        },
        "anna@acme.com",
      ),
    ).toEqual(warning);
  });

  it("zwraca brak danych dla null, none i błędów tymczasowych", () => {
    const unknown = {
      tone: "neutral",
      title: "Brak danych o nadawcy",
      description: "Serwer Twojej poczty nie podał wyniku sprawdzenia.",
    };
    expect(senderVerdict(null, "anna@acme.com")).toEqual(unknown);
    expect(
      senderVerdict(
        {
          spf: { result: "temperror", domain: "acme.com" },
          dkim: { result: "none", domain: null },
          dmarc: null,
          server: null,
          trusted: false,
        },
        "anna@acme.com",
      ),
    ).toEqual(unknown);
  });
});

describe("pomocniki szczegółów wiadomości", () => {
  it("formatuje wynik pojedynczego sprawdzenia", () => {
    expect(formatAuthenticationCheck(null)).toBe("brak");
    expect(formatAuthenticationCheck({ result: "pass", domain: "acme.com" })).toBe("pass (acme.com)");
    expect(formatAuthenticationCheck({ result: "none", domain: null })).toBe("none");
  });

  it("dekoduje źródło jako UTF-8 z zamianą błędnych bajtów i przycina do 500 KB", () => {
    const invalid = new Uint8Array([0x61, 0xff, 0x62]).buffer;
    expect(decodeSourcePreview(invalid)).toEqual({ text: "a\ufffdb", truncated: false });

    const oversized = new Uint8Array(SOURCE_PREVIEW_MAX_BYTES + 10).fill(0x41).buffer;
    const preview = decodeSourcePreview(oversized);
    expect(preview.truncated).toBe(true);
    expect(preview.text).toHaveLength(SOURCE_PREVIEW_MAX_BYTES);
  });

  it("tworzy bezpieczną nazwę pliku .eml z tematu", () => {
    expect(emlFileName('Faktura: 12/2026 * "Bilans"?', 7)).toBe("Faktura 12 2026 Bilans.eml");
    expect(emlFileName("   ///   ", 42)).toBe("wiadomość-42.eml");
    expect(emlFileName(null, 5)).toBe("wiadomość-5.eml");
  });
});
