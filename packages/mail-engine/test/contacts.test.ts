import { describe, expect, it } from "vitest";
import { rankContacts, type ContactObservation } from "../src/contacts.js";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 26, 12, 0, 0);

const obs = (
  address: string,
  name: string | null,
  direction: "sent" | "received",
  daysAgo: number,
): ContactObservation => ({
  address,
  name,
  direction,
  date: NOW - daysAgo * DAY,
});

describe("rankContacts", () => {
  it("stawia odbiorców wysłanych wiadomości wyżej niż nadawców tylko z Odebranych", () => {
    const ranked = rankContacts(
      [
        ...Array.from({ length: 10 }, () => obs("czesty@klient.test", "Częsty Nadawca", "received", 0)),
        obs("ewa@biuro.test", "Ewa Księgowa", "sent", 120),
      ],
      { now: NOW },
    );
    expect(ranked).toEqual([
      { name: "Ewa Księgowa", address: "ewa@biuro.test" },
      { name: "Częsty Nadawca", address: "czesty@klient.test" },
    ]);
  });

  it("w obrębie grupy szereguje wyżej kontakty częstsze i świeższe", () => {
    const ranked = rankContacts(
      [
        obs("stary@acme.test", "Stary", "sent", 180),
        obs("swiezy@acme.test", "Świeży", "sent", 1),
        obs("czesty@acme.test", "Częsty", "sent", 2),
        obs("czesty@acme.test", "Częsty", "sent", 3),
        obs("czesty@acme.test", "Częsty", "sent", 4),
      ],
      { now: NOW },
    );
    expect(ranked.map((item) => item.address)).toEqual(["czesty@acme.test", "swiezy@acme.test", "stary@acme.test"]);
  });

  it("pomija własny adres skrzynki i niepoprawne adresy", () => {
    const ranked = rankContacts(
      [
        obs("JAN@ACME.TEST", "Jan Kowalski", "sent", 0),
        obs("jan@acme.test", "Jan", "received", 1),
        obs("nie-adres", "Błędny", "sent", 0),
        obs("zly@bez-kropki", "Błędny", "received", 0),
        obs("anna@acme.test", "Anna Nowak", "sent", 1),
      ],
      { ownAddress: "jan@acme.test", now: NOW },
    );
    expect(ranked).toEqual([{ name: "Anna Nowak", address: "anna@acme.test" }]);
  });

  it("pomija nadawców automatycznych tylko wtedy, gdy pojawiają się wyłącznie w Odebranych", () => {
    const ranked = rankContacts(
      [
        obs("no-reply@serwis.test", "Serwis", "received", 0),
        obs("noreply@bank.test", "Bank", "received", 0),
        obs("do-not-reply@sklep.test", "Sklep", "received", 0),
        obs("donotreply@app.test", "App", "received", 0),
        obs("mailer-daemon@poczta.test", "Daemon", "received", 0),
        obs("postmaster@poczta.test", "Postmaster", "received", 0),
        obs("bounce-123@newsletter.test", "Newsletter", "received", 0),
        obs("bounces+abc@list.test", "Lista", "received", 0),
        obs("noreply@partner.test", "Partner", "sent", 5),
        obs("piotr@klient.test", "Piotr", "received", 2),
      ],
      { now: NOW },
    );
    expect(ranked).toEqual([
      { name: "Partner", address: "noreply@partner.test" },
      { name: "Piotr", address: "piotr@klient.test" },
    ]);
  });

  it("scala po małych literach, wybiera najnowszą niepustą nazwę różną od adresu i respektuje limit", () => {
    const ranked = rankContacts(
      [
        obs("ewa@biuro.test", "Ewa Stara", "received", 10),
        obs("Ewa@Biuro.test", "Ewa Księgowa", "sent", 5),
        obs("EWA@biuro.test", "ewa@biuro.test", "sent", 2),
        obs("ewa@biuro.test", "   ", "sent", 1),
        obs("anna@acme.test", "Anna", "sent", 3),
        obs("marek@acme.test", "Marek", "sent", 4),
      ],
      { now: NOW, limit: 2 },
    );
    expect(ranked).toEqual([
      { name: "Ewa Księgowa", address: "ewa@biuro.test" },
      { name: "Anna", address: "anna@acme.test" },
    ]);
  });
});
