import { describe, expect, it } from "vitest";
import { parseAuthenticationResults } from "../src/index.js";

describe("parseAuthenticationResults", () => {
  it("parsuje nagłówek w stylu Gmail z zawijaniem wierszy", () => {
    const headers = [
      "Received: by mx.acme.test; Fri, 26 Dec 2026 10:00:00 +0100",
      "Authentication-Results: mx.google.com;",
      "       dkim=pass header.i=@bank.test header.s=sel1 header.b=AbCd;",
      "       spf=pass (google.com: domain of bounce@bank.test designates 1.2.3.4 as permitted sender) smtp.mailfrom=bounce@bank.test;",
      "       dmarc=pass (p=REJECT sp=REJECT dis=NONE) header.from=bank.test",
      "",
      "Treść wiadomości",
    ].join("\r\n");

    expect(parseAuthenticationResults(headers, "bank.test")).toEqual({
      spf: { result: "pass", domain: "bank.test" },
      dkim: { result: "pass", domain: "bank.test" },
      dmarc: { result: "pass", domain: "bank.test" },
      server: "mx.google.com",
    });
  });

  it("parsuje nagłówek w stylu Microsoft bez nazwy serwera na początku", () => {
    const headers = [
      "Authentication-Results: spf=pass (sender IP is 1.2.3.4) smtp.mailfrom=acme.com;",
      " dkim=fail (body hash did not verify) header.d=vendor.test;",
      " dmarc=fail action=oreject header.from=acme.com;",
    ].join("\r\n");

    expect(parseAuthenticationResults(headers, "acme.com")).toEqual({
      spf: { result: "pass", domain: "acme.com" },
      dkim: { result: "fail", domain: "vendor.test" },
      dmarc: { result: "fail", domain: "acme.com" },
      server: null,
    });
  });

  it("ignoruje komentarze w nawiasach, także zagnieżdżone i ze średnikami", () => {
    const headers = [
      "Authentication-Results: mx.acme.test (checked; (nested) comment);",
      " dkim=pass (2048-bit key; unprotected) header.d=bank.test.;",
      ' spf=softfail (note; (inner)) smtp.mailfrom="noreply@bank.test";',
      " dmarc=temperror (dns; timeout) header.from=<bank.test>",
    ].join("\r\n");

    expect(parseAuthenticationResults(headers, "bank.test")).toEqual({
      spf: { result: "softfail", domain: "bank.test" },
      dkim: { result: "pass", domain: "bank.test" },
      dmarc: { result: "temperror", domain: "bank.test" },
      server: "mx.acme.test",
    });
  });

  it("przy wielu wynikach DKIM wybiera pass dla domeny From, potem dowolny pass, potem pierwszy", () => {
    const withFromPass = [
      "Authentication-Results: mx.acme.test;",
      " dkim=fail header.d=other.test;",
      " dkim=pass header.d=mailer.vendor.test;",
      " dkim=pass header.d=bank.test",
    ].join("\r\n");
    expect(parseAuthenticationResults(withFromPass, "bank.test")?.dkim).toEqual({
      result: "pass",
      domain: "bank.test",
    });

    const withOtherPass = [
      "Authentication-Results: mx.acme.test;",
      " dkim=fail header.d=bank.test;",
      " dkim=pass header.d=mailer.vendor.test",
    ].join("\r\n");
    expect(parseAuthenticationResults(withOtherPass, "bank.test")?.dkim).toEqual({
      result: "pass",
      domain: "mailer.vendor.test",
    });

    const withoutPass = [
      "Authentication-Results: mx.acme.test;",
      " dkim=fail header.d=first.test;",
      " dkim=temperror header.d=bank.test",
    ].join("\r\n");
    expect(parseAuthenticationResults(withoutPass, "bank.test")?.dkim).toEqual({
      result: "fail",
      domain: "first.test",
    });
  });

  it("ufa tylko najwyższemu nagłówkowi i ignoruje drugi sfałszowany", () => {
    const headers = [
      "Authentication-Results: mx.acme.test; spf=fail smtp.mailfrom=evil.test; dmarc=fail header.from=bank.test",
      "Authentication-Results: fake.bank.test; spf=pass smtp.mailfrom=bank.test; dkim=pass header.d=bank.test; dmarc=pass header.from=bank.test",
    ].join("\r\n");

    expect(parseAuthenticationResults(headers, "bank.test")).toEqual({
      spf: { result: "fail", domain: "evil.test" },
      dkim: null,
      dmarc: { result: "fail", domain: "bank.test" },
      server: "mx.acme.test",
    });
  });

  it("zwraca null, gdy brak nagłówka, oraz pomija nieznane wyniki", () => {
    expect(
      parseAuthenticationResults("From: anna@acme.test\r\nSubject: Hej\r\n\r\nAuthentication-Results: x; spf=pass"),
    ).toBeNull();
    expect(
      parseAuthenticationResults("Authentication-Results: mx.acme.test; spf=bestguesspass smtp.mailfrom=a.test"),
    ).toEqual({
      spf: null,
      dkim: null,
      dmarc: null,
      server: "mx.acme.test",
    });
  });
});
