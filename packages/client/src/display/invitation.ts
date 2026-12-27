/** Wspólne teksty, daty i zasady karty zaproszenia na spotkanie (przeglądarka, komputer i telefon). */
import type { Invitation, InvitationAnswer, Message } from "@aven/contracts";
import { displayName, polishPlural } from "./format.js";

export const INVITATION_ANSWER_LABELS: Readonly<Record<InvitationAnswer, string>> = {
  accepted: "Będę",
  tentative: "Może",
  declined: "Nie będę",
};

export const ATTENDEE_STATUS_LABELS: Readonly<Record<InvitationAnswer, string>> = {
  accepted: "Będzie",
  tentative: "Może",
  declined: "Nie będzie",
};

export const attendeeStatusLabel = (status: InvitationAnswer | null): string =>
  status ? ATTENDEE_STATUS_LABELS[status] : "Bez odpowiedzi";

const REPLY_HEADING_STATUS: Readonly<Record<InvitationAnswer, string>> = {
  accepted: "będzie",
  tentative: "może będzie",
  declined: "nie będzie",
};

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/;

/**
 * Czyta datę zaproszenia. Zapis bez strefy (`2026-12-29` albo `2026-12-29T10:00:00`) zawsze traktuje jako czas lokalny
 * urządzenia, nigdy jako UTC (`new Date("2026-12-29")` w JS oznacza północ UTC).
 */
export function parseInvitationDate(value: string): Date | null {
  const dateOnly = DATE_ONLY.exec(value);
  if (dateOnly) {
    const date = new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const local = LOCAL_DATETIME.exec(value);
  if (local) {
    const date = new Date(
      Number(local[1]),
      Number(local[2]) - 1,
      Number(local[3]),
      Number(local[4]),
      Number(local[5]),
      Number(local[6]),
    );
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

const sameLocalDay = (a: Date, b: Date): boolean =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** Mały listek kalendarza obok tytułu: skrót miesiąca wielkimi literami (np. „GRU”) i numer dnia. */
export function invitationLeaf(start: string): { month: string; day: string } | null {
  const date = parseInvitationDate(start);
  if (!date) return null;
  const month = new Intl.DateTimeFormat("pl-PL", { month: "short" }).format(date).replace(/\.$/, "").toUpperCase();
  return { month, day: String(date.getDate()) };
}

/** Krótki nagłówek nad tytułem spotkania. */
export function invitationHeading(invitation: Invitation): string {
  switch (invitation.type) {
    case "cancel":
      return "Spotkanie odwołane";
    case "event":
      return "Spotkanie";
    case "request":
      return invitation.updated ? "Zmiana spotkania" : "Zaproszenie na spotkanie";
    case "reply": {
      const responder = invitation.attendees[0];
      const status = responder?.status ?? invitation.answer;
      const name = responder ? displayName(responder) : "Uczestnik";
      return status ? `${name}: ${REPLY_HEADING_STATUS[status]}` : `${name}: odpowiedź na zaproszenie`;
    }
  }
}

/**
 * Zakres czasu spotkania w strefie urządzenia, np. „wtorek, 29 grudnia 2026, 10:00–11:00”
 * albo „29–31 grudnia 2026, cały dzień”.
 */
export function invitationTime(invitation: Invitation): string {
  const start = parseInvitationDate(invitation.start);
  if (!start) return invitation.start;
  const end = invitation.end ? parseInvitationDate(invitation.end) : null;

  const fullDay = new Intl.DateTimeFormat("pl-PL", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const dayMonthYear = new Intl.DateTimeFormat("pl-PL", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const dayMonth = new Intl.DateTimeFormat("pl-PL", {
    day: "numeric",
    month: "long",
  });
  const clock = new Intl.DateTimeFormat("pl-PL", { hour: "2-digit", minute: "2-digit" });

  if (invitation.allDay) {
    if (!end || sameLocalDay(start, end)) return `${fullDay.format(start)}, cały dzień`;
    if (start.getFullYear() === end.getFullYear() && start.getMonth() === end.getMonth()) {
      return `${start.getDate()}–${dayMonthYear.format(end)}, cały dzień`;
    }
    if (start.getFullYear() === end.getFullYear()) {
      return `${dayMonth.format(start)}–${dayMonthYear.format(end)}, cały dzień`;
    }
    return `${dayMonthYear.format(start)}–${dayMonthYear.format(end)}, cały dzień`;
  }

  if (!end) return `${fullDay.format(start)}, ${clock.format(start)}`;
  if (sameLocalDay(start, end)) return `${fullDay.format(start)}, ${clock.format(start)}–${clock.format(end)}`;
  return `${dayMonthYear.format(start)}, ${clock.format(start)}–${dayMonthYear.format(end)}, ${clock.format(end)}`;
}

/** Etykieta powtarzania spotkania, np. „codziennie”, „co 2 tygodnie”, „co 3 miesiące”. */
export function repeatLabel(repeats: Invitation["repeats"]): string | null {
  if (!repeats) return null;
  const { every, interval } = repeats;
  if (interval === 1) {
    switch (every) {
      case "day":
        return "codziennie";
      case "week":
        return "co tydzień";
      case "month":
        return "co miesiąc";
      case "year":
        return "co rok";
    }
  }
  switch (every) {
    case "day":
      return `co ${interval} ${polishPlural(interval, "dzień", "dni", "dni")}`;
    case "week":
      return `co ${interval} ${polishPlural(interval, "tydzień", "tygodnie", "tygodni")}`;
    case "month":
      return `co ${interval} ${polishPlural(interval, "miesiąc", "miesiące", "miesięcy")}`;
    case "year":
      return `co ${interval} ${polishPlural(interval, "rok", "lata", "lat")}`;
  }
}

/** Czy spotkanie już się zakończyło. Spotkania cykliczne nie kończą się tutaj nigdy. */
export function isInvitationOver(invitation: Invitation, now = new Date()): boolean {
  if (invitation.repeats) return false;
  const end = parseInvitationDate(invitation.end ?? invitation.start);
  if (!end) return false;
  if (invitation.allDay) {
    const dayAfter = new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1);
    return dayAfter.getTime() <= now.getTime();
  }
  return end.getTime() <= now.getTime();
}

/** Podsumowanie uczestników, np. „3 osoby: 1 będzie, 1 może, 1 bez odpowiedzi” albo „3 osoby”. */
export function attendeesSummary(invitation: Invitation): string | null {
  const total = invitation.attendeeCount;
  if (total <= 0) return null;
  const header = `${total} ${polishPlural(total, "osoba", "osoby", "osób")}`;

  let accepted = 0;
  let tentative = 0;
  let declined = 0;
  let unanswered = 0;
  for (const person of invitation.attendees) {
    if (person.status === "accepted") accepted += 1;
    else if (person.status === "tentative") tentative += 1;
    else if (person.status === "declined") declined += 1;
    else unanswered += 1;
  }
  // Z uciętej listy nie wiadomo, co odpowiedziała reszta osób
  if (accepted + tentative + declined === 0 || total > invitation.attendees.length) return header;

  const groups: string[] = [];
  if (accepted > 0) groups.push(`${accepted} będzie`);
  if (tentative > 0) groups.push(`${tentative} może`);
  if (declined > 0) groups.push(`${declined} nie będzie`);
  if (unanswered > 0) groups.push(`${unanswered} bez odpowiedzi`);
  return `${header}: ${groups.join(", ")}`;
}

/** Dlaczego na zaproszenie nie da się odpowiedzieć przyciskiem, albo `null`. */
export function invitationNote(invitation: Invitation, now = new Date()): string | null {
  if (invitation.type === "cancel" || invitation.type === "reply") return null;
  if (isInvitationOver(invitation, now)) return "To spotkanie już się odbyło.";
  if (invitation.type === "event" || invitation.canAnswer || invitation.organizer?.self) return null;
  if (!invitation.organizer) return "Zaproszenie nie ma adresu organizatora, więc nie ma komu odpowiedzieć.";
  if (!invitation.attendees.some((person) => person.self)) {
    return "Zaproszenie przyszło na inny adres. Odpowiedz zwykłą wiadomością.";
  }
  return "Nie odpowiesz na to zaproszenie, bo jest w spamie albo ktoś podszywa się pod nadawcę.";
}

/** Ta sama wiadomość z zapisaną odpowiedzią tej osoby, więc karta pokazuje ją od razu po wysłaniu. */
export function withInvitationAnswer(message: Message, answer: InvitationAnswer): Message {
  const { invitation } = message;
  if (!invitation) return message;
  const attendees = invitation.attendees.map((person) => (person.self ? { ...person, status: answer } : person));
  return { ...message, invitation: { ...invitation, answer, attendees } };
}

/** Krótka nazwa hosta linku do spotkania online. */
export function invitationLinkHost(link: string): string | null {
  try {
    return new URL(link).hostname || null;
  } catch {
    return null;
  }
}

/** Napis „i jeszcze N osób” dla uciętej listy uczestników. */
export const moreAttendeesLabel = (count: number): string =>
  `i jeszcze ${count} ${polishPlural(count, "osoba", "osoby", "osób")}`;
