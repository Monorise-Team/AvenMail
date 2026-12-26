import { describe, expect, it } from "vitest";
import { canonicalLinkUrl } from "../src/display/link-address.js";
import {
  checkLink,
  checkLinks,
  describeSuspiciousLink,
  formatLinkWarnings,
  shortenMiddle,
  type LinkCandidate,
  type SuspiciousLink,
} from "../src/display/link-check.js";

describe("sprawdzanie podejrzanych linków", () => {
  const cases: { name: string; link: LinkCandidate; expected: SuspiciousLink | null }[] = [
    // other-address
    {
      name: "inna domena niż widoczny host z www",
      link: { text: "www.mbank.pl", href: "https://zla.test/logowanie" },
      expected: { text: "www.mbank.pl", host: "zla.test", reason: "other-address" },
    },
    {
      name: "inna domena niż pełny adres URL w tekście",
      link: { text: "https://mbank.pl/logowanie", href: "https://zla.test/" },
      expected: { text: "https://mbank.pl/logowanie", host: "zla.test", reason: "other-address" },
    },
    {
      name: "inna domena niż goła nazwa domeny z niewidocznymi znakami",
      link: { text: "\u200Bmbank\u00AD.pl\u202E", href: "https://zla.test/" },
      expected: { text: "mbank.pl", host: "zla.test", reason: "other-address" },
    },
    {
      name: "różne firmy pod com.pl",
      link: { text: "firma.com.pl", href: "https://zla.com.pl/" },
      expected: { text: "firma.com.pl", host: "zla.com.pl", reason: "other-address" },
    },
    {
      name: "różne firmy pod co.uk",
      link: { text: "bank.co.uk", href: "https://evil.co.uk/" },
      expected: { text: "bank.co.uk", host: "evil.co.uk", reason: "other-address" },
    },
    {
      name: "różne firmy pod domeną regionalną waw.pl",
      link: { text: "sklep.waw.pl", href: "https://oszust.waw.pl/" },
      expected: { text: "sklep.waw.pl", host: "oszust.waw.pl", reason: "other-address" },
    },
    {
      name: "widoczny adres ukryty w nieprzejrzystym tokenie śledzącym",
      link: { text: "www.acme.com", href: "https://click.mailer.test/o/eyJhbGciOiJIUzI1NiJ9" },
      expected: { text: "www.acme.com", host: "click.mailer.test", reason: "other-address" },
    },
    {
      name: "podszyta subdomena w parametrze śledzącym",
      link: { text: "www.mbank.pl", href: "https://zla.test/?url=https%3A%2F%2Fmbank.pl.zla.test%2F" },
      expected: { text: "www.mbank.pl", host: "zla.test", reason: "other-address" },
    },
    {
      name: "domena w ścieżce osadzonego obcego adresu w zapytaniu",
      link: { text: "www.mbank.pl", href: "https://zla.test/?url=https%3A%2F%2Fevil.test%2Fmbank.pl" },
      expected: { text: "www.mbank.pl", host: "zla.test", reason: "other-address" },
    },
    {
      name: "widoczny adres kontra publiczny IP w celu",
      link: { text: "www.mbank.pl", href: "https://203.0.113.5/" },
      expected: { text: "www.mbank.pl", host: "203.0.113.5", reason: "other-address" },
    },
    // misleading-name (najwyższy priorytet)
    {
      name: "nazwa użytkownika w adresie wygrywa z innym tekstem",
      link: { text: "www.mbank.pl", href: "https://mbank.pl@zla.test/" },
      expected: { text: "mbank.pl", host: "zla.test", reason: "misleading-name" },
    },
    {
      name: "nazwa użytkownika w adresie przy zwykłym tekście",
      link: { text: "Zaloguj się", href: "https://bank.pl:sekret@zla.test/" },
      expected: { text: "bank.pl", host: "zla.test", reason: "misleading-name" },
    },
    {
      name: "samo hasło po dwukropku nie trafia do opisu",
      link: { text: "Zaloguj się", href: "https://:tajne@zla.test/" },
      expected: { text: "", host: "zla.test", reason: "misleading-name" },
    },
    // lookalike
    {
      name: "punycode z samymi mylącymi literami cyrylicy (аррӏе.com)",
      link: { text: "Zaloguj się", href: "https://xn--80ak6aa92e.com/" },
      expected: { text: "аррӏе.com", host: "xn--80ak6aa92e.com", reason: "lookalike" },
    },
    {
      name: "surowa cyrylica (аррӏе.com) kodowana bez Node punycode",
      link: { text: "Zaloguj się", href: "https://аррӏе.com/" },
      expected: { text: "аррӏе.com", host: "xn--80ak6aa92e.com", reason: "lookalike" },
    },
    {
      name: "mieszanka łaciny i cyrylicy",
      link: { text: "Kliknij", href: "https://аpple.com/" },
      expected: { text: "аpple.com", host: "xn--pple-43d.com", reason: "lookalike" },
    },
    {
      name: "mieszanka łaciny i greki",
      link: { text: "Kliknij", href: "https://αpple.com/" },
      expected: { text: "αpple.com", host: "xn--pple-zld.com", reason: "lookalike" },
    },
    {
      name: "widoczny ten sam wyglądający podobnie adres nadal ostrzega o lookalike",
      link: { text: "аррӏе.com", href: "https://xn--80ak6aa92e.com/" },
      expected: { text: "аррӏе.com", host: "xn--80ak6aa92e.com", reason: "lookalike" },
    },
    {
      name: "inny adres ma wyższy priorytet niż lookalike",
      link: { text: "apple.com", href: "https://xn--80ak6aa92e.com/" },
      expected: { text: "apple.com", host: "xn--80ak6aa92e.com", reason: "other-address" },
    },
    // ip-address
    {
      name: "publiczny adres IPv4",
      link: { text: "Zaloguj się", href: "https://203.0.113.5/login" },
      expected: { text: "Zaloguj się", host: "203.0.113.5", reason: "ip-address" },
    },
    {
      name: "dziesiętny zapis publicznego IPv4",
      link: { text: "Zaloguj się", href: "http://3405803781/" },
      expected: { text: "Zaloguj się", host: "203.0.113.5", reason: "ip-address" },
    },
    {
      name: "szesnastkowy zapis publicznego IPv4",
      link: { text: "Zaloguj się", href: "http://0xcb007105/" },
      expected: { text: "Zaloguj się", host: "203.0.113.5", reason: "ip-address" },
    },
    {
      name: "publiczny adres IPv6",
      link: { text: "Zobacz", href: "https://[2001:db8::1]/oferta" },
      expected: { text: "Zobacz", host: "2001:db8::1", reason: "ip-address" },
    },
    // Przypadki, które muszą zostać cicho
    {
      name: "subdomena tej samej firmy",
      link: { text: "www.mbank.pl", href: "https://online.mbank.pl/logowanie" },
      expected: null,
    },
    {
      name: "ta sama domena pod com.pl z inną subdomeną",
      link: { text: "www.acme.com.pl", href: "https://sklep.acme.com.pl/" },
      expected: null,
    },
    {
      name: "nieznany sufiks drugiego poziomu nie daje fałszywego alarmu",
      link: { text: "www.acme.nieznany.tld", href: "https://sklep.acme.nieznany.tld/" },
      expected: null,
    },
    {
      name: "śledzenie kliknięć z zakodowanym adresem w zapytaniu",
      link: { text: "www.acme.com", href: "https://click.mailer.test/?url=https%3A%2F%2Fwww.acme.com%2Foferta" },
      expected: null,
    },
    {
      name: "śledzenie kliknięć z adresem w ścieżce",
      link: { text: "www.acme.com", href: "https://click.mailer.test/r/www.acme.com/abc" },
      expected: null,
    },
    {
      name: "śledzenie kliknięć z pełnym adresem zakodowanym w ścieżce",
      link: { text: "www.acme.com", href: "https://click.mailer.test/https%3A%2F%2Facme.com%2Foferta" },
      expected: null,
    },
    {
      name: "zwykłe słowa",
      link: { text: "Zaloguj się", href: "https://mailer.test/click/123" },
      expected: null,
    },
    {
      name: "zdanie zawierające adres",
      link: { text: "Przejdź do www.mbank.pl teraz", href: "https://zla.test/" },
      expected: null,
    },
    {
      name: "nazwa pliku PDF",
      link: { text: "faktura.pdf", href: "https://cdn.mailer.test/files/123" },
      expected: null,
    },
    {
      name: "inne popularne nazwy plików",
      link: { text: "raport.xlsx", href: "https://cdn.mailer.test/files/456" },
      expected: null,
    },
    {
      name: "nazwa pliku HTML",
      link: { text: "podglad.html", href: "https://cdn.mailer.test/view" },
      expected: null,
    },
    {
      name: "adres e-mail jako tekst",
      link: { text: "anna@acme.pl", href: "https://acme.test/kontakt" },
      expected: null,
    },
    {
      name: "numer wersji",
      link: { text: "1.2.3", href: "https://zla.test/" },
      expected: null,
    },
    {
      name: "ucięta domena z wielokropkiem, która pasuje do celu",
      link: { text: "www.acme.co…", href: "https://www.acme.com/oferta" },
      expected: null,
    },
    {
      name: "prywatny IP 10/8",
      link: { text: "Intranet", href: "http://10.0.0.5/panel" },
      expected: null,
    },
    {
      name: "prywatny IP 172.16/12",
      link: { text: "Jira", href: "http://172.16.4.2/" },
      expected: null,
    },
    {
      name: "prywatny IP 192.168/16",
      link: { text: "Router", href: "http://192.168.1.1/" },
      expected: null,
    },
    {
      name: "pętla zwrotna 127/8 (zapis szesnastkowy)",
      link: { text: "Lokalnie", href: "http://0x7f000001:3000/" },
      expected: null,
    },
    {
      name: "pętla zwrotna IPv6 ::1",
      link: { text: "Lokalnie", href: "http://[::1]:3000/" },
      expected: null,
    },
    {
      name: "prywatny IPv6 fc00::/7",
      link: { text: "Sieć firmy", href: "http://[fd12:3456:789a::1]/" },
      expected: null,
    },
    {
      name: "polska domena narodowa żółw.pl",
      link: { text: "Zobacz stronę", href: "https://żółw.pl/" },
      expected: null,
    },
    {
      name: "niemiecka domena narodowa müller.de",
      link: { text: "Zobacz stronę", href: "https://müller.de/" },
      expected: null,
    },
    {
      name: "domena w pełni cyrylicą z literami bez łacińskich odpowiedników",
      link: { text: "Strona", href: "https://привет.рф/" },
      expected: null,
    },
    {
      name: "domena w pełni grecka z literami bez łacińskich odpowiedników",
      link: { text: "Strona", href: "https://ελλάδα.gr/" },
      expected: null,
    },
    {
      name: "małpa w ścieżce lub zapytaniu nie jest nazwą użytkownika",
      link: { text: "Profil", href: "https://acme.test/@anna?email=anna@acme.test" },
      expected: null,
    },
    {
      name: "protokół mailto",
      link: { text: "www.mbank.pl", href: "mailto:anna@acme.test" },
      expected: null,
    },
    {
      name: "newsletter przez usługę wysyłki, która chowa adres w kodzie",
      link: { text: "www.acme.com", href: "https://acme.us1.list-manage.com/track/click?u=1a2b&id=3c4d" },
      expected: null,
    },
    {
      name: "strona miasta, której domena jest też końcówką",
      link: { text: "www.krakow.pl", href: "https://bip.krakow.pl/" },
      expected: null,
    },
    {
      name: "imię i nazwisko z kropką",
      link: { text: "jan.kowalski", href: "https://acme.test/osoby/7" },
      expected: null,
    },
    {
      name: "nazwa w sieci firmy",
      link: { text: "intranet.acme.pl", href: "http://intranet/" },
      expected: null,
    },
    {
      name: "widoczny ten sam publiczny adres IP",
      link: { text: "http://203.0.113.5/panel", href: "http://203.0.113.5/panel" },
      expected: null,
    },
    {
      name: "nazwa w całości cyrylicą razem z końcówką",
      link: { text: "Strona", href: "https://рос.рф/" },
      expected: null,
    },
    {
      name: "niepoprawny adres URL",
      link: { text: "www.mbank.pl", href: "https://999.999.999.999/" },
      expected: null,
    },
    {
      name: "niepoprawny port",
      link: { text: "www.mbank.pl", href: "https://zla.test:99999/" },
      expected: null,
    },
  ];

  it.each(cases)("$name", ({ link, expected }) => {
    expect(checkLink(link)).toEqual(expected);
  });

  it("sprowadza adres z wiadomości i adres oddany przez widok strony do jednej postaci", () => {
    for (const address of [
      "https://żółw.pl",
      "https://аррӏе.com/",
      "https://müller.de/a/../b c?q=zażółć#sekcja",
      "HTTP://ZLA.test:80/ścieżka",
      "http://0xcb007105/login",
      "https://mbank.pl@zla.test/",
    ]) {
      expect(canonicalLinkUrl(address)).toBe(canonicalLinkUrl(new URL(address).href));
    }
    expect(canonicalLinkUrl("https://zla.test/a")).not.toBe(canonicalLinkUrl("https://zla.test/b"));
    expect(canonicalLinkUrl("mailto:anna@acme.test")).toBeNull();
  });

  it("usuwa powtórzenia i ogranicza liczbę ostrzeżeń do 20", () => {
    const links: LinkCandidate[] = [
      { text: "www.mbank.pl", href: "https://zla.test/1" },
      { text: "www.mbank.pl", href: "https://zla.test/2" },
      ...Array.from({ length: 30 }, (_, index) => ({
        text: `www.bank${index}.pl`,
        href: `https://zla${index}.test/`,
      })),
    ];
    const results = checkLinks(links);
    expect(results).toHaveLength(20);
    expect(results[0]).toEqual({ text: "www.mbank.pl", host: "zla.test", reason: "other-address" });
  });

  it("pokazuje najważniejsze ostrzeżenia na początku", () => {
    const results = checkLinks([
      { text: "Panel", href: "https://203.0.113.5/" },
      { text: "www.mbank.pl", href: "https://zla.test/" },
      { text: "Zaloguj się", href: "https://mbank.pl@zla.test/" },
    ]);
    expect(results.map((link) => link.reason)).toEqual(["misleading-name", "other-address", "ip-address"]);
  });

  it("składa polskie komunikaty, pokazuje postać ASCII obok lookalike i skraca długie nazwy", () => {
    expect(describeSuspiciousLink({ text: "www.mbank.pl", host: "zla.test", reason: "other-address" })).toBe(
      "„www.mbank.pl” prowadzi do zla.test",
    );
    expect(describeSuspiciousLink({ text: "Zaloguj się", host: "203.0.113.5", reason: "ip-address" })).toBe(
      "Link „Zaloguj się” prowadzi do adresu 203.0.113.5 zamiast do nazwy strony",
    );
    expect(describeSuspiciousLink({ text: "mbank.pl", host: "zla.test", reason: "misleading-name" })).toBe(
      "Adres zla.test udaje inną stronę: „mbank.pl”",
    );
    expect(describeSuspiciousLink({ text: "аррӏе.com", host: "xn--80ak6aa92e.com", reason: "lookalike" })).toBe(
      "Nazwa аррӏе.com (xn--80ak6aa92e.com) używa liter podobnych do łacińskich",
    );

    const longHost = `${"a".repeat(40)}.example.test`;
    const shortened = shortenMiddle(longHost, 24);
    expect(shortened.length).toBe(24);
    expect(shortened).toContain("…");

    const five: SuspiciousLink[] = Array.from({ length: 5 }, (_, index) => ({
      text: `www.bank${index}.pl`,
      host: `zla${index}.test`,
      reason: "other-address",
    }));
    expect(formatLinkWarnings(five)).toEqual([
      "„www.bank0.pl” prowadzi do zla0.test",
      "„www.bank1.pl” prowadzi do zla1.test",
      "„www.bank2.pl” prowadzi do zla2.test",
      "i jeszcze 2",
    ]);
  });

  it("działa szybko dla 10 000 linków i tekstu o długości 100 000 znaków", () => {
    const longText = "a".repeat(100_000);
    const links: LinkCandidate[] = Array.from({ length: 10_000 }, (_, index) => ({
      text: `Oferta numer ${index}`,
      href: `https://news.acme.test/click/${index}?url=https%3A%2F%2Facme.test%2Fitem%2F${index}`,
    }));
    const start = performance.now();
    expect(checkLink({ text: longText, href: "https://acme.test/" })).toBeNull();
    expect(checkLinks(links)).toEqual([]);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
