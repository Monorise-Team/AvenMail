import { describe, expect, it } from "vitest";
import {
  ApiErrorResponse,
  apiSuccessSchema,
  AVENMAIL_PERMISSION_MANIFEST,
  AVENMAIL_PERMISSIONS,
  AVENMAIL_ROLE_TEMPLATES,
  Capabilities,
  Contact,
  ContactsList,
  detectProvider,
  DraftRequest,
  DraftResult,
  ERROR_CODES,
  guessServers,
  Health,
  Invitation,
  INVITATION_ANSWERS,
  InvitationAnswerRequest,
  InvitationAnswerResult,
  isValidEmail,
  MailAccountInput,
  MAX_CONTACTS,
  MAX_SUMMARY_REFERENCES,
  MAX_THREAD_MESSAGES,
  Me,
  Message,
  MessageDetails,
  MessageSummary,
  PageQuery,
  PROVIDER_PRESETS,
  SearchRequest,
  SendRequest,
  ThreadMessage,
  ThreadMessagesList,
} from "../src/index.js";

describe("dostawcy poczty", () => {
  it("rozpoznaje dostawcę po domenie", () => {
    expect(detectProvider("anna@wp.pl")?.id).toBe("wp");
    expect(detectProvider("Anna@Gmail.com")?.imap.host).toBe("imap.gmail.com");
    expect(detectProvider("anna@acme.com")).toBeNull();
  });

  it("proponuje imap. i smtp. dla nieznanej domeny", () => {
    expect(guessServers("anna@acme.com")).toEqual({
      imap: { host: "imap.acme.com", port: 993, security: "ssl" },
      smtp: { host: "smtp.acme.com", port: 465, security: "ssl" },
    });
    expect(guessServers("bez-domeny")).toBeNull();
  });

  it("każda domena należy do jednego dostawcy", () => {
    const domains = PROVIDER_PRESETS.flatMap((preset) => preset.domains);
    expect(new Set(domains).size).toBe(domains.length);
  });
});

describe("schematy", () => {
  it("odrzuca nazwę serwera z niedozwolonymi znakami", () => {
    const result = MailAccountInput.safeParse({
      email: "anna@acme.com",
      password: "x",
      imap: { host: "imap.acme.com/../", port: 993, security: "ssl" },
      smtp: { host: "smtp.acme.com", port: 465, security: "ssl" },
    });
    expect(result.success).toBe(false);
  });

  it("strona wiadomości ma domyślnie INBOX i 50 pozycji", () => {
    expect(PageQuery.parse({})).toEqual({ folder: "INBOX", page: 1, pageSize: 50 });
  });

  it("wyszukiwanie przycina frazę, używa domyślnego folderu i nie zamienia napisów na liczby", () => {
    expect(SearchRequest.parse({ query: "  faktura  " })).toEqual({
      folder: "INBOX",
      query: "faktura",
      page: 1,
      pageSize: 50,
    });
    expect(SearchRequest.safeParse({ query: " a " }).success).toBe(false);
    expect(SearchRequest.safeParse({ query: "a".repeat(201) }).success).toBe(false);
    expect(SearchRequest.safeParse({ query: "ab\ncd" }).success).toBe(false);
    expect(SearchRequest.safeParse({ query: "ab\rcd" }).success).toBe(false);
    expect(SearchRequest.safeParse({ query: "ab\u0000cd" }).success).toBe(false);
    expect(SearchRequest.safeParse({ query: "faktura", page: "1" }).success).toBe(false);
    expect(SearchRequest.safeParse({ query: "faktura", pageSize: "20" }).success).toBe(false);
  });

  it("wiadomość wymaga co najmniej jednego odbiorcy", () => {
    expect(SendRequest.safeParse({ to: [], text: "Cześć" }).success).toBe(false);
    expect(
      SendRequest.parse({
        to: [{ name: null, address: "anna@acme.com" }],
        text: "Cześć",
        draft: { folder: "Drafts", uid: 3 },
      }),
    ).toMatchObject({
      cc: [],
      bcc: [],
      subject: "",
      draft: { folder: "Drafts", uid: 3 },
    });
  });

  it("wersja robocza dopuszcza pustych odbiorców, pustą treść i wskazuje poprzednią wersję", () => {
    expect(DraftRequest.parse({})).toEqual({
      to: [],
      cc: [],
      bcc: [],
      subject: "",
      text: "",
      attachments: [],
    });
    expect(
      DraftRequest.parse({
        replaces: { folder: "Drafts", uid: 7 },
        attachments: [{ folder: "Drafts", uid: 7, id: "2" }],
      }),
    ).toMatchObject({
      replaces: { folder: "Drafts", uid: 7 },
      attachments: [{ folder: "Drafts", uid: 7, id: "2" }],
    });
    expect(DraftRequest.safeParse({ replaces: { folder: "Drafts", uid: 0 } }).success).toBe(false);
    expect(
      DraftResult.parse({
        folder: "Drafts",
        uid: 8,
        attachments: [{ id: "2", filename: "plan.pdf", contentType: "application/pdf", size: 12, inline: false }],
      }),
    ).toMatchObject({ folder: "Drafts", uid: 8 });
  });

  it("MessageSummary ma flagę draft i ogranicza references, a Message zachowuje pełną listę i bcc", () => {
    const summary = {
      uid: 1,
      messageId: null,
      inReplyTo: null,
      references: [],
      subject: "Szkic",
      from: null,
      to: [],
      date: "2026-12-20T10:00:00.000Z",
      seen: true,
      flagged: false,
      answered: false,
      draft: true,
      hasAttachments: false,
      preview: null,
      size: 10,
    };
    expect(MessageSummary.parse(summary).draft).toBe(true);
    const maxRefs = Array.from({ length: MAX_SUMMARY_REFERENCES }, (_, i) => `<r${i}@acme.test>`);
    const tooManyRefs = [...maxRefs, "<extra@acme.test>"];
    expect(MessageSummary.parse({ ...summary, references: maxRefs }).references).toHaveLength(MAX_SUMMARY_REFERENCES);
    expect(MessageSummary.safeParse({ ...summary, references: tooManyRefs }).success).toBe(false);
    expect(
      Message.parse({
        ...summary,
        references: tooManyRefs,
        cc: [],
        bcc: [{ name: "Ewa", address: "ewa@acme.test" }],
        replyTo: [],
        html: null,
        text: "Treść",
        attachments: [],
      }),
    ).toMatchObject({
      bcc: [{ name: "Ewa", address: "ewa@acme.test" }],
      references: tooManyRefs,
    });

    const threadItem = { ...summary, folder: "Sent" };
    expect(ThreadMessage.parse(threadItem).folder).toBe("Sent");
    const fullThread = Array.from({ length: MAX_THREAD_MESSAGES }, (_, i) => ({ ...threadItem, uid: i + 1 }));
    expect(ThreadMessagesList.parse(fullThread)).toHaveLength(MAX_THREAD_MESSAGES);
    expect(ThreadMessagesList.safeParse([...fullThread, { ...threadItem, uid: MAX_THREAD_MESSAGES + 1 }]).success).toBe(
      false,
    );
  });

  it("waliduje kontakt i listę do 500 kontaktów", () => {
    expect(Contact.parse({ name: "Ewa", address: "ewa@biuro.test" })).toEqual({
      name: "Ewa",
      address: "ewa@biuro.test",
    });
    expect(Contact.parse({ name: null, address: "ewa@biuro.test" })).toEqual({
      name: null,
      address: "ewa@biuro.test",
    });
    const list = Array.from({ length: MAX_CONTACTS }, (_, index) => ({
      name: `Osoba ${index}`,
      address: `osoba${index}@acme.test`,
    }));
    expect(ContactsList.parse(list)).toHaveLength(MAX_CONTACTS);
    expect(ContactsList.safeParse([...list, { name: null, address: "nadmiar@acme.test" }]).success).toBe(false);
  });

  it("używa kodu INTERNAL_ERROR i PRODUCT_ACCESS_REQUIRED w ERROR_CODES", () => {
    expect(ERROR_CODES).toContain("INTERNAL_ERROR");
    expect(ERROR_CODES).toContain("PRODUCT_ACCESS_REQUIRED");
    expect(ERROR_CODES).not.toContain("INTERNAL");
  });

  it("waliduje koperty sukcesu, błędu, Health i Me z capabilities", () => {
    const healthEnvelope = apiSuccessSchema(Health).parse({
      data: { status: "ok", version: "0.0.0" },
      meta: { requestId: "req_123" },
      error: null,
    });
    expect(healthEnvelope.data.status).toBe("ok");

    const errorEnvelope = ApiErrorResponse.parse({
      data: null,
      meta: { requestId: "req_123" },
      error: { code: "PRODUCT_ACCESS_REQUIRED", message: "Brak dostępu", details: [] },
    });
    expect(errorEnvelope.error.code).toBe("PRODUCT_ACCESS_REQUIRED");

    const caps = Capabilities.parse({
      hasProductAccess: true,
      readMail: true,
      sendMail: true,
      manageMailboxes: false,
      manageTemplates: false,
    });
    const me = Me.parse({
      account: { id: "acc-1", email: "anna@acme.test" },
      employee: { id: "emp-1", firstName: "Anna", lastName: "Nowak", fullName: "Anna Nowak", jobTitle: null },
      organization: { id: "org-1", name: "Acme" },
      capabilities: caps,
      apps: { products: ["avenmail"], portal: false },
      support: null,
    });
    expect(me.capabilities.readMail).toBe(true);
  });

  it("waliduje MessageDetails z wynikiem uwierzytelnienia oraz bez niego", () => {
    const base = {
      from: { name: "Bank", address: "noreply@bank.test" },
      sender: { name: "System", address: "mailer@vendor.test" },
      replyTo: [{ name: "Pomoc", address: "pomoc@bank.test" }],
      returnPath: "bounce@bank.test",
      to: [{ name: "Piotr", address: "piotr@acme.test" }],
      cc: [],
      date: "2026-12-20T10:00:00.000Z",
      receivedAt: "2026-12-20T10:00:05.000Z",
      messageId: "<msg-1@bank.test>",
      size: 2048,
      mailer: "AvenMail",
    };

    expect(
      MessageDetails.parse({
        ...base,
        authentication: {
          spf: { result: "pass", domain: "bank.test" },
          dkim: { result: "pass", domain: "bank.test" },
          dmarc: { result: "pass", domain: "bank.test" },
          server: "mx.acme.test",
          trusted: true,
        },
      }).authentication?.dmarc?.result,
    ).toBe("pass");

    expect(MessageDetails.parse({ ...base, authentication: null }).authentication).toBeNull();
    expect(
      MessageDetails.safeParse({
        ...base,
        authentication: {
          spf: { result: "bestguesspass", domain: "bank.test" },
          dkim: null,
          dmarc: null,
          server: null,
          trusted: false,
        },
      }).success,
    ).toBe(false);
  });

  it("waliduje schematy zaproszeń na spotkania oraz isValidEmail", () => {
    expect(INVITATION_ANSWERS).toEqual(["accepted", "tentative", "declined"]);
    expect(isValidEmail("anna@acme.test")).toBe(true);
    expect(isValidEmail("nie-adres")).toBe(false);

    const attendee = { name: "Anna Nowak", address: "anna@acme.test", status: "accepted" as const, self: true };
    const invitation = {
      type: "request" as const,
      title: "Planowanie tygodnia",
      start: "2026-12-29T09:00:00.000Z",
      end: "2026-12-29T10:00:00.000Z",
      allDay: false,
      location: "Sala A",
      repeats: { every: "week" as const, interval: 1 },
      link: "https://meet.google.com/abc-defg-hij",
      updated: false,
      organizer: { name: "Jan Kowalski", address: "jan@acme.test", self: false },
      attendees: [attendee],
      attendeeCount: 1,
      answer: "accepted" as const,
      canAnswer: true,
    };
    expect(Invitation.parse(invitation)).toEqual(invitation);
    expect(InvitationAnswerRequest.parse({ answer: "tentative" })).toEqual({ answer: "tentative" });
    expect(InvitationAnswerRequest.safeParse({ answer: "maybe" }).success).toBe(false);
    expect(InvitationAnswerResult.parse({ answer: "declined", savedToSent: true })).toEqual({
      answer: "declined",
      savedToSent: true,
    });
    expect(
      Invitation.safeParse({
        ...invitation,
        attendees: Array.from({ length: 51 }, (_, i) => ({
          name: null,
          address: `p${i}@acme.test`,
          status: null,
          self: false,
        })),
      }).success,
    ).toBe(false);
    expect(
      Message.parse({
        uid: 1,
        messageId: null,
        inReplyTo: null,
        references: [],
        subject: "Zaproszenie",
        from: null,
        to: [],
        date: "2026-12-28T10:00:00.000Z",
        seen: false,
        flagged: false,
        answered: false,
        draft: false,
        hasAttachments: false,
        preview: null,
        size: 100,
        cc: [],
        bcc: [],
        replyTo: [],
        html: null,
        text: null,
        attachments: [],
        invitation,
      }).invitation,
    ).toEqual(invitation);
  });
});

describe("uprawnienia i gotowe role AvenMail", () => {
  it("deklaruje manifest uprawnień pod prefiksem avenmail.*", () => {
    expect(AVENMAIL_PERMISSIONS.product).toBe("avenmail");
    expect(AVENMAIL_PERMISSION_MANIFEST.map((item) => item.key)).toEqual([
      "avenmail.mail.read",
      "avenmail.mail.send",
      "avenmail.mailboxes.manage",
      "avenmail.templates.manage",
      "avenmail.mailboxes.read",
    ]);
    for (const entry of AVENMAIL_PERMISSION_MANIFEST) {
      expect(entry.description.length).toBeGreaterThan(5);
    }
  });

  it("operator w trybie wsparcia dostaje tylko podgląd ustawień skrzynek, a gotowe role go nie mają (ADR-0119)", () => {
    const key = AVENMAIL_PERMISSIONS.keys["mailboxes.read"];
    expect(AVENMAIL_PERMISSION_MANIFEST.filter((item) => item.support).map((item) => item.key)).toEqual([key]);
    for (const template of AVENMAIL_ROLE_TEMPLATES) expect(template.permissions).not.toContain(key);
  });

  it("definiuje gotowe role wyłącznie z zadeklarowanych uprawnień", () => {
    const manifestKeys = new Set<string>(AVENMAIL_PERMISSION_MANIFEST.map((item) => item.key));
    expect(AVENMAIL_ROLE_TEMPLATES.map((template) => template.key)).toEqual(["avenmail.user", "avenmail.admin"]);
    expect(AVENMAIL_ROLE_TEMPLATES.map((template) => template.name)).toEqual([
      "Użytkownik AvenMail",
      "Administrator AvenMail",
    ]);
    for (const template of AVENMAIL_ROLE_TEMPLATES) {
      expect(template.permissions.length).toBeGreaterThan(0);
      for (const perm of template.permissions) {
        expect(manifestKeys.has(perm)).toBe(true);
      }
    }
  });
});
