import ICAL from "ical.js";
import { describe, expect, it } from "vitest";
import {
  buildInvitationReply,
  INVITATION_FLAGS,
  MAX_CALENDAR_BYTES,
  parseInvitation,
  pickCalendarPart,
  readInvitation,
  type CalendarPart,
  type InvitationContext,
} from "../src/index.js";

const icsPart = (lines: string[], extra: Partial<CalendarPart> = {}): CalendarPart => ({
  content: Buffer.from(lines.join("\r\n"), "utf8"),
  contentType: "text/calendar; method=REQUEST",
  ...extra,
});

const baseContext: InvitationContext = {
  ownEmail: "anna@acme.test",
  junk: false,
  spoofed: false,
};

const OUTLOOK_VTIMEZONE = [
  "BEGIN:VTIMEZONE",
  "TZID:Central European Standard Time",
  "BEGIN:STANDARD",
  "DTSTART:16010101T030000",
  "TZOFFSETFROM:+0200",
  "TZOFFSETTO:+0100",
  "RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=10",
  "END:STANDARD",
  "BEGIN:DAYLIGHT",
  "DTSTART:16010101T020000",
  "TZOFFSETFROM:+0100",
  "TZOFFSETTO:+0200",
  "RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=3",
  "END:DAYLIGHT",
  "END:VTIMEZONE",
];

describe("odczyt zaproszeń na spotkania", () => {
  it("czyta zaproszenie Google z IANA, linkiem konferencji i trzema uczestnikami", () => {
    const part = icsPart([
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Google Inc//Google Calendar//EN",
      "METHOD:REQUEST",
      "BEGIN:VEVENT",
      "UID:google-1@google.com",
      "DTSTAMP:20261220T100000Z",
      "DTSTART;TZID=Europe/Warsaw:20261229T100000",
      "DTEND;TZID=Europe/Warsaw:20261229T110000",
      "SUMMARY:Planowanie tygodnia",
      "LOCATION:https://meet.google.com/abc-defg-hij",
      "X-GOOGLE-CONFERENCE:https://meet.google.com/abc-defg-hij",
      "ORGANIZER;CN=Jan Kowalski:mailto:jan@acme.test",
      "ATTENDEE;CN=Ewa Nowak;PARTSTAT=ACCEPTED:mailto:ewa@acme.test",
      "ATTENDEE;CN=Sala 1;CUTYPE=ROOM:mailto:sala1@acme.test",
      "ATTENDEE;CN=Rzutnik;CUTYPE=RESOURCE:mailto:rzutnik@acme.test",
      "ATTENDEE;CN=Anna Nowak;PARTSTAT=NEEDS-ACTION:MAILTO:Anna@acme.test",
      "ATTENDEE;CN=Piotr;PARTSTAT=TENTATIVE;EMAIL=piotr@acme.test:urn:uuid:1234",
      "RRULE:FREQ=WEEKLY;INTERVAL=2",
      "END:VEVENT",
      "END:VCALENDAR",
    ]);

    const invitation = readInvitation([part], baseContext);
    expect(invitation).toEqual({
      type: "request",
      title: "Planowanie tygodnia",
      start: "2026-12-29T09:00:00.000Z",
      end: "2026-12-29T10:00:00.000Z",
      allDay: false,
      location: null,
      repeats: { every: "week", interval: 2 },
      link: "https://meet.google.com/abc-defg-hij",
      updated: false,
      organizer: { name: "Jan Kowalski", address: "jan@acme.test", self: false },
      attendees: [
        { name: "Anna Nowak", address: "Anna@acme.test", status: null, self: true },
        { name: "Ewa Nowak", address: "ewa@acme.test", status: "accepted", self: false },
        { name: "Piotr", address: "piotr@acme.test", status: "tentative", self: false },
      ],
      attendeeCount: 3,
      answer: null,
      canAnswer: true,
    });
  });

  it("przesuwa do przodu godzinę, która nie istnieje przy przejściu na czas letni", () => {
    const warsaw = readInvitation(
      [
        icsPart([
          "BEGIN:VCALENDAR",
          "VERSION:2.0",
          "METHOD:REQUEST",
          "BEGIN:VEVENT",
          "UID:dst-warsaw@acme.test",
          "DTSTART;TZID=Europe/Warsaw:20260329T023000",
          "DTEND;TZID=Europe/Warsaw:20260329T033000",
          "END:VEVENT",
          "END:VCALENDAR",
        ]),
      ],
      baseContext,
    );
    expect(warsaw?.start).toBe("2026-03-29T01:30:00.000Z");

    const newYork = readInvitation(
      [
        icsPart([
          "BEGIN:VCALENDAR",
          "VERSION:2.0",
          "METHOD:REQUEST",
          "BEGIN:VEVENT",
          "UID:dst-ny@acme.test",
          "DTSTART;TZID=America/New_York:20260308T023000",
          "DTEND;TZID=America/New_York:20260308T033000",
          "END:VEVENT",
          "END:VCALENDAR",
        ]),
      ],
      baseContext,
    );
    expect(newYork?.start).toBe("2026-03-08T07:30:00.000Z");
  });

  it("obsługuje strefę Outlooka z 1601 roku zimą i latem", () => {
    const winter = readInvitation(
      [
        icsPart([
          "BEGIN:VCALENDAR",
          "VERSION:2.0",
          "METHOD:REQUEST",
          ...OUTLOOK_VTIMEZONE,
          "BEGIN:VEVENT",
          "UID:outlook-winter@acme.test",
          "DTSTART;TZID=Central European Standard Time:20261215T100000",
          "DTEND;TZID=Central European Standard Time:20261215T110000",
          "SUMMARY:Zima",
          "END:VEVENT",
          "END:VCALENDAR",
        ]),
      ],
      baseContext,
    );
    expect(winter?.start).toBe("2026-12-15T09:00:00.000Z");
    expect(winter?.end).toBe("2026-12-15T10:00:00.000Z");

    const summer = readInvitation(
      [
        icsPart([
          "BEGIN:VCALENDAR",
          "VERSION:2.0",
          "METHOD:REQUEST",
          ...OUTLOOK_VTIMEZONE,
          "BEGIN:VEVENT",
          "UID:outlook-summer@acme.test",
          "DTSTART;TZID=Central European Standard Time:20260715T100000",
          "DTEND;TZID=Central European Standard Time:20260715T113000",
          "SUMMARY:Lato",
          "END:VEVENT",
          "END:VCALENDAR",
        ]),
      ],
      baseContext,
    );
    expect(summer?.start).toBe("2026-07-15T08:00:00.000Z");
    expect(summer?.end).toBe("2026-07-15T09:30:00.000Z");
  });

  it("liczy strefę z pliku tak samo jak zegar systemu przez cały rok", () => {
    const zone = (tzid: string, winter: string[], summer: string[]) => [
      "BEGIN:VTIMEZONE",
      `TZID:${tzid}`,
      "BEGIN:STANDARD",
      ...winter,
      "END:STANDARD",
      "BEGIN:DAYLIGHT",
      ...summer,
      "END:DAYLIGHT",
      "END:VTIMEZONE",
    ];
    const zones = [
      { iana: "Europe/Warsaw", file: OUTLOOK_VTIMEZONE, tzid: "Central European Standard Time" },
      {
        iana: "America/New_York",
        tzid: "Eastern",
        // Drugi niedzielny termin zapisany dniami miesiąca, a jesienny z regułą zakończoną i zaczętą od nowa
        file: zone(
          "Eastern",
          [
            "DTSTART:20071104T020000",
            "TZOFFSETFROM:-0400",
            "TZOFFSETTO:-0500",
            "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU",
          ],
          [
            "DTSTART:20070311T020000",
            "TZOFFSETFROM:-0500",
            "TZOFFSETTO:-0400",
            "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=SU;BYMONTHDAY=8,9,10,11,12,13,14",
          ],
        ),
      },
      {
        iana: "Europe/Warsaw",
        tzid: "Daty",
        // Same daty zmian, bez reguły
        file: zone(
          "Daty",
          [
            "DTSTART:20251026T030000",
            "TZOFFSETFROM:+0200",
            "TZOFFSETTO:+0100",
            "RDATE:20261025T030000,20271031T030000",
          ],
          ["DTSTART:20260329T020000", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200", "RDATE:20270328T020000"],
        ),
      },
    ];
    for (const { iana, tzid, file } of zones) {
      const start = (name: string, wall: string, lines: string[]) =>
        readInvitation(
          [
            icsPart([
              "BEGIN:VCALENDAR",
              ...lines,
              "BEGIN:VEVENT",
              "UID:a",
              `DTSTART;TZID=${name}:${wall}`,
              "END:VEVENT",
              "END:VCALENDAR",
            ]),
          ],
          baseContext,
        )?.start;
      for (let at = Date.UTC(2026, 0, 1); at < Date.UTC(2027, 0, 1); at += 25 * 3_600_000 + 7 * 60_000) {
        const wall = new Date(at).toISOString().slice(0, 19).replace(/[-:]/g, "");
        expect(start(tzid, wall, file), `${tzid} ${wall}`).toBe(start(iana, wall, []));
      }
      // Godzina, której nie ma, i godzina, która jest dwa razy
      for (const wall of ["20260329T023000", "20261025T023000", "20260308T023000", "20261101T013000"]) {
        expect(start(tzid, wall, file), `${tzid} ${wall}`).toBe(start(iana, wall, []));
      }
    }
  });

  it("obsługuje spotkania całodniowe, czas pływający i nieznaną strefę", () => {
    const oneDay = readInvitation(
      [
        icsPart([
          "BEGIN:VCALENDAR",
          "VERSION:2.0",
          "BEGIN:VEVENT",
          "UID:one-day@acme.test",
          "DTSTART;VALUE=DATE:20261229",
          "DTEND;VALUE=DATE:20261230",
          "SUMMARY:Urlop",
          "END:VEVENT",
          "END:VCALENDAR",
        ]),
      ],
      baseContext,
    );
    expect(oneDay).toMatchObject({ type: "event", allDay: true, start: "2026-12-29", end: null });

    const multiDay = readInvitation(
      [
        icsPart([
          "BEGIN:VCALENDAR",
          "VERSION:2.0",
          "BEGIN:VEVENT",
          "UID:multi-day@acme.test",
          "DTSTART;VALUE=DATE:20261229",
          "DURATION:P3D",
          "SUMMARY:Warsztaty",
          "END:VEVENT",
          "END:VCALENDAR",
        ]),
      ],
      baseContext,
    );
    expect(multiDay).toMatchObject({ allDay: true, start: "2026-12-29", end: "2026-12-31" });

    const floating = readInvitation(
      [
        icsPart([
          "BEGIN:VCALENDAR",
          "VERSION:2.0",
          "BEGIN:VEVENT",
          "UID:floating@acme.test",
          "DTSTART:20261229T100000",
          "DURATION:PT45M",
          "END:VEVENT",
          "END:VCALENDAR",
        ]),
      ],
      baseContext,
    );
    expect(floating).toMatchObject({ allDay: false, start: "2026-12-29T10:00:00", end: "2026-12-29T10:45:00" });

    const unknownZone = readInvitation(
      [
        icsPart([
          "BEGIN:VCALENDAR",
          "VERSION:2.0",
          "BEGIN:VEVENT",
          "UID:unknown-tz@acme.test",
          "DTSTART;TZID=Mars/Olympus_Mons:20261229T100000",
          "DTEND;TZID=Mars/Olympus_Mons:20261229T110000",
          "END:VEVENT",
          "END:VCALENDAR",
        ]),
      ],
      baseContext,
    );
    expect(unknownZone).toMatchObject({ allDay: false, start: "2026-12-29T10:00:00", end: "2026-12-29T11:00:00" });
  });

  it("rozpoznaje odwołanie, odpowiedź, zmianę i spotkanie cykliczne z wyjątkiem", () => {
    const cancel = readInvitation(
      [
        icsPart([
          "BEGIN:VCALENDAR",
          "VERSION:2.0",
          "METHOD:CANCEL",
          "BEGIN:VEVENT",
          "UID:c1@acme.test",
          "DTSTART:20261229T090000Z",
          "ORGANIZER:mailto:jan@acme.test",
          "ATTENDEE:mailto:anna@acme.test",
          "END:VEVENT",
          "END:VCALENDAR",
        ]),
      ],
      baseContext,
    );
    expect(cancel).toMatchObject({ type: "cancel", canAnswer: false });

    const reply = readInvitation(
      [
        icsPart([
          "BEGIN:VCALENDAR",
          "VERSION:2.0",
          "METHOD:REPLY",
          "BEGIN:VEVENT",
          "UID:r1@acme.test",
          "DTSTART:20261229T090000Z",
          "ORGANIZER:mailto:anna@acme.test",
          "ATTENDEE;CN=Jan Nowak;PARTSTAT=DECLINED:mailto:jan@acme.test",
          "END:VEVENT",
          "END:VCALENDAR",
        ]),
      ],
      baseContext,
    );
    expect(reply).toMatchObject({
      type: "reply",
      canAnswer: false,
      attendees: [{ name: "Jan Nowak", address: "jan@acme.test", status: "declined", self: false }],
    });

    const updated = readInvitation(
      [
        icsPart([
          "BEGIN:VCALENDAR",
          "VERSION:2.0",
          "METHOD:REQUEST",
          "BEGIN:VEVENT",
          "UID:series@acme.test",
          "RECURRENCE-ID:20261229T090000Z",
          "DTSTART:20261229T110000Z",
          "SUMMARY:Wyjątek",
          "END:VEVENT",
          "BEGIN:VEVENT",
          "UID:series@acme.test",
          "SEQUENCE:2",
          "DTSTART:20261222T090000Z",
          "DTEND:20261222T100000Z",
          "RRULE:FREQ=MONTHLY;INTERVAL=1",
          "SUMMARY:Seria główna",
          "ORGANIZER:mailto:jan@acme.test",
          "ATTENDEE;PARTSTAT=TENTATIVE:mailto:anna@acme.test",
          "END:VEVENT",
          "END:VCALENDAR",
        ]),
      ],
      { ...baseContext, flags: new Set([INVITATION_FLAGS.accepted]) },
    );
    expect(updated).toMatchObject({
      type: "request",
      updated: true,
      title: "Seria główna",
      repeats: { every: "month", interval: 1 },
      answer: "accepted",
      canAnswer: true,
    });
    // Znacznik wiadomości jest nowszy niż stan zapisany w pliku
    expect(updated?.attendees).toEqual([expect.objectContaining({ self: true, status: "accepted" })]);
  });

  it("odrzuca nieobsługiwane metody, eksport wielu spotkań i za duże pliki", () => {
    for (const method of ["COUNTER", "REFRESH", "ADD", "DECLINECOUNTER"]) {
      expect(
        readInvitation(
          [
            icsPart([
              "BEGIN:VCALENDAR",
              "VERSION:2.0",
              `METHOD:${method}`,
              "BEGIN:VEVENT",
              "UID:x@acme.test",
              "DTSTART:20261229T090000Z",
              "END:VEVENT",
              "END:VCALENDAR",
            ]),
          ],
          baseContext,
        ),
      ).toBeUndefined();
    }

    expect(
      readInvitation(
        [
          icsPart([
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "BEGIN:VEVENT",
            "UID:pierwsze@acme.test",
            "DTSTART:20261229T090000Z",
            "END:VEVENT",
            "BEGIN:VEVENT",
            "UID:drugie@acme.test",
            "DTSTART:20261230T090000Z",
            "END:VEVENT",
            "END:VCALENDAR",
          ]),
        ],
        baseContext,
      ),
    ).toBeUndefined();

    const oversized: CalendarPart = {
      content: Buffer.alloc(MAX_CALENDAR_BYTES + 1, "a"),
      contentType: "text/calendar",
    };
    expect(readInvitation([oversized], baseContext)).toBeUndefined();
  });

  it("blokuje odpowiedź dla innego odbiorcy, własnego spotkania, spamu i podszytego nadawcy", () => {
    const invite = (organizer: string, attendee: string) =>
      icsPart([
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "METHOD:REQUEST",
        "BEGIN:VEVENT",
        "UID:auth@acme.test",
        "DTSTART:20261229T090000Z",
        "LOCATION:https://acme.zoom.us/j/123456",
        `ORGANIZER:mailto:${organizer}`,
        `ATTENDEE:mailto:${attendee}`,
        "END:VEVENT",
        "END:VCALENDAR",
      ]);

    expect(readInvitation([invite("jan@acme.test", "kasia@acme.test")], baseContext)).toMatchObject({
      canAnswer: false,
      link: "https://acme.zoom.us/j/123456",
    });
    expect(readInvitation([invite("anna@acme.test", "anna@acme.test")], baseContext)).toMatchObject({
      canAnswer: false,
    });
    expect(readInvitation([invite("jan@acme.test", "anna@acme.test")], { ...baseContext, junk: true })).toMatchObject({
      canAnswer: false,
      link: null,
    });
    expect(
      readInvitation([invite("jan@acme.test", "anna@acme.test")], { ...baseContext, spoofed: true }),
    ).toMatchObject({
      canAnswer: false,
      link: null,
    });
  });

  it("przyjmuje tylko znane hosty spotkań po https bez loginu, portu i IP", () => {
    const checkLink = (description: string) =>
      readInvitation(
        [
          icsPart([
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "BEGIN:VEVENT",
            "UID:link@acme.test",
            "DTSTART:20261229T090000Z",
            `DESCRIPTION:${description}`,
            "END:VEVENT",
            "END:VCALENDAR",
          ]),
        ],
        baseContext,
      )?.link;

    expect(checkLink("https://meet.google.com/aaa-bbbb-ccc")).toBe("https://meet.google.com/aaa-bbbb-ccc");
    expect(checkLink("https://teams.microsoft.com/l/meetup-join/1")).toBe(
      "https://teams.microsoft.com/l/meetup-join/1",
    );
    expect(checkLink("https://teams.live.com/meet/123")).toBe("https://teams.live.com/meet/123");
    expect(checkLink("https://zoom.us/j/1")).toBe("https://zoom.us/j/1");
    expect(checkLink("https://acme.zoom.us/j/1")).toBe("https://acme.zoom.us/j/1");
    expect(checkLink("https://acme.webex.com/meet/jan")).toBe("https://acme.webex.com/meet/jan");
    expect(checkLink("https://whereby.com/acme")).toBe("https://whereby.com/acme");
    expect(checkLink("https://meet.jit.si/acme")).toBe("https://meet.jit.si/acme");

    expect(checkLink("https://evilzoom.us/j/1")).toBeNull();
    expect(checkLink("http://zoom.us/j/1")).toBeNull();
    expect(checkLink("https://user:pass@zoom.us/j/1")).toBeNull();
    expect(checkLink("https://zoom.us:8443/j/1")).toBeNull();
    expect(checkLink("https://127.0.0.1/meet")).toBeNull();
    expect(checkLink(`https://zoom.us/${"a".repeat(2050)}`)).toBeNull();
  });

  it("wybiera część kalendarza po typie i rozszerzeniu oraz rozróżnia plik bez nazwy od invite.ics", () => {
    const ics = icsPart([
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:1",
      "DTSTART:20261229T090000Z",
      "END:VEVENT",
      "END:VCALENDAR",
    ]);
    const byName: CalendarPart = { ...ics, contentType: "application/octet-stream", filename: "spotkanie.ics" };
    const byAppIcs: CalendarPart = { ...ics, contentType: "application/ics", filename: "invite.ics" };
    expect(pickCalendarPart([byName, byAppIcs, ics])).toBe(ics);
    expect(pickCalendarPart([byName, byAppIcs])).toBe(byAppIcs);
    expect(pickCalendarPart([byName])).toBe(byName);
    expect(ics.filename).toBeUndefined();
    expect(byAppIcs.filename).toBe("invite.ics");
  });

  it("nie daje się zablokować złośliwym plikiem", () => {
    // Bez własnego liczenia stref te pliki zajmują 6-12 s; próg ma zapas na wolną maszynę CI
    const limit = 2000;
    const timed = (label: string, lines: string[]) => {
      const started = performance.now();
      const result = readInvitation([icsPart(lines)], baseContext);
      const elapsed = performance.now() - started;
      expect(elapsed, label).toBeLessThan(limit);
      return result;
    };

    const withBadZone = (rrule: string) => [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "METHOD:REQUEST",
      "BEGIN:VTIMEZONE",
      "TZID:EvilZone",
      "BEGIN:STANDARD",
      "DTSTART:16010101T000000",
      "TZOFFSETFROM:+0000",
      "TZOFFSETTO:+0100",
      `RRULE:${rrule}`,
      "END:STANDARD",
      "END:VTIMEZONE",
      "BEGIN:VEVENT",
      "UID:evil@acme.test",
      "DTSTART;TZID=EvilZone:20261229T100000",
      "END:VEVENT",
      "END:VCALENDAR",
    ];

    // Dużo stref z regułami, które `ical.js` rozwijałby od 1601 roku kilkanaście sekund
    const crowdedZone = (rrule: string) => {
      const lines = withBadZone(rrule);
      const part = lines.slice(lines.indexOf("BEGIN:STANDARD"), lines.indexOf("END:STANDARD") + 1);
      return lines.flatMap((line) => (line === "END:VTIMEZONE" ? [...Array(500).fill(part).flat(), line] : [line]));
    };
    expect(timed("każda niedziela", crowdedZone("FREQ=YEARLY;BYDAY=SU"))?.start).toBe("2026-12-29T10:00:00");
    expect(timed("7 dni", crowdedZone("FREQ=YEARLY;BYMONTHDAY=1,2,3,4,5,6,7"))?.start).toBe("2026-12-29T09:00:00.000Z");
    expect(timed("30 lutego", crowdedZone("FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30"))?.start).toBe(
      "2026-12-29T09:00:00.000Z",
    );
    expect(timed("FREQ=HOURLY", withBadZone("FREQ=HOURLY"))?.start).toBe("2026-12-29T10:00:00");
    expect(timed("FREQ=SECONDLY", withBadZone("FREQ=SECONDLY"))?.start).toBe("2026-12-29T10:00:00");
    expect(
      timed(
        "BYHOUR/BYMINUTE/BYSECOND",
        withBadZone(
          `FREQ=YEARLY;BYHOUR=${Array.from({ length: 24 }, (_, i) => i).join(",")};BYMINUTE=${Array.from({ length: 60 }, (_, i) => i).join(",")};BYSECOND=${Array.from({ length: 60 }, (_, i) => i).join(",")}`,
        ),
      )?.start,
    ).toBe("2026-12-29T10:00:00");

    expect(
      timed("rok 9999", [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "BEGIN:VEVENT",
        "UID:far@acme.test",
        "DTSTART:99991229T100000Z",
        "END:VEVENT",
        "END:VCALENDAR",
      ]),
    ).toBeUndefined();

    const manyAttendees = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "METHOD:REQUEST",
      "BEGIN:VEVENT",
      "UID:crowd@acme.test",
      "DTSTART:20261229T100000Z",
      "ORGANIZER:mailto:jan@acme.test",
      ...Array.from({ length: 5000 }, (_, i) => `ATTENDEE;CN=Osoba ${i}:mailto:osoba${i}@acme.test`),
      "END:VEVENT",
      "END:VCALENDAR",
    ];
    const crowd = timed("5000 uczestników", manyAttendees);
    expect(crowd?.attendeeCount).toBe(5000);
    expect(crowd?.attendees).toHaveLength(50);
  });

  it("buduje odpowiedź REPLY z jednym uczestnikiem i odpornością na znaki specjalne", () => {
    const part = icsPart([
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "METHOD:REQUEST",
      "BEGIN:VEVENT",
      "UID:reply-test@acme.test",
      "SEQUENCE:3",
      "RECURRENCE-ID;TZID=Europe/Warsaw:20261229T100000",
      "DTSTART;TZID=Europe/Warsaw:20261229T100000",
      "DTEND;TZID=Europe/Warsaw:20261229T113000",
      'SUMMARY:Spotkanie, "Q1"\\nBEGIN:VEVENT\\nINJECTED',
      "DESCRIPTION:Tajny opis nie wraca",
      "ORGANIZER;CN=\"Kowalski, ^'Jan^'^nBEGIN:VEVENT\":mailto:jan@acme.test",
      "ATTENDEE;CN=\"Nowak, ^'Anna^'^nBEGIN:VEVENT\";PARTSTAT=NEEDS-ACTION:mailto:Anna@acme.test",
      "ATTENDEE;CN=Inna Osoba:mailto:inna@acme.test",
      "BEGIN:VALARM",
      "TRIGGER:-PT15M",
      "ACTION:DISPLAY",
      "END:VALARM",
      "END:VEVENT",
      "END:VCALENDAR",
    ]);

    const parsed = parseInvitation([part], baseContext);
    expect(parsed).toBeDefined();
    const reply = buildInvitationReply(parsed!, "tentative", "Anna Nowak", new Date("2026-12-27T12:00:00.000Z"));

    const roundTripped = new ICAL.Component(ICAL.parse(reply));
    expect(roundTripped.getFirstPropertyValue("method")).toBe("REPLY");
    expect(roundTripped.getFirstPropertyValue("prodid")).toBe("-//Monorise//AvenMail//PL");
    expect(roundTripped.getFirstPropertyValue("version")).toBe("2.0");

    const vevents = roundTripped.getAllSubcomponents("vevent");
    expect(vevents).toHaveLength(1);
    const vevent = vevents[0]!;
    expect(vevent.getFirstPropertyValue("uid")).toBe("reply-test@acme.test");
    expect(vevent.getFirstPropertyValue("sequence")).toBe(3);
    expect(vevent.getFirstProperty("recurrence-id")?.toJSON()[3]).toBe("2026-12-29T09:00:00Z");
    expect(vevent.getFirstProperty("dtstart")?.toJSON()[3]).toBe("2026-12-29T09:00:00Z");
    expect(vevent.getFirstProperty("dtend")?.toJSON()[3]).toBe("2026-12-29T10:30:00Z");
    expect(vevent.getFirstProperty("dtstamp")?.toJSON()[3]).toBe("2026-12-27T12:00:00Z");
    expect(vevent.getFirstProperty("description")).toBeNull();
    expect(vevent.getAllSubcomponents("valarm")).toHaveLength(0);

    const organizer = vevent.getFirstProperty("organizer")!;
    expect(organizer.getFirstValue()).toBe("mailto:jan@acme.test");
    expect(organizer.getParameter("cn")).toBe('Kowalski, "Jan" BEGIN:VEVENT');

    const attendees = vevent.getAllProperties("attendee");
    expect(attendees).toHaveLength(1);
    expect(attendees[0]!.getFirstValue()).toBe("mailto:Anna@acme.test");
    expect(attendees[0]!.getParameter("partstat")).toBe("TENTATIVE");
    expect(attendees[0]!.getParameter("cn")).toBe('Nowak, "Anna" BEGIN:VEVENT');
    expect(reply).not.toContain("inna@acme.test");
    expect(reply).not.toContain("Tajny opis");
    expect(String(vevent.getFirstPropertyValue("summary"))).toContain('Spotkanie, "Q1"');
    // Wstrzyknięty wiersz nie może utworzyć nowego komponentu
    expect(reply.match(/^BEGIN:VEVENT\r?$/gm)).toHaveLength(1);
  });
});
