import { MAX_HTML_LENGTH, type Message } from "@aven/contracts";
import { describe, expect, it } from "vitest";
import {
  afterSave,
  attachmentsProblem,
  draftFromMessage,
  draftToSave,
  draftToSend,
  emptyDraft,
  forwardDraft,
  isEmptyDraft,
  linkAddress,
  newDraft,
  replyDraft,
  sameDraft,
  splitLinks,
  swapSignatureText,
} from "../src/display/index.js";

const jan = { email: "jan@acme.test", signature: null };
const message: Message = {
  uid: 7,
  subject: "Umowa",
  from: { name: "Anna Nowak", address: "anna@acme.test" },
  to: [
    { name: "Jan", address: "Jan@acme.test" },
    { name: null, address: "marek@nowak.test" },
  ],
  cc: [{ name: null, address: "biuro@nowak.test" }],
  bcc: [],
  replyTo: [],
  date: "2026-12-20T10:00:00.000Z",
  preview: "",
  seen: true,
  flagged: false,
  answered: false,
  draft: false,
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

  it("odpowiedź na własną wysłaną wiadomość idzie do jej odbiorców", () => {
    const sent = { ...message, from: { name: "Jan", address: "jan@acme.test" }, to: [message.from!] };
    expect(replyDraft(sent, jan, false)).toMatchObject({ to: "anna@acme.test", cc: "" });
    expect(replyDraft(sent, jan, true)).toMatchObject({ to: "anna@acme.test", cc: "biuro@nowak.test" });
    // Notatka do siebie zostaje u siebie
    expect(replyDraft({ ...sent, to: [message.to[0]!], cc: [] }, jan, true)).toMatchObject({
      to: "jan@acme.test",
      cc: "",
    });
  });

  it("bardzo długa rozmowa zachowuje początek i ostatnie wiadomości", () => {
    const references = Array.from({ length: 150 }, (_, index) => `<${index}@acme.test>`);
    const kept = replyDraft({ ...message, references }, jan, false).references!;
    expect(kept).toHaveLength(100);
    expect([kept[0], kept[1], kept.at(-1)]).toEqual(["<0@acme.test>", "<52@acme.test>", "<b@acme.test>"]);
  });

  it("przekazanie dalej zaczyna nowy wątek bez odbiorców", () => {
    const draft = forwardDraft(message, "INBOX", jan);
    expect(draft).toMatchObject({ to: "", cc: "", subject: "Fwd: Umowa", attachments: [] });
    expect(draft.inReplyTo).toBeUndefined();
  });

  it("przekazuje pliki ze skrzynki, ale nie obrazy z treści, a odpowiedź ich nie bierze", () => {
    const file = { contentType: "application/pdf", size: 2048, inline: false };
    const attachments = [
      { ...file, id: "1.2", filename: "logo.png", contentType: "image/png", inline: true },
      { ...file, id: "2", filename: "umowa.pdf" },
      { ...file, id: "3", filename: null },
    ];
    const draft = forwardDraft({ ...message, attachments }, "INBOX/Umowy", jan);
    expect(draft.attachments.map(({ name }) => name)).toEqual(["umowa.pdf", "załącznik"]);
    expect(replyDraft({ ...message, attachments }, jan, true).attachments).toEqual([]);

    const added = new Blob(["nowy"]);
    const ready = draftToSend({
      ...draft,
      to: "anna@acme.test",
      attachments: [...draft.attachments, { name: "nowy.txt", size: 4, file: added }],
    });
    expect(ready).toMatchObject({
      input: {
        attachments: [
          { folder: "INBOX/Umowy", uid: 7, id: "2" },
          { folder: "INBOX/Umowy", uid: 7, id: "3" },
        ],
      },
      files: [added],
    });
  });

  it("podpis skrzynki stoi nad cytatem, a sam nie liczy się jako treść", () => {
    const signed = { ...jan, signature: '<p>Jan Kowalski</p><p><a href="https://acme.test">Acme</a></p>' };
    const signature = "\n\nJan Kowalski\nAcme (https://acme.test)";
    expect(newDraft(signed)).toEqual({ ...emptyDraft, text: signature });
    expect(newDraft(signed, { to: "anna@acme.test", text: "Dzień dobry" })).toMatchObject({
      to: "anna@acme.test",
      text: `Dzień dobry${signature}`,
    });
    expect(newDraft(jan)).toEqual(emptyDraft);
    expect(isEmptyDraft(newDraft(signed), newDraft(signed))).toBe(true);
    expect(replyDraft(message, signed, false).text).toMatch(/^\n\nJan Kowalski\n.*\n\n.*napisał\(a\):\n> Termin/);
    expect(forwardDraft(message, "INBOX", signed).text.startsWith(`${signature}\n\n`)).toBe(true);
  });

  it("zatrzymuje pliki większe razem niż 25 MB", () => {
    const half = { name: "film.mov", size: 13 * 1024 * 1024, file: new Blob() };
    expect(attachmentsProblem([half])).toBeNull();
    const problem = "Załączniki mają razem 26,0 MB, a mogą mieć najwyżej 25 MB.";
    expect(draftToSend({ ...emptyDraft, to: "anna@acme.test", attachments: [half, half] })).toEqual({ problem });
  });

  it("nie wysyła bez odbiorcy ani z błędnym adresem", () => {
    expect(draftToSend(emptyDraft)).toEqual({ problem: "Podaj co najmniej jednego odbiorcę" });
    expect(draftToSend({ ...emptyDraft, to: "anna@acme.test", cc: "marek" })).toEqual({
      problem: "Niepoprawny adres: marek",
    });
    expect(draftToSend({ ...emptyDraft, to: "Anna <anna@acme.test>", subject: "Plan", text: "Cześć" })).toMatchObject({
      input: { to: [{ name: "Anna", address: "anna@acme.test" }], cc: [], bcc: [], subject: "Plan", text: "Cześć" },
    });
    expect(draftToSend({ ...emptyDraft, to: "anna@acme.test", bcc: "ukryty" })).toEqual({
      problem: "Niepoprawny adres: ukryty",
    });
    expect(
      draftToSend({
        ...emptyDraft,
        to: "anna@acme.test",
        bcc: "Ewa <ewa@acme.test>",
        saved: { folder: "Drafts", uid: 9 },
      }),
    ).toMatchObject({
      input: { bcc: [{ name: "Ewa", address: "ewa@acme.test" }], draft: { folder: "Drafts", uid: 9 } },
    });
  });

  it("draftToSave pomija niedokończone adresy, ale pilnuje rozmiaru plików", () => {
    const file = new Blob(["abc"]);
    const ready = draftToSave({
      to: "anna@acme.test, niedokonczony",
      cc: "zle, marek@acme.test",
      bcc: "Ewa <ewa@acme.test>, ewa@",
      subject: "Oferta",
      text: "Treść",
      attachments: [{ name: "a.txt", size: 3, file }],
      saved: { folder: "Drafts", uid: 2 },
    });
    expect(ready).toEqual({
      input: {
        to: [{ name: null, address: "anna@acme.test" }],
        cc: [{ name: null, address: "marek@acme.test" }],
        bcc: [{ name: "Ewa", address: "ewa@acme.test" }],
        subject: "Oferta",
        text: "Treść",
        inReplyTo: undefined,
        references: undefined,
        attachments: [],
        replaces: { folder: "Drafts", uid: 2 },
      },
      files: [file],
    });

    const heavy = { name: "film.mov", size: 26 * 1024 * 1024, file: new Blob() };
    expect(draftToSave({ ...emptyDraft, attachments: [heavy] })).toEqual({
      problem: "Załączniki mają razem 26,0 MB, a mogą mieć najwyżej 25 MB.",
    });
  });

  it("draftFromMessage odtwarza pola, Bcc, załączniki i referencję zapisanej wersji", () => {
    const opened = draftFromMessage(
      {
        ...message,
        draft: true,
        bcc: [{ name: "Ewa", address: "ewa@acme.test" }],
        attachments: [
          { id: "1.2", filename: "logo.png", contentType: "image/png", size: 10, inline: true },
          { id: "2", filename: "oferta.pdf", contentType: "application/pdf", size: 500, inline: false },
        ],
      },
      "Drafts",
    );
    expect(opened).toEqual({
      to: "Jan <Jan@acme.test>, marek@nowak.test",
      cc: "biuro@nowak.test",
      bcc: "Ewa <ewa@acme.test>",
      subject: "Umowa",
      text: "Termin 14 dni",
      attachments: [{ name: "oferta.pdf", size: 500, ref: { folder: "Drafts", uid: 7, id: "2" } }],
      inReplyTo: "<a@acme.test>",
      references: ["<a@acme.test>"],
      saved: { folder: "Drafts", uid: 7 },
    });
  });

  it("afterSave zamienia pliki ze zrzutu na odwołania, zostawia dodane i usunięte w trakcie zapisu", () => {
    const fileA = { name: "a.txt", size: 1, file: new Blob(["a"]) };
    const refOld = { name: "old.pdf", size: 2, ref: { folder: "Drafts", uid: 1, id: "2" } };
    const fileRemoved = { name: "gone.txt", size: 3, file: new Blob(["g"]) };
    const fileAdded = { name: "new.txt", size: 4, file: new Blob(["n"]) };

    const snapshot = {
      ...emptyDraft,
      text: "v1",
      attachments: [fileA, refOld, fileRemoved],
      saved: { folder: "Drafts", uid: 1 },
    };
    const current = {
      ...snapshot,
      text: "v2",
      // fileRemoved został usunięty, fileAdded doszedł w trakcie zapisu
      attachments: [fileA, refOld, fileAdded],
    };

    // Serwer zwraca najpierw refy (refOld), potem nowe pliki (fileA, fileRemoved)
    const merged = afterSave(current, snapshot, {
      folder: "Drafts",
      uid: 5,
      attachments: [
        { id: "2", filename: "old.pdf", contentType: "application/pdf", size: 2, inline: false },
        { id: "3", filename: "a.txt", contentType: "text/plain", size: 1, inline: false },
        { id: "4", filename: "gone.txt", contentType: "text/plain", size: 3, inline: false },
      ],
    });

    expect(merged.text).toBe("v2");
    expect(merged.saved).toEqual({ folder: "Drafts", uid: 5 });
    expect(merged.attachments).toEqual([
      { name: "a.txt", size: 1, origin: fileA.file, ref: { folder: "Drafts", uid: 5, id: "3" } },
      { name: "old.pdf", size: 2, origin: refOld.ref, ref: { folder: "Drafts", uid: 5, id: "2" } },
      fileAdded,
    ]);
  });

  it("isEmptyDraft i sameDraft rozpoznają niezmieniony albo pusty szkic", () => {
    expect(isEmptyDraft(emptyDraft)).toBe(true);
    expect(isEmptyDraft({ ...emptyDraft, text: "   " }, emptyDraft)).toBe(true);
    const reply = replyDraft(message, jan, false);
    expect(isEmptyDraft({ ...reply }, reply)).toBe(true);
    expect(sameDraft(reply, { ...reply, bcc: "a@b.test" })).toBe(false);
    expect(isEmptyDraft({ ...reply, bcc: "a@b.test" }, reply)).toBe(false);
  });

  it("treść z formatowaniem idzie razem ze zwykłym tekstem, który z niej powstaje", () => {
    const html = '<div><p style="margin:0">Biorę <b>dwie</b></p></div>';
    const draft = { ...emptyDraft, to: "anna@acme.test", text: "nieaktualny", html };
    expect(draftToSend(draft)).toMatchObject({ input: { html, text: "Biorę dwie" } });
    expect(draftToSave(draft)).toMatchObject({ input: { html, text: "Biorę dwie" } });
    expect(sameDraft(draft, { ...draft, text: "inny" })).toBe(true);
    expect(sameDraft(draft, { ...draft, html: html.replace("dwie", "trzy") })).toBe(false);
    expect(draftFromMessage({ ...message, html }, "Drafts").html).toBe(html);
  });

  it("sam obraz w treści to już wiadomość, a za duże obrazy zatrzymują zapis i wysyłkę", () => {
    expect(isEmptyDraft({ ...emptyDraft, html: "<div><p><br></p></div>" })).toBe(true);
    expect(isEmptyDraft({ ...emptyDraft, html: '<p><img src="data:image/png;base64,AA=="></p>' })).toBe(false);
    const heavy = { ...emptyDraft, to: "anna@acme.test", html: "a".repeat(MAX_HTML_LENGTH + 1) };
    const problem = "Obrazy w treści są razem za duże. Dodaj je jako pliki.";
    expect(draftToSave(heavy)).toEqual({ problem });
    expect(draftToSend(heavy)).toEqual({ problem });
  });

  it("swapSignatureText podmienia, dodaje i usuwa podpis tylko wtedy, gdy nikt go nie zmienił", () => {
    const anna = { signature: "<p>Anna Nowak</p>" };
    const biuro = { signature: "<p>Biuro Acme</p><p>tel. 600 000 000</p>" };
    const empty = { signature: null };

    expect(swapSignatureText("Dzień dobry\n\nAnna Nowak", anna, biuro)).toBe(
      "Dzień dobry\n\nBiuro Acme\ntel. 600 000 000",
    );
    expect(swapSignatureText("Dzień dobry\n\nAnia", anna, biuro)).toBe("Dzień dobry\n\nAnia");
    expect(swapSignatureText("Dzień dobry", empty, biuro)).toBe("Dzień dobry\n\nBiuro Acme\ntel. 600 000 000");
    expect(swapSignatureText("Dzień dobry\n\nAnna Nowak", anna, empty)).toBe("Dzień dobry");
    expect(swapSignatureText("Wiadomość\n\nAnna Nowak\n\nAnna Nowak", anna, biuro)).toBe(
      "Wiadomość\n\nAnna Nowak\n\nBiuro Acme\ntel. 600 000 000",
    );
    expect(swapSignatureText("Dzień dobry\n\nAnna Nowak\n\nW dniu 12.12 ktoś napisał(a):\n> Cześć", anna, biuro)).toBe(
      "Dzień dobry\n\nBiuro Acme\ntel. 600 000 000\n\nW dniu 12.12 ktoś napisał(a):\n> Cześć",
    );
    expect(swapSignatureText("Dzień dobry\n\nAnna Nowak i zespół", anna, biuro)).toBe(
      "Dzień dobry\n\nAnna Nowak i zespół",
    );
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

  it("uzupełnia wpisany adres linku i odrzuca to, co nim nie jest", () => {
    const addresses = [" acme.com/oferta ", "http://acme.test", "anna@acme.test", "tel:+48600100200"];
    expect(addresses.map(linkAddress)).toEqual([
      "https://acme.com/oferta",
      "http://acme.test",
      "mailto:anna@acme.test",
      "tel:+48600100200",
    ]);
    for (const wrong of [
      "",
      "acme",
      "dwa słowa.pl",
      "javascript:alert(1)",
      "data:text/html,x",
      "https://a:b@zle.test",
    ]) {
      expect(linkAddress(wrong)).toBeNull();
    }
  });
});
