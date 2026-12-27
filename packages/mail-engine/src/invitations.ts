/**
 * Zaproszenia na spotkania z plików kalendarza (iMIP, RFC 6047 i RFC 5546).
 *
 * Plik pochodzi od obcej osoby. `ical.js` tylko czyta i zapisuje format, a strefy z `VTIMEZONE` liczymy sami
 * (`zoneOffsetMs`), bo jego rozwijanie reguł spreparowanego pliku potrafi zająć serwer na dziesiątki sekund.
 * Dlatego nie używaj tu `ICAL.Timezone`, `ICAL.Event`, `toJSDate` ani `ICAL.TimezoneService`.
 */
import { isValidEmail, type Invitation, type InvitationAnswer, type InvitationAttendee } from "@aven/contracts";
import ICAL from "ical.js";
import { isIP } from "node:net";
import { isSpoofed } from "./details.js";
import { MailError } from "./errors.js";
import type { HostPolicy } from "./hosts.js";
import { withImap } from "./imap.js";
import { sendMessage } from "./smtp.js";
import { parseMessage } from "./text.js";
import type { MailboxConfig } from "./types.js";
import { isJunk } from "./unsubscribe.js";

/** Pliki kalendarza większe niż 256 KB pomijamy, żeby chronić pamięć i procesor. */
export const MAX_CALENDAR_BYTES = 256 * 1024;

/** Słowa kluczowe IMAP pamiętające odpowiedź na zaproszenie między urządzeniami. */
export const INVITATION_FLAGS: Readonly<Record<InvitationAnswer, string>> = {
  accepted: "$AvenAccepted",
  tentative: "$AvenTentative",
  declined: "$AvenDeclined",
};

const MAX_VEVENTS = 100;
const MAX_ATTENDEES = 50;
const MAX_TEXT = 500;
const MAX_NAME = 200;
const MAX_LINK_LENGTH = 2048;
const MAX_DESCRIPTION_URLS = 50;
const MIN_YEAR = 1970;
const MAX_YEAR = 2200;
const MAX_OFFSET_MS = 18 * 3_600_000;
const MAX_DURATION_WEEKS = 100_000;
const MAX_DURATION_DAYS = 100_000;
const DAY_MS = 86_400_000;

const ALLOWED_METHODS: Readonly<Record<string, Invitation["type"]>> = {
  REQUEST: "request",
  CANCEL: "cancel",
  REPLY: "reply",
  PUBLISH: "event",
};

const ALLOWED_FREQS: Readonly<Record<string, NonNullable<Invitation["repeats"]>["every"]>> = {
  DAILY: "day",
  WEEKLY: "week",
  MONTHLY: "month",
  YEARLY: "year",
};

const ZONE_RULE_KEYS = new Set(["freq", "interval", "until", "count", "wkst", "bymonth", "byday", "bymonthday"]);
const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

const EXACT_MEETING_HOSTS = new Set([
  "meet.google.com",
  "teams.microsoft.com",
  "teams.live.com",
  "zoom.us",
  "whereby.com",
  "meet.jit.si",
]);

const CONTROL_OR_BREAK = /[\p{Cc}\r\n]+/gu;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(Z)?$/i;
const DURATION_PATTERN = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i;
const HTTPS_URL_PATTERN = /https:\/\/[^\s<>"'()]+/gi;

export interface CalendarPart {
  content: Buffer;
  contentType: string;
  filename?: string;
  size?: number;
}

export interface InvitationContext {
  ownEmail: string;
  flags?: ReadonlySet<string>;
  junk: boolean;
  spoofed: boolean;
}

interface RawDateTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  isDate: boolean;
  isUtc: boolean;
  tzid: string | null;
}

export type ResolvedDateTime =
  | { kind: "date"; year: number; month: number; day: number; dayMs: number; value: string }
  | { kind: "moment"; ms: number; value: string }
  | {
      kind: "floating";
      year: number;
      month: number;
      day: number;
      hour: number;
      minute: number;
      second: number;
      wallMs: number;
      value: string;
    };

export interface ParsedInvitation {
  part: CalendarPart;
  invitation: Invitation;
  uid: string;
  sequence: number | null;
  recurrenceId: ResolvedDateTime | null;
  rawStart: ResolvedDateTime;
  rawEnd: ResolvedDateTime | null;
  selfAddress: string | null;
  selfCn: string | null;
}

const pad2 = (n: number): string => String(n).padStart(2, "0");
const pad4 = (n: number): string => String(n).padStart(4, "0");
const formatDate = (y: number, m: number, d: number): string => `${pad4(y)}-${pad2(m)}-${pad2(d)}`;
const formatFloating = (y: number, m: number, d: number, h: number, min: number, s: number): string =>
  `${formatDate(y, m, d)}T${pad2(h)}:${pad2(min)}:${pad2(s)}`;

function cleanText(raw: unknown, maxLength = MAX_TEXT): string {
  if (typeof raw !== "string") return "";
  return raw.replace(CONTROL_OR_BREAK, " ").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

const baseMimeType = (contentType: string): string => contentType.split(";", 1)[0]!.trim().toLowerCase();

/** Wybiera część wiadomości z kalendarzem (do 256 KB): `text/calendar`, potem `application/ics`, potem `.ics`. */
export function pickCalendarPart<T extends CalendarPart>(parts: readonly T[]): T | undefined {
  const withinLimit = (part: T): boolean =>
    part.content.length <= MAX_CALENDAR_BYTES && (part.size === undefined || part.size <= MAX_CALENDAR_BYTES);
  return (
    parts.find((part) => withinLimit(part) && baseMimeType(part.contentType) === "text/calendar") ??
    parts.find((part) => withinLimit(part) && baseMimeType(part.contentType) === "application/ics") ??
    parts.find((part) => withinLimit(part) && (part.filename ?? "").trim().toLowerCase().endsWith(".ics"))
  );
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day;
}

function readRawDateTime(prop: ICAL.Property | null): RawDateTime | null {
  if (!prop) return null;
  const json = prop.toJSON() as [string, Record<string, unknown>, string, unknown];
  const params = json[1] ?? {};
  const value = json[3];
  if (typeof value !== "string") return null;

  const tzidRaw = params.tzid;
  const tzid = typeof tzidRaw === "string" && tzidRaw.trim() ? tzidRaw.trim() : null;

  const dateMatch = DATE_PATTERN.exec(value);
  if (dateMatch) {
    const year = Number(dateMatch[1]);
    const month = Number(dateMatch[2]);
    const day = Number(dateMatch[3]);
    if (year < MIN_YEAR || year > MAX_YEAR || !isValidCalendarDate(year, month, day)) return null;
    return { year, month, day, hour: 0, minute: 0, second: 0, isDate: true, isUtc: false, tzid: null };
  }

  const dtMatch = DATETIME_PATTERN.exec(value);
  if (!dtMatch) return null;
  const year = Number(dtMatch[1]);
  const month = Number(dtMatch[2]);
  const day = Number(dtMatch[3]);
  const hour = Number(dtMatch[4]);
  const minute = Number(dtMatch[5]);
  const second = Number(dtMatch[6]);
  const isUtc = Boolean(dtMatch[7]);
  if (year < MIN_YEAR || year > MAX_YEAR || !isValidCalendarDate(year, month, day)) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;
  return { year, month, day, hour, minute, second, isDate: false, isUtc, tzid: isUtc ? null : tzid };
}

function wallClockInZone(formatter: Intl.DateTimeFormat, utcMs: number): number {
  const parts = formatter.formatToParts(new Date(utcMs));
  let y = 0;
  let m = 0;
  let d = 0;
  let h = 0;
  let min = 0;
  let s = 0;
  for (const part of parts) {
    if (part.type === "year") y = Number(part.value);
    else if (part.type === "month") m = Number(part.value);
    else if (part.type === "day") d = Number(part.value);
    else if (part.type === "hour") h = Number(part.value) % 24;
    else if (part.type === "minute") min = Number(part.value);
    else if (part.type === "second") s = Number(part.value);
  }
  return Date.UTC(y, m - 1, d, h, min, s);
}

/**
 * Liczy chwilę UTC dla czasu lokalnego w strefie IANA bez użycia `VTIMEZONE` i `ical.js`.
 */
function resolveIanaTime(wallMs: number, tzid: string, cache: Map<string, Intl.DateTimeFormat | null>): number | null {
  let formatter = cache.get(tzid);
  if (formatter === undefined) {
    try {
      formatter = new Intl.DateTimeFormat("en-US", {
        timeZone: tzid,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      });
    } catch {
      formatter = null;
    }
    cache.set(tzid, formatter);
  }
  if (!formatter) return null;

  const zone = formatter;
  const offsetAt = (utcMs: number): number => wallClockInZone(zone, utcMs) - utcMs;
  // Zmiana czasu wypada najwyżej raz między tymi dniami. Godzina, która jest dwa razy, oznacza pierwszą z nich
  // (RFC 5545), a godziny, której nie ma, szukamy przesunięciem sprzed zmiany.
  const before = wallMs - offsetAt(wallMs - DAY_MS);
  const after = wallMs - offsetAt(wallMs + DAY_MS);
  return wallClockInZone(zone, before) !== wallMs && wallClockInZone(zone, after) === wallMs ? after : before;
}

/** Moment zapisany w pliku jako czas lokalny, bez strefy. */
function readWallMs(value: unknown): number | null {
  const [, year, month, day, hour = "0", minute = "0", second = "0"] =
    /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2}))?/.exec(typeof value === "string" ? value : "") ?? [];
  if (!year || !isValidCalendarDate(Number(year), Number(month), Number(day))) return null;
  return Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
}

function readOffsetMs(value: unknown): number | null {
  const [, sign, hours, minutes, seconds = "0"] =
    /^([+-])(\d{2}):?(\d{2})(?::?(\d{2}))?$/.exec(typeof value === "string" ? value : "") ?? [];
  if (!sign) return null;
  const total = (Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds)) * 1000;
  return total > MAX_OFFSET_MS ? null : sign === "-" ? -total : total;
}

/** Coroczna zmiana czasu, np. ostatnia niedziela marca (`BYMONTH=3;BYDAY=-1SU`). */
interface ZoneRule {
  interval: number;
  count: number;
  untilMs: number;
  month: number;
  weekday: number | null;
  nth: number | null;
  monthDays: number[] | null;
}

/** Zmiana czasu z `STANDARD` albo `DAYLIGHT`: kiedy następuje i z jakiego przesunięcia na jakie. */
interface ZoneChange {
  startMs: number;
  fromMs: number;
  toMs: number;
  extraMs: number[];
  rule: ZoneRule | null;
}

const rawValues = (component: ICAL.Component, name: string): unknown[] =>
  component.getAllProperties(name).flatMap((property) => (property.toJSON() as unknown[]).slice(3));

const wholeNumber = (value: unknown, fallback: number): number => (value === undefined ? fallback : Number(value));

/** `undefined`, gdy reguła jest inna niż jedna zmiana czasu w roku: takiej strefie nie ufamy. */
function readZoneRule(raw: unknown, startMs: number, fromMs: number): ZoneRule | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const rule = raw as Record<string, unknown>;
  if (Object.keys(rule).some((key) => !ZONE_RULE_KEYS.has(key.toLowerCase()))) return undefined;
  if (typeof rule.freq !== "string" || rule.freq.toUpperCase() !== "YEARLY") return undefined;

  const interval = wholeNumber(rule.interval, 1);
  const count = wholeNumber(rule.count, Infinity);
  if (!(interval >= 1) || !(count >= 1)) return undefined;

  let untilMs = Infinity;
  if (rule.until !== undefined) {
    const until = readWallMs(rule.until);
    if (until === null || typeof rule.until !== "string") return undefined;
    // `UNTIL` jest w UTC, a sama data obejmuje cały dzień
    untilMs = rule.until.endsWith("Z") ? until + fromMs : rule.until.includes("T") ? until : until + DAY_MS - 1;
  }

  const months = [rule.bymonth ?? new Date(startMs).getUTCMonth() + 1].flat().map(Number);
  const days = [rule.byday ?? []].flat();
  const monthDays = [rule.bymonthday ?? []].flat().map(Number);
  const [month] = months;
  if (months.length !== 1 || !month || month > 12 || days.length > 1) return undefined;
  if (!days.length) {
    return {
      interval,
      count,
      untilMs,
      month,
      weekday: null,
      nth: null,
      monthDays: monthDays.length ? monthDays : [new Date(startMs).getUTCDate()],
    };
  }
  const [, nth, weekday] = /^([+-]?\d)?(SU|MO|TU|WE|TH|FR|SA)$/i.exec(String(days[0])) ?? [];
  // Sam dzień tygodnia to każda niedziela miesiąca, a nie jedna zmiana czasu
  if (!weekday || (!nth && !monthDays.length)) return undefined;
  return {
    interval,
    count,
    untilMs,
    month,
    weekday: WEEKDAYS.indexOf(weekday.toUpperCase()),
    nth: nth ? Number(nth) : null,
    monthDays: monthDays.length ? monthDays : null,
  };
}

function readZoneChanges(zone: ICAL.Component): ZoneChange[] | null {
  const changes: ZoneChange[] = [];
  for (const part of zone.getAllSubcomponents()) {
    if (part.name !== "standard" && part.name !== "daylight") return null;
    const startMs = readWallMs(rawValues(part, "dtstart")[0]);
    const fromMs = readOffsetMs(rawValues(part, "tzoffsetfrom")[0]);
    const toMs = readOffsetMs(rawValues(part, "tzoffsetto")[0]);
    if (startMs === null || fromMs === null || toMs === null) return null;
    const rules = rawValues(part, "rrule");
    const rule = rules.length ? readZoneRule(rules[0], startMs, fromMs) : null;
    if (rules.length > 1 || rule === undefined) return null;
    const extraMs = rawValues(part, "rdate").map(readWallMs);
    if (extraMs.includes(null)) return null;
    changes.push({ startMs, fromMs, toMs, extraMs: extraMs.filter((at) => at !== null), rule });
  }
  return changes.length ? changes : null;
}

/** Ostatnia zmiana według reguły, nie później niż `wallMs`. Sprawdza tylko dwa ostatnie lata, w których reguła działa. */
function lastByRule({ startMs, rule }: ZoneChange, wallMs: number): number {
  if (!rule) return -Infinity;
  const limit = Math.min(wallMs, rule.untilMs);
  if (limit < startMs) return -Infinity;
  const startYear = new Date(startMs).getUTCFullYear();
  const step = Math.min(Math.floor((new Date(limit).getUTCFullYear() - startYear) / rule.interval), rule.count - 1);
  let last = -Infinity;
  for (const nth of [step - 1, step]) {
    if (nth < 0) continue;
    const year = startYear + nth * rule.interval;
    const length = new Date(Date.UTC(year, rule.month, 0)).getUTCDate();
    for (let day = 1; day <= length; day++) {
      const dayMs = Date.UTC(year, rule.month - 1, day);
      if (rule.weekday !== null && new Date(dayMs).getUTCDay() !== rule.weekday) continue;
      if (rule.nth !== null && rule.nth !== Math.ceil(day / 7) && rule.nth !== -Math.ceil((length - day + 1) / 7)) {
        continue;
      }
      if (rule.monthDays && !rule.monthDays.includes(day) && !rule.monthDays.includes(day - length - 1)) continue;
      const at = dayMs + (((startMs % DAY_MS) + DAY_MS) % DAY_MS);
      if (at >= startMs && at <= limit) last = Math.max(last, at);
    }
  }
  return last;
}

/**
 * Przesunięcie strefy z pliku dla czasu lokalnego. Liczymy je sami, bo `ical.js` rozwija wszystkie zmiany czasu
 * od początku strefy (Outlook podaje rok 1601), a spreparowany plik potrafi tak zająć serwer na kilkanaście sekund.
 */
function zoneOffsetMs(changes: readonly ZoneChange[], wallMs: number): number {
  let current: ZoneChange | null = null;
  let currentAt = -Infinity;
  for (const change of changes) {
    let at = lastByRule(change, wallMs);
    for (const once of [change.startMs, ...change.extraMs]) if (once <= wallMs && once > at) at = once;
    if (at > currentAt) {
      current = change;
      currentAt = at;
    }
  }
  if (!current) return changes.reduce((first, change) => (change.startMs < first.startMs ? change : first)).fromMs;
  // Godzina, której nie ma przy zmianie czasu na letni, przesuwa się do przodu
  return wallMs < currentAt + current.toMs - current.fromMs ? current.fromMs : current.toMs;
}

interface TimezoneContext {
  ianaCache: Map<string, Intl.DateTimeFormat | null>;
  zones: Map<string, ICAL.Component>;
}

function buildTimezoneContext(calendar: ICAL.Component): TimezoneContext {
  const zones = new Map<string, ICAL.Component>();
  for (const zone of calendar.getAllSubcomponents("vtimezone")) {
    const tzid = zone.getFirstPropertyValue("tzid");
    if (typeof tzid === "string" && !zones.has(tzid.trim())) zones.set(tzid.trim(), zone);
  }
  return { ianaCache: new Map(), zones };
}

/** Czas w strefie opisanej w pliku (`VTIMEZONE`), np. „Central European Standard Time” z Outlooka. */
function resolveVTimezoneTime(wallMs: number, tzid: string, { zones }: TimezoneContext): number | null {
  const zone = zones.get(tzid);
  const changes = zone ? readZoneChanges(zone) : null;
  return changes ? wallMs - zoneOffsetMs(changes, wallMs) : null;
}

function resolveDateTime(raw: RawDateTime, ctx: TimezoneContext): ResolvedDateTime {
  if (raw.isDate) {
    return {
      kind: "date",
      year: raw.year,
      month: raw.month,
      day: raw.day,
      dayMs: Date.UTC(raw.year, raw.month - 1, raw.day),
      value: formatDate(raw.year, raw.month, raw.day),
    };
  }
  const wallMs = Date.UTC(raw.year, raw.month - 1, raw.day, raw.hour, raw.minute, raw.second);
  if (raw.isUtc) {
    return { kind: "moment", ms: wallMs, value: new Date(wallMs).toISOString() };
  }
  if (raw.tzid) {
    const ianaMs = resolveIanaTime(wallMs, raw.tzid, ctx.ianaCache);
    if (ianaMs !== null) {
      return { kind: "moment", ms: ianaMs, value: new Date(ianaMs).toISOString() };
    }
    const vtzMs = resolveVTimezoneTime(wallMs, raw.tzid, ctx);
    if (vtzMs !== null) {
      return { kind: "moment", ms: vtzMs, value: new Date(vtzMs).toISOString() };
    }
  }
  return {
    kind: "floating",
    year: raw.year,
    month: raw.month,
    day: raw.day,
    hour: raw.hour,
    minute: raw.minute,
    second: raw.second,
    wallMs,
    value: formatFloating(raw.year, raw.month, raw.day, raw.hour, raw.minute, raw.second),
  };
}

function parseDurationMs(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = DURATION_PATTERN.exec(value.trim());
  if (!match) return null;
  const [, sign, wStr, dStr, hStr, mStr, sStr] = match;
  if (sign === "-") return null;
  if (!wStr && !dStr && !hStr && !mStr && !sStr) return null;
  const weeks = wStr ? Number(wStr) : 0;
  const days = dStr ? Number(dStr) : 0;
  const hours = hStr ? Number(hStr) : 0;
  const minutes = mStr ? Number(mStr) : 0;
  const seconds = sStr ? Number(sStr) : 0;
  if (weeks > MAX_DURATION_WEEKS || days > MAX_DURATION_DAYS) return null;
  const total = (((weeks * 7 + days) * 24 + hours) * 60 + minutes) * 60 + seconds;
  return total > 0 ? total * 1000 : null;
}

function resolvedFromMs(start: ResolvedDateTime, endMs: number): ResolvedDateTime | null {
  const date = new Date(endMs);
  const year = date.getUTCFullYear();
  if (!Number.isFinite(endMs) || year < MIN_YEAR || year > MAX_YEAR) return null;
  if (start.kind === "date") {
    const dayMs = Date.UTC(year, date.getUTCMonth(), date.getUTCDate());
    return {
      kind: "date",
      year,
      month: date.getUTCMonth() + 1,
      day: date.getUTCDate(),
      dayMs,
      value: formatDate(year, date.getUTCMonth() + 1, date.getUTCDate()),
    };
  }
  if (start.kind === "moment") {
    return { kind: "moment", ms: endMs, value: date.toISOString() };
  }
  return {
    kind: "floating",
    year,
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hour: date.getUTCHours(),
    minute: date.getUTCMinutes(),
    second: date.getUTCSeconds(),
    wallMs: endMs,
    value: formatFloating(
      year,
      date.getUTCMonth() + 1,
      date.getUTCDate(),
      date.getUTCHours(),
      date.getUTCMinutes(),
      date.getUTCSeconds(),
    ),
  };
}

function resolveEnd(event: ICAL.Component, start: ResolvedDateTime, tzCtx: TimezoneContext): ResolvedDateTime | null {
  const dtendRaw = readRawDateTime(event.getFirstProperty("dtend"));
  if (dtendRaw) {
    const end = resolveDateTime(dtendRaw, tzCtx);
    if (start.kind === "date" && end.kind === "date") return end.dayMs > start.dayMs ? end : null;
    if (start.kind === "moment" && end.kind === "moment") return end.ms > start.ms ? end : null;
    if (start.kind === "floating" && end.kind === "floating") return end.wallMs > start.wallMs ? end : null;
    return null;
  }
  const durationProp = event.getFirstProperty("duration");
  if (!durationProp) return null;
  const durationRaw = (durationProp.toJSON() as [string, Record<string, unknown>, string, unknown])[3];
  const durationMs = parseDurationMs(durationRaw);
  if (!durationMs) return null;
  if (start.kind === "date") {
    const wholeDays = Math.floor(durationMs / DAY_MS);
    return wholeDays > 0 ? resolvedFromMs(start, start.dayMs + wholeDays * DAY_MS) : null;
  }
  const baseMs = start.kind === "moment" ? start.ms : start.wallMs;
  return resolvedFromMs(start, baseMs + durationMs);
}

function parseRepeats(event: ICAL.Component): Invitation["repeats"] {
  const rruleProp = event.getFirstProperty("rrule");
  if (!rruleProp) return null;
  const raw = (rruleProp.toJSON() as [string, Record<string, unknown>, string, unknown])[3];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rule = raw as Record<string, unknown>;
  const every = typeof rule.freq === "string" ? ALLOWED_FREQS[rule.freq.toUpperCase()] : undefined;
  if (!every) return null;
  const intervalRaw = rule.interval === undefined ? 1 : Number(rule.interval);
  const interval = Number.isInteger(intervalRaw) && intervalRaw >= 1 ? intervalRaw : 1;
  return { every, interval };
}

function parseAddressProperty(
  prop: ICAL.Property,
): { address: string; name: string | null; params: Record<string, unknown> } | null {
  const json = prop.toJSON() as [string, Record<string, unknown>, string, unknown];
  const params = json[1] ?? {};
  const value = typeof json[3] === "string" ? json[3].trim() : "";
  let address = "";
  if (/^mailto:/i.test(value)) {
    address = value.slice(7).trim();
  } else if (typeof params.email === "string") {
    address = params.email.trim();
  }
  if (!address || address.length > 254 || !address.includes("@") || !isValidEmail(address)) return null;
  const name = cleanText(params.cn, MAX_NAME) || null;
  return { address, name, params };
}

function parsePartstat(raw: unknown): InvitationAnswer | null {
  if (typeof raw !== "string") return null;
  switch (raw.trim().toUpperCase()) {
    case "ACCEPTED":
      return "accepted";
    case "TENTATIVE":
      return "tentative";
    case "DECLINED":
      return "declined";
    default:
      return null;
  }
}

function isAllowedMeetingHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (!host || isIP(host.replace(/^\[|\]$/g, ""))) return false;
  if (EXACT_MEETING_HOSTS.has(host)) return true;
  return host.endsWith(".zoom.us") || host.endsWith(".webex.com");
}

function parseMeetingLink(candidate: string): string | null {
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.length > MAX_LINK_LENGTH || !URL.canParse(trimmed)) return null;
  const url = new URL(trimmed);
  if (url.protocol !== "https:" || url.username || url.password || url.port !== "") return null;
  if (!isAllowedMeetingHost(url.hostname)) return null;
  return url.href;
}

function findMeetingLinkInText(text: string): string | null {
  const matches = text.match(HTTPS_URL_PATTERN);
  if (!matches) return null;
  for (const raw of matches.slice(0, MAX_DESCRIPTION_URLS)) {
    const cleaned = raw.replace(/[.,;:!?]+$/, "");
    const link = parseMeetingLink(cleaned);
    if (link) return link;
  }
  return null;
}

function findMeetingLink(event: ICAL.Component, rawLocation: string): string | null {
  for (const propName of ["x-google-conference", "x-microsoft-skypeteamsmeetingurl"]) {
    const value = event.getFirstPropertyValue(propName);
    if (typeof value === "string") {
      const link = parseMeetingLink(value);
      if (link) return link;
    }
  }
  if (rawLocation) {
    const direct = parseMeetingLink(rawLocation) ?? findMeetingLinkInText(rawLocation);
    if (direct) return direct;
  }
  const description = event.getFirstPropertyValue("description");
  if (typeof description === "string") {
    return findMeetingLinkInText(description);
  }
  return null;
}

function answerFromFlags(flags: ReadonlySet<string> | undefined): InvitationAnswer | null {
  if (!flags) return null;
  if (flags.has(INVITATION_FLAGS.accepted)) return "accepted";
  if (flags.has(INVITATION_FLAGS.tentative)) return "tentative";
  if (flags.has(INVITATION_FLAGS.declined)) return "declined";
  return null;
}

/**
 * Parsuje zaproszenie z części wiadomości i zachowuje surowe daty potrzebne do zbudowania odpowiedzi `REPLY`.
 * Błędny, za duży albo złośliwy plik daje `undefined`, bez wyjątków i bez logowania treści.
 */
export function parseInvitation(
  parts: readonly CalendarPart[],
  context: InvitationContext,
): ParsedInvitation | undefined {
  const part = pickCalendarPart(parts);
  if (!part) return undefined;

  try {
    const text = new TextDecoder("utf-8").decode(part.content).replace(/^\ufeff/, "");
    const jcal = ICAL.parse(text) as unknown;
    if (!Array.isArray(jcal) || jcal[0] !== "vcalendar") return undefined;

    const calendar = new ICAL.Component(jcal);
    const methodRaw = calendar.getFirstPropertyValue("method");
    const method = typeof methodRaw === "string" && methodRaw.trim() ? methodRaw.trim().toUpperCase() : "PUBLISH";
    const type = ALLOWED_METHODS[method];
    if (!type) return undefined;

    const vevents = calendar.getAllSubcomponents("vevent").slice(0, MAX_VEVENTS);
    if (vevents.length === 0) return undefined;

    const readUid = (event: ICAL.Component): string => {
      const value = event.getFirstPropertyValue("uid");
      return typeof value === "string" ? value.replace(CONTROL_OR_BREAK, "").trim() : "";
    };

    if (type === "event") {
      const firstUid = readUid(vevents[0]!);
      if (!firstUid || vevents.some((event) => readUid(event) !== firstUid)) return undefined;
    }

    const chosen = vevents.find((event) => !event.getFirstProperty("recurrence-id")) ?? vevents[0]!;
    const uid = readUid(chosen);
    if (!uid) return undefined;

    const rawDtStart = readRawDateTime(chosen.getFirstProperty("dtstart"));
    if (!rawDtStart) return undefined;

    const tzCtx = buildTimezoneContext(calendar);
    const rawStart = resolveDateTime(rawDtStart, tzCtx);
    const rawEnd = resolveEnd(chosen, rawStart, tzCtx);
    const rawRecurrence = readRawDateTime(chosen.getFirstProperty("recurrence-id"));
    const recurrenceId = rawRecurrence ? resolveDateTime(rawRecurrence, tzCtx) : null;

    const allDay = rawStart.kind === "date";
    let end: string | null = null;
    if (rawEnd) {
      if (allDay && rawStart.kind === "date" && rawEnd.kind === "date") {
        const lastDayMs = rawEnd.dayMs - DAY_MS;
        if (lastDayMs > rawStart.dayMs) {
          const lastDay = new Date(lastDayMs);
          end = formatDate(lastDay.getUTCFullYear(), lastDay.getUTCMonth() + 1, lastDay.getUTCDate());
        }
      } else {
        end = rawEnd.value;
      }
    }

    const sequenceProp = chosen.getFirstProperty("sequence");
    const sequenceValue = sequenceProp ? Number(sequenceProp.getFirstValue()) : NaN;
    const sequence = Number.isInteger(sequenceValue) && sequenceValue >= 0 ? sequenceValue : null;

    const title = cleanText(chosen.getFirstPropertyValue("summary"), MAX_TEXT);
    const rawLocationVal = chosen.getFirstPropertyValue("location");
    const rawLocation = typeof rawLocationVal === "string" ? rawLocationVal : "";
    let location: string | null = cleanText(rawLocation, MAX_TEXT) || null;
    const foundLink = findMeetingLink(chosen, rawLocation);
    if (location && foundLink && parseMeetingLink(location) === foundLink) {
      location = null;
    }
    const link = context.junk || context.spoofed ? null : foundLink;

    const organizerProp = chosen.getFirstProperty("organizer");
    const parsedOrganizer = organizerProp ? parseAddressProperty(organizerProp) : null;
    const ownLower = context.ownEmail.trim().toLowerCase();
    const organizer: Invitation["organizer"] = parsedOrganizer
      ? {
          name: parsedOrganizer.name,
          address: parsedOrganizer.address,
          self: parsedOrganizer.address.toLowerCase() === ownLower,
        }
      : null;
    const seen = new Set<string>();
    const allAttendees: { entry: InvitationAttendee; rawAddress: string }[] = [];
    for (const prop of chosen.getAllProperties("attendee")) {
      const parsed = parseAddressProperty(prop);
      if (!parsed) continue;
      const cutype = typeof parsed.params.cutype === "string" ? parsed.params.cutype.trim().toUpperCase() : "";
      if (cutype === "ROOM" || cutype === "RESOURCE") continue;
      const lower = parsed.address.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      allAttendees.push({
        entry: {
          name: parsed.name,
          address: parsed.address,
          status: parsePartstat(parsed.params.partstat),
          self: Boolean(ownLower) && lower === ownLower,
        },
        rawAddress: parsed.address,
      });
    }

    const selfItem = allAttendees.find(({ entry }) => entry.self);
    // W pliku zostaje stan z chwili wysłania zaproszenia, a wysłaną stąd odpowiedź pamięta znacznik wiadomości
    const answer = answerFromFlags(context.flags) ?? selfItem?.entry.status ?? null;
    const ordered = [
      ...(selfItem ? [{ ...selfItem.entry, status: answer }] : []),
      ...allAttendees.filter(({ entry }) => !entry.self).map(({ entry }) => entry),
    ];
    const attendees = ordered.slice(0, MAX_ATTENDEES);
    const canAnswer =
      type === "request" &&
      Boolean(selfItem) &&
      organizer !== null &&
      !organizer.self &&
      !context.junk &&
      !context.spoofed;

    return {
      part,
      uid,
      sequence,
      recurrenceId,
      rawStart,
      rawEnd,
      selfAddress: selfItem?.rawAddress ?? null,
      selfCn: selfItem?.entry.name ?? null,
      invitation: {
        type,
        title,
        start: rawStart.value,
        end,
        allDay,
        location,
        repeats: parseRepeats(chosen),
        link,
        updated: type === "request" && (sequence ?? 0) > 0,
        organizer,
        attendees,
        attendeeCount: allAttendees.length,
        answer,
        canAnswer,
      },
    };
  } catch {
    return undefined;
  }
}

/** Odczytuje zaproszenie na spotkanie z załączników wiadomości (czysta funkcja dla silnika i testów). */
export function readInvitation(parts: readonly CalendarPart[], context: InvitationContext): Invitation | undefined {
  return parseInvitation(parts, context)?.invitation;
}

function toIcalTime(value: ResolvedDateTime): ICAL.Time {
  if (value.kind === "date") {
    return ICAL.Time.fromData({ year: value.year, month: value.month, day: value.day, isDate: true });
  }
  if (value.kind === "moment") {
    return ICAL.Time.fromJSDate(new Date(value.ms), true);
  }
  return ICAL.Time.fromData({
    year: value.year,
    month: value.month,
    day: value.day,
    hour: value.hour,
    minute: value.minute,
    second: value.second,
    isDate: false,
  });
}

function addDateProperty(event: ICAL.Component, name: string, value: ResolvedDateTime): void {
  const prop = new ICAL.Property(name);
  prop.setValue(toIcalTime(value));
  event.addProperty(prop);
}

/**
 * Buduje kalendarz odpowiedzi `METHOD:REPLY` (iMIP, RFC 5546) wyłącznie przez komponenty `ical.js`.
 * Zawiera tylko jednego uczestnika (odpowiadającą osobę) i nie kopiuje opisu ani innych zaproszonych osób.
 */
export function buildInvitationReply(
  parsed: ParsedInvitation,
  answer: InvitationAnswer,
  displayName?: string | null,
  now = new Date(),
): string {
  const { invitation } = parsed;
  if (!invitation.organizer || !parsed.selfAddress) {
    throw new MailError("VALIDATION_FAILED", "Brak organizatora albo uczestnika w zaproszeniu");
  }

  const vcal = new ICAL.Component(["vcalendar", [], []]);
  vcal.updatePropertyWithValue("version", "2.0");
  vcal.updatePropertyWithValue("prodid", "-//Monorise//AvenMail//PL");
  vcal.updatePropertyWithValue("method", "REPLY");

  const vevent = new ICAL.Component("vevent");
  vevent.updatePropertyWithValue("uid", parsed.uid);
  if (parsed.sequence !== null) vevent.updatePropertyWithValue("sequence", parsed.sequence);
  if (parsed.recurrenceId) addDateProperty(vevent, "recurrence-id", parsed.recurrenceId);
  vevent.updatePropertyWithValue("dtstamp", ICAL.Time.fromJSDate(now, true));
  addDateProperty(vevent, "dtstart", parsed.rawStart);
  if (parsed.rawEnd) addDateProperty(vevent, "dtend", parsed.rawEnd);
  if (invitation.title) vevent.updatePropertyWithValue("summary", cleanText(invitation.title, MAX_TEXT));

  const organizerProp = new ICAL.Property("organizer");
  organizerProp.setValue(`mailto:${invitation.organizer.address}`);
  const organizerName = cleanText(invitation.organizer.name, MAX_NAME);
  if (organizerName) organizerProp.setParameter("cn", organizerName);
  vevent.addProperty(organizerProp);

  const attendeeProp = new ICAL.Property("attendee");
  attendeeProp.setValue(`mailto:${parsed.selfAddress}`);
  const attendeeName = cleanText(parsed.selfCn || displayName, MAX_NAME);
  if (attendeeName) attendeeProp.setParameter("cn", attendeeName);
  attendeeProp.setParameter("partstat", answer.toUpperCase());
  vevent.addProperty(attendeeProp);

  vcal.addSubcomponent(vevent);
  return vcal.toString();
}

const REPLY_SUBJECT_PREFIX: Readonly<Record<InvitationAnswer, string>> = {
  accepted: "Zaakceptowano",
  tentative: "Wstępnie zaakceptowano",
  declined: "Odrzucono",
};

const REPLY_BODY_ANSWER: Readonly<Record<InvitationAnswer, string>> = {
  accepted: "będę",
  tentative: "może będę",
  declined: "nie będę",
};

/**
 * Odpowiada na zaproszenie (iMIP `REPLY`): ponownie czyta wiadomość z IMAP (nic o spotkaniu nie pochodzi z żądania),
 * wysyła odpowiedź SMTP wyłącznie do organizatora i ustawia słowo kluczowe `$Aven*` na wiadomości.
 */
export async function answerInvitation(
  config: MailboxConfig,
  policy: HostPolicy,
  { folder, uid, answer }: { folder: string; uid: number; answer: InvitationAnswer },
): Promise<{ messageId: string; raw: Buffer }> {
  const loaded = await withImap(config, policy, async (client) => {
    const lock = await client.getMailboxLock(folder, { readOnly: true });
    try {
      const message = await client.fetchOne(String(uid), { uid: true, flags: true, source: true }, { uid: true });
      if (!message || !message.source) throw new MailError("NOT_FOUND", `Nie ma wiadomości ${uid} w ${folder}`);
      const parsed = await parseMessage(message.source, { keepCidLinks: true });
      const rawHeaders = parsed.headerLines.map(({ line }) => line).join("\r\n");
      const found = parseInvitation(parsed.attachments, {
        ownEmail: config.email,
        flags: message.flags,
        junk: await isJunk(client, folder),
        spoofed: isSpoofed(rawHeaders, config.imap.host),
      });
      if (!found || !found.invitation.canAnswer || !found.invitation.organizer) {
        throw new MailError("VALIDATION_FAILED", "Na tę wiadomość nie można odpowiedzieć jako na zaproszenie");
      }
      const existingRefs = Array.isArray(parsed.references)
        ? parsed.references
        : parsed.references
          ? [parsed.references]
          : [];
      const references = [...new Set([...existingRefs, ...(parsed.messageId ? [parsed.messageId] : [])])];
      return { found, inReplyTo: parsed.messageId ?? undefined, references };
    } finally {
      lock.release();
    }
  });

  const { found, inReplyTo, references } = loaded;
  const { name, address } = found.invitation.organizer!;
  const replyIcs = buildInvitationReply(found, answer, config.displayName);
  const label = found.invitation.title || "spotkanie";
  const subject = `${REPLY_SUBJECT_PREFIX[answer]}: ${label}`;
  const text = `Odpowiedź na zaproszenie „${label}”: ${REPLY_BODY_ANSWER[answer]}.`;

  const sent = await sendMessage(config, policy, {
    to: [{ name, address }],
    cc: [],
    bcc: [],
    subject,
    text,
    inReplyTo,
    references: references.length ? references : undefined,
    icalEvent: { method: "REPLY", filename: "invite.ics", content: replyIcs },
  });

  // Część serwerów nie przyjmuje własnych flag IMAP: wysłana odpowiedź nie może przez to zamienić się w błąd
  const chosenFlag = INVITATION_FLAGS[answer];
  const otherFlags = Object.values(INVITATION_FLAGS).filter((flag) => flag !== chosenFlag);
  try {
    await withImap(config, policy, async (client) => {
      const lock = await client.getMailboxLock(folder);
      try {
        await client.messageFlagsAdd(String(uid), [chosenFlag], { uid: true });
        await client.messageFlagsRemove(String(uid), otherFlags, { uid: true });
      } finally {
        lock.release();
      }
    });
  } catch {
    // Celowo ignorowane: odpowiedź już wyszła
  }

  return sent;
}
