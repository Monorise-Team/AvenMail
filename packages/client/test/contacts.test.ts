import type { Contact } from "@aven/contracts";
import { describe, expect, it } from "vitest";
import {
  addressEntry,
  addressSuggestions,
  addressText,
  chipLabel,
  defaultSuggestion,
  editAddress,
  finishAddress,
  foldText,
  isAddressList,
  matchContacts,
  pickContact,
  removeAddress,
  typeAddress,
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

const chip = (name: string | null, address: string) => ({ kind: "valid", address: { name, address } });

describe("pole adresowe", () => {
  it("dzieli wpisywany tekst na adresy, a przecinek w cudzysłowie zostawia w nazwie", () => {
    let entry = typeAddress(addressEntry(""), '"Nowak, An');
    expect(entry).toEqual({ chips: [], typing: '"Nowak, An' });
    entry = typeAddress(entry, '"Nowak, Anna" <anna@acme.test>, marek@nowak.test; ew');
    expect(entry).toEqual({
      chips: [chip("Nowak, Anna", "anna@acme.test"), chip(null, "marek@nowak.test")],
      typing: "ew",
    });
    expect(addressText(entry)).toBe('"Nowak, Anna" <anna@acme.test>, marek@nowak.test, ew');
  });

  it("rozdziela wklejoną listę, oznacza błędny adres i pomija powtórzony", () => {
    const list = "Ewa <ewa@biuro.test>\r\nniepoprawny\nEWA@biuro.test\njan@example.test";
    expect(isAddressList(list)).toBe(true);
    expect(isAddressList("jan@example.test\n")).toBe(false);
    const entry = finishAddress(addressEntry("Ewa <ewa@biuro.test>"), list);
    expect(entry.chips).toEqual([
      chip("Ewa", "ewa@biuro.test"),
      { kind: "invalid", raw: "niepoprawny" },
      chip(null, "jan@example.test"),
    ]);
    const editing = editAddress({ ...entry, typing: "marek@nowak.test" }, 1);
    expect(editing.typing).toBe("niepoprawny");
    expect(editing.chips.map(chipLabel)).toEqual(["Ewa", "jan@example.test", "marek@nowak.test"]);
    expect(addressText(removeAddress(editing, 0))).toBe("jan@example.test, marek@nowak.test, niepoprawny");
  });

  it("podpowiada osoby spoza pola, a wpisanego w całości adresu nie zamienia na podobny", () => {
    const entry = typeAddress(addressEntry("ewa@biuro.test"), "biur");
    const suggestions = addressSuggestions(entry, contacts);
    expect(suggestions.map((contact) => contact.address)).toEqual(["piotr@klient.test", "marta@biuro.test"]);
    expect(defaultSuggestion(entry, suggestions)).toBe(0);
    expect(addressText(pickContact(entry, suggestions[0]!))).toBe("ewa@biuro.test, Piotr Biuro <piotr@klient.test>");

    const similar: Contact[] = [{ name: "Jan", address: "jan@acme.com" }];
    expect(defaultSuggestion({ chips: [], typing: "jan@acme.co" }, similar)).toBe(-1);
    expect(defaultSuggestion({ chips: [], typing: "JAN@acme.com" }, similar)).toBe(0);
  });
});
