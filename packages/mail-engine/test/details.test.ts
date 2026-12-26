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

    expect(parseAuthenticationResults(headers, { fromDomain: "bank.test", imapHost: "imap.acme.test" })).toEqual({
      spf: { result: "pass", domain: "bank.test" },
      dkim: { result: "pass", domain: "bank.test" },
      dmarc: { result: "pass", domain: "bank.test" },
      server: "mx.google.com",
      trusted: false,
    });
  });

  it("parsuje nagłówek w stylu Microsoft bez nazwy serwera na początku", () => {
    const headers = [
      "Authentication-Results: spf=pass (sender IP is 1.2.3.4) smtp.mailfrom=acme.com;",
      " dkim=fail (body hash did not verify) header.d=vendor.test;",
      " dmarc=fail action=oreject header.from=acme.com;",
    ].join("\r\n");

    expect(parseAuthenticationResults(headers, { fromDomain: "acme.com", imapHost: "imap.acme.test" })).toEqual({
      spf: { result: "pass", domain: "acme.com" },
      dkim: { result: "fail", domain: "vendor.test" },
      dmarc: { result: "fail", domain: "acme.com" },
      server: null,
      trusted: false,
    });
  });

  it("ignoruje komentarze w nawiasach, także zagnieżdżone i ze średnikami", () => {
    const headers = [
      "Authentication-Results: mx.acme.test (checked; (nested) comment);",
      " dkim=pass (2048-bit key; unprotected) header.d=bank.test.;",
      ' spf=softfail (note; (inner)) smtp.mailfrom="noreply@bank.test";',
      " dmarc=temperror (dns; timeout) header.from=<bank.test>",
    ].join("\r\n");

    expect(parseAuthenticationResults(headers, { fromDomain: "bank.test", imapHost: "imap.acme.test" })).toEqual({
      spf: { result: "softfail", domain: "bank.test" },
      dkim: { result: "pass", domain: "bank.test" },
      dmarc: { result: "temperror", domain: "bank.test" },
      server: "mx.acme.test",
      trusted: true,
    });
  });

  it("przy wielu wynikach DKIM wybiera pass dla domeny From, potem dowolny pass, potem pierwszy", () => {
    const withFromPass = [
      "Authentication-Results: mx.acme.test;",
      " dkim=fail header.d=other.test;",
      " dkim=pass header.d=mailer.vendor.test;",
      " dkim=pass header.d=bank.test",
    ].join("\r\n");
    expect(
      parseAuthenticationResults(withFromPass, { fromDomain: "bank.test", imapHost: "imap.acme.test" })?.dkim,
    ).toEqual({
      result: "pass",
      domain: "bank.test",
    });

    const withOtherPass = [
      "Authentication-Results: mx.acme.test;",
      " dkim=fail header.d=bank.test;",
      " dkim=pass header.d=mailer.vendor.test",
    ].join("\r\n");
    expect(
      parseAuthenticationResults(withOtherPass, { fromDomain: "bank.test", imapHost: "imap.acme.test" })?.dkim,
    ).toEqual({
      result: "pass",
      domain: "mailer.vendor.test",
    });

    const withoutPass = [
      "Authentication-Results: mx.acme.test;",
      " dkim=fail header.d=first.test;",
      " dkim=temperror header.d=bank.test",
    ].join("\r\n");
    expect(
      parseAuthenticationResults(withoutPass, { fromDomain: "bank.test", imapHost: "imap.acme.test" })?.dkim,
    ).toEqual({
      result: "fail",
      domain: "first.test",
    });
  });

  it("ufa tylko najwyższemu nagłówkowi i ignoruje drugi sfałszowany", () => {
    const headers = [
      "Authentication-Results: mx.acme.test; spf=fail smtp.mailfrom=evil.test; dmarc=fail header.from=bank.test",
      "Authentication-Results: fake.bank.test; spf=pass smtp.mailfrom=bank.test; dkim=pass header.d=bank.test; dmarc=pass header.from=bank.test",
    ].join("\r\n");

    expect(parseAuthenticationResults(headers, { fromDomain: "bank.test", imapHost: "imap.acme.test" })).toEqual({
      spf: { result: "fail", domain: "evil.test" },
      dkim: null,
      dmarc: { result: "fail", domain: "bank.test" },
      server: "mx.acme.test",
      trusted: true,
    });
  });

  it("zwraca null, gdy brak nagłówka, oraz pomija nieznane wyniki", () => {
    expect(
      parseAuthenticationResults("From: anna@acme.test\r\nSubject: Hej\r\n\r\nAuthentication-Results: x; spf=pass", {
        imapHost: "imap.acme.test",
      }),
    ).toBeNull();
    expect(
      parseAuthenticationResults("Authentication-Results: mx.acme.test; spf=bestguesspass smtp.mailfrom=a.test", {
        imapHost: "imap.acme.test",
      }),
    ).toEqual({
      spf: null,
      dkim: null,
      dmarc: null,
      server: "mx.acme.test",
      trusted: true,
    });
  });

  it("ufa wynikowi tylko od serwera tej skrzynki", () => {
    const trusted = (server: string, imapHost: string) =>
      parseAuthenticationResults(`Authentication-Results: ${server}dmarc=pass header.from=bank.test`, { imapHost })
        ?.trusted;

    expect(trusted("mx.google.com; ", "imap.gmail.com")).toBe(true);
    expect(trusted("", "outlook.office365.com")).toBe(true);
    expect(trusted("mail.acme.com.pl; ", "imap.acme.com.pl")).toBe(true);
    expect(trusted("mx.zohomail.eu; ", "imap.zoho.eu")).toBe(true);

    // Serwer bez sprawdzania nadawców zostawia nagłówek wpisany przez nadawcę
    expect(trusted("mx.google.com; ", "imap.acme.test")).toBe(false);
    expect(trusted("mx.evil.com.pl; ", "imap.acme.com.pl")).toBe(false);
    expect(trusted("acme.test.evil.test; ", "imap.acme.test")).toBe(false);
    expect(trusted("", "imap.acme.test")).toBe(false);
    expect(trusted("10.0.0.1; ", "10.0.0.1")).toBe(false);
  });

  it("łączy sąsiednie nagłówki tego samego serwera, a dalszych nie czyta", () => {
    const headers = [
      "Authentication-Results: bimi.icloud.com; bimi=none",
      "Authentication-Results: dmarc.icloud.com; dmarc=pass header.from=bank.test",
      "Authentication-Results: dkim-verifier.icloud.com; dkim=pass header.d=bank.test",
      "Received: from evil.test by mx.icloud.com",
      "Authentication-Results: spf.icloud.com; spf=pass smtp.mailfrom=bank.test",
    ].join("\r\n");
    expect(parseAuthenticationResults(headers, { fromDomain: "bank.test", imapHost: "imap.mail.me.com" })).toEqual({
      spf: null,
      dkim: { result: "pass", domain: "bank.test" },
      dmarc: { result: "pass", domain: "bank.test" },
      server: "bimi.icloud.com",
      trusted: true,
    });
  });
});
