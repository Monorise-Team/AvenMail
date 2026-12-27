import type { Invitation, Message } from "@aven/contracts";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  ATTENDEE_STATUS_LABELS,
  attendeesSummary,
  attendeeStatusLabel,
  INVITATION_ANSWER_LABELS,
  invitationHeading,
  invitationLeaf,
  invitationLinkHost,
  invitationNote,
  invitationTime,
  isInvitationOver,
  moreAttendeesLabel,
  parseInvitationDate,
  repeatLabel,
  withInvitationAnswer,
} from "../src/display/index.js";

const base: Invitation = {
  type: "request",
  title: "Planowanie tygodnia",
  start: "2026-12-29T09:00:00.000Z",
  end: "2026-12-29T10:00:00.000Z",
  allDay: false,
  location: "Sala A",
  repeats: null,
  link: "https://meet.google.com/abc-defg-hij",
  updated: false,
  organizer: { name: "Jan Kowalski", address: "jan@acme.test", self: false },
  attendees: [
    { name: "Anna Nowak", address: "anna@acme.test", status: "accepted", self: true },
    { name: "Ewa", address: "ewa@acme.test", status: "tentative", self: false },
    { name: "Piotr", address: "piotr@acme.test", status: null, self: false },
  ],
  attendeeCount: 3,
  answer: "accepted",
  canAnswer: true,
};

describe("teksty zaproszeń na spotkania", () => {
  beforeAll(() => {
    vi.stubEnv("TZ", "Europe/Warsaw");
  });

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it("ma stałe etykiety odpowiedzi i statusów", () => {
    expect(INVITATION_ANSWER_LABELS).toEqual({
      accepted: "Będę",
      tentative: "Może",
      declined: "Nie będę",
    });
    expect(ATTENDEE_STATUS_LABELS).toEqual({
      accepted: "Będzie",
      tentative: "Może",
      declined: "Nie będzie",
    });
    expect(attendeeStatusLabel(null)).toBe("Bez odpowiedzi");
    expect(attendeeStatusLabel("declined")).toBe("Nie będzie");
  });

  it("dobiera nagłówek według typu zaproszenia i odpowiedzi", () => {
    expect(invitationHeading(base)).toBe("Zaproszenie na spotkanie");
    expect(invitationHeading({ ...base, updated: true })).toBe("Zmiana spotkania");
    expect(invitationHeading({ ...base, type: "cancel" })).toBe("Spotkanie odwołane");
    expect(invitationHeading({ ...base, type: "event" })).toBe("Spotkanie");
    expect(
      invitationHeading({
        ...base,
        type: "reply",
        attendees: [{ name: "Ewa", address: "ewa@acme.test", status: "accepted", self: false }],
      }),
    ).toBe("Ewa: będzie");
    expect(
      invitationHeading({
        ...base,
        type: "reply",
        attendees: [{ name: null, address: "jan@acme.test", status: "tentative", self: false }],
      }),
    ).toBe("jan@acme.test: może będzie");
    expect(
      invitationHeading({
        ...base,
        type: "reply",
        attendees: [{ name: "Piotr", address: "piotr@acme.test", status: "declined", self: false }],
      }),
    ).toBe("Piotr: nie będzie");
  });

  it("formatuje czas w strefie urządzenia i traktuje daty bez strefy jako lokalne", () => {
    expect(invitationTime(base)).toBe("wtorek, 29 grudnia 2026, 10:00–11:00");
    expect(invitationTime({ ...base, end: null })).toBe("wtorek, 29 grudnia 2026, 10:00");
    expect(
      invitationTime({
        ...base,
        start: "2026-12-29T22:00:00.000Z",
        end: "2026-12-30T00:00:00.000Z",
      }),
    ).toBe("29 grudnia 2026, 23:00–30 grudnia 2026, 01:00");

    // Bez strefy: zawsze czas lokalny (nie UTC)
    const localDay = parseInvitationDate("2026-12-29")!;
    expect([localDay.getFullYear(), localDay.getMonth(), localDay.getDate(), localDay.getHours()]).toEqual([
      2026, 11, 29, 0,
    ]);
    const localTime = parseInvitationDate("2026-12-29T10:00:00")!;
    expect([localTime.getHours(), localTime.getMinutes()]).toEqual([10, 0]);

    expect(invitationTime({ ...base, allDay: true, start: "2026-12-29", end: null })).toBe(
      "wtorek, 29 grudnia 2026, cały dzień",
    );
    expect(invitationTime({ ...base, allDay: true, start: "2026-12-29", end: "2026-12-31" })).toBe(
      "29–31 grudnia 2026, cały dzień",
    );
    expect(invitationTime({ ...base, allDay: true, start: "2026-11-29", end: "2026-12-02" })).toBe(
      "29 listopada–2 grudnia 2026, cały dzień",
    );
    expect(invitationTime({ ...base, allDay: true, start: "2026-12-30", end: "2027-01-02" })).toBe(
      "30 grudnia 2026–2 stycznia 2027, cały dzień",
    );
    expect(invitationLeaf("2026-12-29")).toEqual({ month: "GRU", day: "29" });
    expect(invitationLinkHost("https://meet.google.com/abc-defg-hij")).toBe("meet.google.com");
  });

  it("odmienia powtarzanie spotkania po polsku", () => {
    expect(repeatLabel(null)).toBeNull();
    expect(repeatLabel({ every: "day", interval: 1 })).toBe("codziennie");
    expect(repeatLabel({ every: "day", interval: 2 })).toBe("co 2 dni");
    expect(repeatLabel({ every: "week", interval: 1 })).toBe("co tydzień");
    expect(repeatLabel({ every: "week", interval: 2 })).toBe("co 2 tygodnie");
    expect(repeatLabel({ every: "week", interval: 5 })).toBe("co 5 tygodni");
    expect(repeatLabel({ every: "month", interval: 1 })).toBe("co miesiąc");
    expect(repeatLabel({ every: "month", interval: 3 })).toBe("co 3 miesiące");
    expect(repeatLabel({ every: "month", interval: 5 })).toBe("co 5 miesięcy");
    expect(repeatLabel({ every: "year", interval: 1 })).toBe("co rok");
    expect(repeatLabel({ every: "year", interval: 2 })).toBe("co 2 lata");
    expect(repeatLabel({ every: "year", interval: 5 })).toBe("co 5 lat");
  });

  it("sprawdza, czy spotkanie się odbyło, i buduje podsumowanie uczestników oraz uwagi", () => {
    const before = new Date("2026-12-29T09:30:00.000Z");
    const after = new Date("2026-12-29T10:30:00.000Z");
    expect(isInvitationOver(base, before)).toBe(false);
    expect(isInvitationOver(base, after)).toBe(true);
    expect(isInvitationOver({ ...base, repeats: { every: "week", interval: 1 } }, after)).toBe(false);

    const allDay: Invitation = { ...base, allDay: true, start: "2026-12-29", end: null };
    expect(isInvitationOver(allDay, new Date(2026, 11, 29, 23, 59))).toBe(false);
    expect(isInvitationOver(allDay, new Date(2026, 11, 30, 0, 0))).toBe(true);

    expect(attendeesSummary(base)).toBe("3 osoby: 1 będzie, 1 może, 1 bez odpowiedzi");
    expect(
      attendeesSummary({
        ...base,
        attendees: base.attendees.map((person) => ({ ...person, status: null })),
      }),
    ).toBe("3 osoby");
    expect(attendeesSummary({ ...base, attendees: [], attendeeCount: 0 })).toBeNull();
    expect(attendeesSummary({ ...base, attendeeCount: 60 })).toBe("60 osób");
    expect(moreAttendeesLabel(1)).toBe("i jeszcze 1 osoba");
    expect(moreAttendeesLabel(4)).toBe("i jeszcze 4 osoby");
    expect(moreAttendeesLabel(12)).toBe("i jeszcze 12 osób");

    expect(invitationNote(base, before)).toBeNull();
    expect(invitationNote(base, after)).toBe("To spotkanie już się odbyło.");
    expect(
      invitationNote(
        {
          ...base,
          attendees: [{ name: "Ewa", address: "ewa@acme.test", status: null, self: false }],
          canAnswer: false,
        },
        before,
      ),
    ).toBe("Zaproszenie przyszło na inny adres. Odpowiedz zwykłą wiadomością.");
    expect(invitationNote({ ...base, type: "cancel" }, after)).toBeNull();
    const blocked = { ...base, canAnswer: false };
    expect(invitationNote(blocked, before)).toBe(
      "Nie odpowiesz na to zaproszenie, bo jest w spamie albo ktoś podszywa się pod nadawcę.",
    );
    expect(invitationNote({ ...blocked, organizer: null }, before)).toContain("nie ma adresu organizatora");
    expect(invitationNote({ ...blocked, organizer: { ...base.organizer!, self: true } }, before)).toBeNull();
  });

  it("zapisuje odpowiedź tylko przy tej osobie", () => {
    const message = { uid: 1, invitation: base } as Message;
    const changed = withInvitationAnswer(message, "declined");
    expect(changed.invitation?.answer).toBe("declined");
    expect(changed.invitation?.attendees.map(({ status }) => status)).toEqual(["declined", "tentative", null]);
    expect(message.invitation?.answer).toBe("accepted");
    const plain = { uid: 2 } as Message;
    expect(withInvitationAnswer(plain, "accepted")).toBe(plain);
  });
});
