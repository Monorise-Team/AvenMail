import { describe, expect, it } from "vitest";
import { ApiError } from "../src/index.js";
import { isUnsubscribeRefused, unsubscribeSteps } from "../src/display/index.js";

const mail = (url: string, canSend = true) => unsubscribeSteps({ unsubscribe: [{ type: "mail", url }] }, canSend);

describe("wypisanie z listy mailingowej", () => {
  it("nic nie proponuje dla zwykłej wiadomości", () => expect(unsubscribeSteps({}, true)).toEqual([]));

  it("mówi, dokąd trafi prośba, i zostawia następne sposoby", () => {
    const steps = unsubscribeSteps(
      {
        unsubscribe: [
          { type: "request", host: "news.sklep.test" },
          { type: "page", host: "sklep.test", url: "https://sklep.test/u?id=1" },
        ],
      },
      true,
    );
    expect(steps.map(({ type }) => type)).toEqual(["request", "page"]);
    expect(steps[0]!.question).toContain("news.sklep.test");
    expect(steps[1]!.question).toContain("sklep.test");
  });

  it("list trafia tylko na pierwszy adres, bez osób dopisanych w linku", () => {
    expect(
      mail("mailto:wypisz@sklep.test,szef@acme.test?cc=ewa@acme.test&subject=Koniec%20127&body=Prosz%C4%99"),
    ).toMatchObject([
      {
        type: "mail",
        input: { to: [{ name: null, address: "wypisz@sklep.test" }], subject: "Koniec 127", text: "Proszę" },
      },
    ]);
    expect(mail("mailto:wypisz@sklep.test")).toMatchObject([
      { input: { subject: "unsubscribe", text: "unsubscribe" } },
    ]);
    expect(mail("mailto:wypisz@sklep.test?cc=ewa@acme.test")[0]).not.toHaveProperty("input.cc");
  });

  it("pomija list, gdy osoba nie może wysyłać albo adres jest uszkodzony", () => {
    expect(mail("mailto:wypisz@sklep.test", false)).toEqual([]);
    expect(mail("mailto:wypisz@@")).toEqual([]);
  });

  it("odróżnia odmowę nadawcy od braku internetu", () => {
    const error = (status: number, code: "UNSUBSCRIBE_FAILED" | "INTERNAL_ERROR") =>
      new ApiError(status, { code, message: "", details: [] });
    expect(isUnsubscribeRefused(error(502, "UNSUBSCRIBE_FAILED"))).toBe(true);
    expect(isUnsubscribeRefused(error(0, "INTERNAL_ERROR"))).toBe(false);
  });
});
