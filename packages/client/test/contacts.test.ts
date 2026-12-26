import type { Contact } from "@aven/contracts";
import { describe, expect, it } from "vitest";
import {
  applyContactToText,
  chipAddresses,
  foldText,
  hasOpenQuote,
  joinAddressField,
  matchContacts,
  parseAddressTokens,
  splitAddressInput,
} from "../src/display/index.js";

const contacts: Contact[] = [
  { name: "Ewa Księgowa", address: "ewa@biuro.test" },
  { name: "Łukasz Zieliński", address: "l.zielinski@firma.test" },
  { name: "Nowak, Anna", address: "anna@acme.test" },
  { name: null, address: "zamowienia@dostawca.test" },
  { name: "Jan Kowalski", address: "jan@example.test" },
  { name: "Piotr Biuro", address: "piotr@klient.test" },
  { name: "Marta Druga", address: "marta@biuro.test" },
];

describe("matchContacts", () => {
  it("normalizuje polskie znaki łącznie z ł", () => {
    expect(foldText("Łukasz Żółć")).toBe("lukasz zolc");
    expect(matchContacts(contacts, "lukasz")).toEqual([
      { name: "Łukasz Zieliński", address: "l.zielinski@firma.test" },
    ]);
    expect(matchContacts(contacts, "ksieg")).toEqual([{ name: "Ewa Księgowa", address: "ewa@biuro.test" }]);
  });

  it("dopasowuje początek słowa, adresu albo domeny, bez środka wyrazu", () => {
    expect(matchContacts(contacts, "biur").map((c) => c.address)).toEqual([
      "ewa@biuro.test",
      "piotr@klient.test",
      "marta@biuro.test",
    ]);
    expect(matchContacts(contacts, "zamow")).toEqual([{ name: null, address: "zamowienia@dostawca.test" }]);
    expect(matchContacts(contacts, "dostawca")).toEqual([{ name: null, address: "zamowienia@dostawca.test" }]);
    expect(matchContacts(contacts, "owal")).toEqual([]);
  });

  it("pomija wykluczone adresy, zachowuje kolejność, limit i zwraca pusto dla pustego pytania", () => {
    expect(matchContacts(contacts, "   ")).toEqual([]);
    expect(matchContacts(contacts, "a", ["ANNA@ACME.TEST"])).toEqual([]);
    expect(matchContacts(contacts, "biur", ["EWA@biuro.test"], 1)).toEqual([
      { name: "Piotr Biuro", address: "piotr@klient.test" },
    ]);
  });
});

describe("pomocniki pola adresowego", () => {
  it("dzieli tekst na gotowe adresy i wpisywany koniec z obsługą cudzysłowów", () => {
    expect(hasOpenQuote('"Nowak, Anna')).toBe(true);
    expect(hasOpenQuote('"Nowak, Anna" <anna@acme.test>')).toBe(false);

    expect(splitAddressInput('"Nowak, Anna" <anna@acme.test>, marek@nowak.test; ew')).toEqual({
      finished: [
        { kind: "valid", address: { name: "Nowak, Anna", address: "anna@acme.test" } },
        { kind: "valid", address: { name: null, address: "marek@nowak.test" } },
      ],
      typing: "ew",
    });

    expect(splitAddressInput('"Nowak, An')).toEqual({ finished: [], typing: '"Nowak, An' });
  });

  it("rozpoznaje błędne fragmenty, łączy pole z powrotem i wstawia kontakt z separatorem", () => {
    const chips = parseAddressTokens('"Nowak, Anna" <anna@acme.test>\nniepoprawny; ewa@biuro.test');
    expect(chips).toEqual([
      { kind: "valid", address: { name: "Nowak, Anna", address: "anna@acme.test" } },
      { kind: "invalid", raw: "niepoprawny" },
      { kind: "valid", address: { name: null, address: "ewa@biuro.test" } },
    ]);
    expect(chipAddresses(chips)).toEqual(["anna@acme.test", "ewa@biuro.test"]);
    expect(joinAddressField(chips, "jan")).toBe('"Nowak, Anna" <anna@acme.test>, niepoprawny, ewa@biuro.test, jan');
    expect(applyContactToText("anna@acme.test, ew", { name: "Ewa Księgowa", address: "ewa@biuro.test" })).toBe(
      "anna@acme.test, Ewa Księgowa <ewa@biuro.test>, ",
    );
    expect(applyContactToText("ew", { name: "Nowak, Anna", address: "anna@acme.test" })).toBe(
      '"Nowak, Anna" <anna@acme.test>, ',
    );
  });
});
