import type { Message } from "@aven/contracts";
import { describe, expect, it } from "vitest";
import { draftToSend, emptyDraft, forwardDraft, messagePage, replyDraft, splitLinks } from "../src/display/index.js";

const jan = { email: "jan@acme.test" };
const message: Message = {
  uid: 7,
  subject: "Umowa",
  from: { name: "Anna Nowak", address: "anna@acme.test" },
  to: [
    { name: "Jan", address: "Jan@acme.test" },
    { name: null, address: "marek@nowak.test" },
  ],
  cc: [{ name: null, address: "biuro@nowak.test" }],
  replyTo: [],
  date: "2026-12-20T10:00:00.000Z",
  preview: "",
  seen: true,
  flagged: false,
  answered: false,
  hasAttachments: false,
  size: 1024,
  messageId: "<b@acme.test>",
  inReplyTo: "<a@acme.test>",
  references: ["<a@acme.test>"],
  html: null,
  text: "Termin 14 dni",
  attachments: [],
};

describe("szkic odpowiedzi", () => {
  it("odpowiada nadawcy albo adresowi zwrotnemu i trzyma wątek", () => {
    const draft = replyDraft(message, jan, false);
    expect(draft).toMatchObject({
      to: "anna@acme.test",
      cc: "",
      subject: "Re: Umowa",
      inReplyTo: "<b@acme.test>",
      references: ["<a@acme.test>", "<b@acme.test>"],
    });
    expect(draft.text).toContain("> Termin 14 dni");
    const replyTo = [{ name: null, address: "umowy@acme.test" }];
    expect(replyDraft({ ...message, replyTo }, jan, false).to).toBe("umowy@acme.test");
  });

  it("odpowiedź wszystkim pomija własną skrzynkę, także zapisaną inną wielkością liter", () => {
    expect(replyDraft(message, jan, true).cc).toBe("marek@nowak.test, biuro@nowak.test");
  });

  it("przekazanie dalej zaczyna nowy wątek bez odbiorców", () => {
    const draft = forwardDraft(message);
    expect(draft).toMatchObject({ to: "", cc: "", subject: "Fwd: Umowa" });
    expect(draft.inReplyTo).toBeUndefined();
  });

  it("nie wysyła bez odbiorcy ani z błędnym adresem", () => {
    expect(draftToSend(emptyDraft)).toEqual({ problem: "Podaj co najmniej jednego odbiorcę" });
    expect(draftToSend({ ...emptyDraft, to: "anna@acme.test", cc: "marek" })).toEqual({
      problem: "Niepoprawny adres: marek",
    });
    expect(draftToSend({ ...emptyDraft, to: "Anna <anna@acme.test>", subject: "Plan", text: "Cześć" })).toMatchObject({
      input: { to: [{ name: "Anna", address: "anna@acme.test" }], cc: [], subject: "Plan", text: "Cześć" },
    });
  });
});

describe("treść wiadomości", () => {
  it("znajduje adresy stron bez znaków kończących zdanie", () => {
    expect(splitLinks("Zobacz https://acme.test/plan(1), a potem (http://nowak.test).")).toEqual([
      { text: "Zobacz " },
      { text: "https://acme.test/plan(1)", href: "https://acme.test/plan(1)" },
      { text: ", a potem (" },
      { text: "http://nowak.test", href: "http://nowak.test" },
      { text: ")." },
    ]);
    expect(splitLinks("javascript:alert(1)")).toEqual([{ text: "javascript:alert(1)" }]);
  });

  it("strona blokuje skrypty, a obrazy z internetu wpuszcza dopiero po zgodzie", () => {
    const hidden = messagePage("<p>x</p>", { remoteImages: false, target: "phone" });
    expect(hidden).toContain("default-src 'none'; img-src data:;");
    expect(hidden).toContain('name="viewport"');
    expect(messagePage("<p>x</p>", { remoteImages: true, target: "frame" })).toContain("img-src data: https: http:;");
  });
});
