import type { Contact } from "@aven/contracts";
import { describe, expect, it } from "vitest";
import {
  draftToSave,
  draftToSend,
  emptyDraft,
  fieldHtml,
  fieldToken,
  fillDraft,
  fillHtml,
  fillText,
  findField,
  forwardDraft,
  insertTemplate,
  messageHtml,
  missingFields,
  ownFields,
  recipientName,
  replyDraft,
  SIGNATURE_FIELDS,
  signatureProblem,
} from "../src/display/index.js";

const jan = {
  employee: { id: "e1", firstName: "Jan", lastName: "Kowalski", fullName: "Jan Kowalski", jobTitle: null },
  organization: { id: "o1", name: 'Acme & Syn "Kraków"' },
};
const greeting = `<p>Dzień dobry, ${fieldHtml("recipient")}</p><p>${fieldHtml("sender")}, ${fieldHtml("company")}</p>`;

describe("pola szablonów", () => {
  it("wypełnia moje dane od razu, a nieznane pola zostawia", () => {
    const filled = fillHtml(greeting + `<p>${fieldHtml("position")}</p>`, ownFields(jan));
    expect(filled).toBe(
      `<p>Dzień dobry, ${fieldHtml("recipient")}</p><p>Jan Kowalski, Acme &amp; Syn &quot;Kraków&quot;</p>` +
        `<p>${fieldHtml("position")}</p>`,
    );
    expect(missingFields({ text: "", html: filled })).toEqual(["recipient", "position"]);
    expect(fillText(`${fieldToken("company")}, ${fieldToken("position")}`, ownFields(jan))).toBe(
      'Acme & Syn "Kraków", [moje stanowisko]',
    );
  });

  it("wartość jest zwykłym tekstem, także ze znakami, które coś znaczą w HTML i w zamianie tekstu", () => {
    const name = "<img src=x onerror=alert(1)> $& $1";
    expect(fillHtml(fieldHtml("recipient"), { recipient: name })).toBe("&lt;img src=x onerror=alert(1)&gt; $&amp; $1");
    expect(fillText(fieldToken("recipient"), { recipient: name })).toBe(name);
  });

  it("nieznane pole z nowszej wersji AvenMail zostaje samym tekstem", () => {
    expect(fillHtml('<span data-field="phone">[telefon]</span>', {})).toBe("[telefon]");
  });

  it("odbiorcę zna z pola „Do” albo z podpowiedzi, a przy kilku osobach nie zgaduje", () => {
    const contacts: Contact[] = [
      { name: "Ewa Zielińska", address: "ewa@acme.test" },
      { name: "biuro@bilans.test", address: "biuro@bilans.test" },
    ];
    expect(recipientName('"Nowak, Anna" <anna@acme.test>', contacts)).toBe("Nowak, Anna");
    expect(recipientName("Ewa@acme.test", contacts)).toBe("Ewa Zielińska");
    expect(recipientName("biuro@bilans.test", contacts)).toBeNull();
    expect(recipientName("marek@nowak.test", contacts)).toBeNull();
    expect(recipientName("Anna <anna@acme.test>, Ewa <ewa@acme.test>", contacts)).toBeNull();
    expect(recipientName("Anna <anna@acme.test>, ew", contacts)).toBeNull();
    expect(recipientName("")).toBeNull();
  });

  it("podpis nie ma pola z odbiorcą, a z pustym polem się nie zapisze", () => {
    expect(SIGNATURE_FIELDS).toEqual(["sender", "position", "company"]);
    expect(signatureProblem(`<p>Jan Kowalski</p><p>${fieldHtml("position")}</p>`)).toBe(
      "Uzupełnij przed zapisaniem: moje stanowisko",
    );
    expect(signatureProblem("<p>Jan Kowalski</p>")).toBeNull();
  });
});

describe("puste pola w pisanej wiadomości", () => {
  const original = {
    from: { name: "Anna Nowak", address: "anna@acme.test" },
    to: [],
    cc: [],
    date: "2026-12-27T10:00:00.000Z",
    subject: "Szablon",
    text: `Wklejam szablon: ${fieldToken("recipient")}`,
    replyTo: [],
    references: [],
    messageId: null,
    attachments: [],
  } as unknown as Parameters<typeof replyDraft>[0];
  const account = { email: "jan@acme.test", signature: null };

  it("zatrzymują wysłanie, ale nie zapis wersji roboczej", () => {
    const draft = { ...emptyDraft, to: "anna@acme.test", html: messageHtml(greeting, null) };
    expect(draftToSend(fillDraft(draft, ownFields(jan)))).toEqual({
      problem: "Uzupełnij przed wysłaniem: imię i nazwisko odbiorcy",
      missing: ["recipient"],
    });
    expect(draftToSave(draft)).toMatchObject({ input: { text: expect.stringContaining(fieldToken("recipient")) } });

    const ready = draftToSend(fillDraft(draft, { ...ownFields(jan), recipient: "Anna Nowak" }));
    expect(ready).toMatchObject({ input: { text: expect.stringMatching(/^Dzień dobry, Anna Nowak\n/) } });
    expect(JSON.stringify(ready)).not.toContain("data-field");
  });

  it("zapisane pole wraca z wersji roboczej także jako zwykły tekst", () => {
    const draft = { ...emptyDraft, to: "anna@acme.test", text: `Dzień dobry, ${fieldToken("recipient")}` };
    expect(missingFields(draft)).toEqual(["recipient"]);
    expect(fillDraft(draft, { recipient: "Anna Nowak" }).text).toBe("Dzień dobry, Anna Nowak");
  });

  it("wiadomość z formatowaniem ma wypełniony też zwykły tekst, który pokazuje telefon", () => {
    const draft = { text: `Dzień dobry, ${fieldToken("recipient")}`, html: messageHtml(fieldHtml("recipient"), null) };
    const filled = fillDraft(draft, { recipient: "Anna Nowak" });
    expect(filled.text).toBe("Dzień dobry, Anna Nowak");
    expect(filled.html).not.toContain("data-field");
  });

  it("pierwsze puste pole wskazuje w tym, co napisała osoba, a nie w cytacie", () => {
    const reply = replyDraft(original, account, false);
    expect(findField(reply.text, ["recipient"])).toBeNull();
    const text = `Cześć\n${fieldToken("company")} i ${fieldToken("recipient")}${reply.text}`;
    const range = findField(text, ["recipient", "company"])!;
    expect(text.slice(range.start, range.end)).toBe(fieldToken("company"));
    const known = findField(text, ["recipient"])!;
    expect(text.slice(known.start, known.end)).toBe(fieldToken("recipient"));
  });

  it("cytat i przekazywana wiadomość to cudze słowa, więc nic się w nich nie zmienia", () => {
    const values = { recipient: "Anna Nowak" };
    const reply = replyDraft(original, account, false);
    const forward = forwardDraft(original, "INBOX", account);
    const quoted = { text: "", html: messageHtml("<p>Zobacz niżej</p>", `<p>${fieldHtml("recipient")}</p>`) };
    for (const draft of [reply, forward, quoted]) {
      expect(missingFields(draft)).toEqual([]);
      expect(fillDraft(draft, values)).toEqual(draft);
    }
    const answered = { ...reply, text: `Dzień dobry, ${fieldToken("recipient")}${reply.text}` };
    expect(missingFields(answered)).toEqual(["recipient"]);
    expect(fillDraft(answered, values).text).toBe(`Dzień dobry, Anna Nowak${reply.text}`);
  });
});

describe("wstawianie szablonu do zwykłego tekstu", () => {
  const insert = (text: string, start: number, end = start) => {
    const inserted = insertTemplate(text, { start, end }, "Szablon\nPozdrawiam");
    expect(inserted.text.slice(0, inserted.cursor).endsWith("Szablon\nPozdrawiam")).toBe(true);
    return inserted.text;
  };

  it("staje nad podpisem i cytatem, a pusta wiadomość jest samym szablonem", () => {
    expect(insert("", 0)).toBe("Szablon\nPozdrawiam");
    expect(insert("\n\nJan Kowalski", 0)).toBe("Szablon\nPozdrawiam\n\nJan Kowalski");
    expect(insert("Jan Kowalski", 0)).toBe("Szablon\nPozdrawiam\n\nJan Kowalski");
  });

  it("w środku tekstu dostaje własne wiersze i zastępuje zaznaczenie", () => {
    expect(insert("Cześć\nDo jutra", 5)).toBe("Cześć\nSzablon\nPozdrawiam\n\nDo jutra");
    expect(insert("Cześć\n\nJan", 5)).toBe("Cześć\nSzablon\nPozdrawiam\n\nJan");
    expect(insert("Cześć TU\n\nJan", 6, 8)).toBe("Cześć \nSzablon\nPozdrawiam\n\nJan");
  });
});
