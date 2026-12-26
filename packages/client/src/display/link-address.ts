/**
 * Rozbiór adresów `http(s)` bez DOM i bez `URL`: ten z React Native potrafi gubić nazwę użytkownika, zapis IPv4
 * i punycode, a sprawdzanie linków musi dawać ten sam wynik w przeglądarce, na komputerze i w telefonie.
 */

const MAX_URL_LENGTH = 16_384;
const MAX_DNS_LABEL_LENGTH = 63;
const MAX_DNS_NAME_LENGTH = 253;

const FORBIDDEN_HOST_CHAR = /[\u0000-\u0020#/:<>?@[\\\]^|]/; // eslint-disable-line no-control-regex -- odrzucamy znaki niedozwolone w nazwie hosta
const ASCII_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
export const DIGITS = /^[0-9]+$/;
const HEX_PART = /^0x[0-9a-f]*$/i;
const OCTAL_PART = /^0[0-7]+$/;
export const SCHEME_PREFIX = /^(https?:)\/\//i;

/**
 * Najczęstsze końcówki, pod którymi rejestruje się osobne domeny (bez pełnej listy Public Suffix List). Pod końcówką
 * spoza zestawu dwie różne strony wyglądają na jedną, więc najgorszy skutek to brak ostrzeżenia, a nie fałszywy alarm.
 */
const SECOND_LEVEL_SUFFIXES = new Set(
  (
    "com.pl net.pl org.pl edu.pl gov.pl info.pl biz.pl mil.pl ngo.pl art.pl shop.pl sklep.pl media.pl waw.pl " +
    "warszawa.pl krakow.pl wroc.pl wroclaw.pl poznan.pl gda.pl gdansk.pl gdynia.pl sopot.pl lodz.pl katowice.pl " +
    "slask.pl szczecin.pl lublin.pl bialystok.pl bydgoszcz.pl torun.pl rzeszow.pl olsztyn.pl opole.pl kielce.pl " +
    "radom.pl czest.pl gliwice.pl bielsko.pl zgora.pl gorzow.pl koszalin.pl slupsk.pl tarnow.pl elblag.pl " +
    "kalisz.pl legnica.pl leszno.pl lomza.pl malopolska.pl mazowsze.pl mazury.pl podlasie.pl pomorze.pl pila.pl " +
    "plock.pl pulawy.pl rybnik.pl sanok.pl siedlce.pl suwalki.pl swinoujscie.pl tychy.pl ustka.pl walbrzych.pl " +
    "wloclawek.pl zakopane.pl co.uk org.uk ac.uk gov.uk me.uk net.uk com.au net.au org.au edu.au gov.au co.jp " +
    "or.jp ne.jp ac.jp go.jp com.br org.br net.br gov.br edu.br co.nz org.nz net.nz govt.nz ac.nz com.tr org.tr " +
    "net.tr gov.tr edu.tr com.ua org.ua net.ua gov.ua edu.ua kiev.ua kyiv.ua co.za org.za gov.za ac.za com.mx " +
    "org.mx gob.mx edu.mx co.in org.in net.in gov.in ac.in co.kr or.kr go.kr ac.kr com.cn com.tw com.hk com.sg " +
    "com.my com.ar com.co com.es co.il co.id co.th"
  ).split(" "),
);

// Stałe Punycode (RFC 3492).
const PUNY_BASE = 36;
const PUNY_TMIN = 1;
const PUNY_TMAX = 26;
const PUNY_SKEW = 38;
const PUNY_DAMP = 700;
const PUNY_INITIAL_BIAS = 72;
const PUNY_INITIAL_N = 128;
const MAX_UNICODE = 0x10ffff;
const MAX_INT = 0x7fffffff;

function adaptBias(delta: number, numPoints: number, firstTime: boolean): number {
  let d = firstTime ? Math.floor(delta / PUNY_DAMP) : delta >> 1;
  d += Math.floor(d / numPoints);
  let k = 0;
  while (d > ((PUNY_BASE - PUNY_TMIN) * PUNY_TMAX) >> 1) {
    d = Math.floor(d / (PUNY_BASE - PUNY_TMIN));
    k += PUNY_BASE;
  }
  return Math.floor(k + ((PUNY_BASE - PUNY_TMIN + 1) * d) / (d + PUNY_SKEW));
}

function decodeDigit(code: number): number {
  if (code >= 0x30 && code <= 0x39) return code - 0x30 + 26;
  if (code >= 0x41 && code <= 0x5a) return code - 0x41;
  if (code >= 0x61 && code <= 0x7a) return code - 0x61;
  return PUNY_BASE;
}

function encodeDigit(digit: number): number {
  return digit < 26 ? digit + 0x61 : digit - 26 + 0x30;
}

/** Dekoduje część po `xn--` zgodnie z RFC 3492, z limitem długości etykiety DNS. */
export function decodePunycode(encoded: string): string | null {
  if (!encoded || encoded.length > MAX_DNS_LABEL_LENGTH - 4) return null;
  const input = encoded.toLowerCase();
  const output: number[] = [];
  const basicEnd = input.lastIndexOf("-");
  if (basicEnd >= 0) {
    for (let i = 0; i < basicEnd; i += 1) {
      const code = input.charCodeAt(i);
      if (code >= 0x80) return null;
      output.push(code);
    }
  }

  let n = PUNY_INITIAL_N;
  let i = 0;
  let bias = PUNY_INITIAL_BIAS;
  let index = basicEnd >= 0 ? basicEnd + 1 : 0;
  const len = input.length;

  while (index < len) {
    const oldI = i;
    let weight = 1;
    for (let k = PUNY_BASE; ; k += PUNY_BASE) {
      if (index >= len) return null;
      const digit = decodeDigit(input.charCodeAt(index));
      index += 1;
      if (digit >= PUNY_BASE) return null;
      if (digit > Math.floor((MAX_INT - i) / weight)) return null;
      i += digit * weight;
      const threshold = k <= bias ? PUNY_TMIN : k >= bias + PUNY_TMAX ? PUNY_TMAX : k - bias;
      if (digit < threshold) break;
      const factor = PUNY_BASE - threshold;
      if (weight > Math.floor(MAX_INT / factor)) return null;
      weight *= factor;
    }

    const nextLen = output.length + 1;
    if (nextLen > MAX_DNS_LABEL_LENGTH) return null;
    bias = adaptBias(i - oldI, nextLen, oldI === 0);
    n += Math.floor(i / nextLen);
    if (n > MAX_UNICODE) return null;
    i %= nextLen;
    output.splice(i, 0, n);
    i += 1;
  }

  return String.fromCodePoint(...output);
}

/** Koduje etykietę z literami spoza ASCII do `xn--…`, żeby porównanie działało też w Hermesie. */
function encodePunycode(label: string): string | null {
  const points: number[] = [];
  let hasNonAscii = false;
  for (const ch of label) {
    const code = ch.codePointAt(0)!;
    if (code >= 0x80) hasNonAscii = true;
    points.push(code);
    if (points.length > MAX_DNS_LABEL_LENGTH) return null;
  }
  if (!hasNonAscii) return label;

  const output: number[] = [];
  for (const code of points) {
    if (code < 0x80) output.push(code);
  }
  const basicLength = output.length;
  let handled = basicLength;
  if (basicLength > 0) output.push(0x2d);

  let n = PUNY_INITIAL_N;
  let delta = 0;
  let bias = PUNY_INITIAL_BIAS;

  while (handled < points.length) {
    let nextCode = MAX_UNICODE + 1;
    for (const code of points) {
      if (code >= n && code < nextCode) nextCode = code;
    }
    const step = nextCode - n;
    if (step > Math.floor((MAX_INT - delta) / (handled + 1))) return null;
    delta += step * (handled + 1);
    n = nextCode;

    for (const code of points) {
      if (code < n) {
        delta += 1;
        if (delta > MAX_INT) return null;
      } else if (code === n) {
        let q = delta;
        for (let k = PUNY_BASE; ; k += PUNY_BASE) {
          const threshold = k <= bias ? PUNY_TMIN : k >= bias + PUNY_TMAX ? PUNY_TMAX : k - bias;
          if (q < threshold) break;
          const baseMinusT = PUNY_BASE - threshold;
          output.push(encodeDigit(threshold + ((q - threshold) % baseMinusT)));
          q = Math.floor((q - threshold) / baseMinusT);
          if (output.length > MAX_DNS_LABEL_LENGTH - 4) return null;
        }
        output.push(encodeDigit(q));
        bias = adaptBias(delta, handled + 1, handled === basicLength);
        delta = 0;
        handled += 1;
      }
    }
    delta += 1;
    n += 1;
  }

  const encoded = `xn--${String.fromCharCode(...output)}`;
  return encoded.length <= MAX_DNS_LABEL_LENGTH ? encoded : null;
}

/** Nazwa hosta literami, które widzi osoba, zamiast `xn--…`. */
export function decodeHost(asciiHost: string): string {
  return asciiHost
    .split(".")
    .map((label) => (label.startsWith("xn--") ? (decodePunycode(label.slice(4)) ?? label) : label))
    .join(".");
}

function isAsciiControlOrSpace(code: number): boolean {
  return code <= 0x20;
}

/** Usuwa spacje i znaki sterujące z końców bez cofania w wyrażeniu regularnym. */
function trimControlsAndSpaces(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && isAsciiControlOrSpace(value.charCodeAt(start))) start += 1;
  while (end > start && isAsciiControlOrSpace(value.charCodeAt(end - 1))) end -= 1;
  const sliced = value.slice(start, end);
  if (sliced.includes("\t") || sliced.includes("\r") || sliced.includes("\n")) {
    return sliced.replace(/[\t\r\n]/g, "");
  }
  return sliced;
}

export function safeDecodeOnce(value: string): string {
  if (!value.includes("%")) return value;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function parseIpv4Part(part: string): number | null {
  if (!part) return null;
  if (HEX_PART.test(part)) {
    return part.length === 2 ? 0 : Number.parseInt(part.slice(2), 16);
  }
  if (OCTAL_PART.test(part)) return Number.parseInt(part.slice(1), 8);
  if (DIGITS.test(part)) return Number.parseInt(part, 10);
  return null;
}

function looksLikeIpv4Attempt(host: string): boolean {
  const parts = host.split(".");
  if (parts.length > 1 && parts[parts.length - 1] === "") parts.pop();
  const last = parts[parts.length - 1] ?? "";
  return DIGITS.test(last) || HEX_PART.test(last);
}

function isPrivateIpv4Bytes(a: number, b: number): boolean {
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

function parseIpv4(host: string): { host: string; isPrivate: boolean } | null {
  const parts = host.split(".");
  if (parts.length > 1 && parts[parts.length - 1] === "") parts.pop();
  if (parts.length === 0 || parts.length > 4) return null;

  const nums: number[] = [];
  for (const part of parts) {
    const num = parseIpv4Part(part);
    if (num === null || !Number.isFinite(num)) return null;
    nums.push(num);
  }

  for (let i = 0; i < nums.length - 1; i += 1) {
    if (nums[i]! > 255) return null;
  }
  const lastLimit = 256 ** (5 - nums.length);
  if (nums[nums.length - 1]! >= lastLimit) return null;

  let ipv4 = nums.pop()!;
  for (let i = 0; i < nums.length; i += 1) {
    ipv4 += nums[i]! * 256 ** (3 - i);
  }
  const a = Math.floor(ipv4 / 16_777_216) & 255;
  const b = (ipv4 >>> 16) & 255;
  const c = (ipv4 >>> 8) & 255;
  const d = ipv4 & 255;
  return { host: `${a}.${b}.${c}.${d}`, isPrivate: isPrivateIpv4Bytes(a, b) };
}

function formatIpv6(groups: readonly number[]): string {
  // RFC 5952: skracamy najdłuższy ciąg co najmniej dwóch zerowych grup.
  let bestStart = -1;
  let bestLen = 1;
  let curStart = -1;
  let curLen = 0;
  for (let i = 0; i < 8; i += 1) {
    if (groups[i] === 0) {
      if (curStart === -1) curStart = i;
      curLen += 1;
      if (curLen > bestLen) {
        bestStart = curStart;
        bestLen = curLen;
      }
    } else {
      curStart = -1;
      curLen = 0;
    }
  }
  if (bestStart === -1) return groups.map((group) => group.toString(16)).join(":");
  const left = groups
    .slice(0, bestStart)
    .map((group) => group.toString(16))
    .join(":");
  const right = groups
    .slice(bestStart + bestLen)
    .map((group) => group.toString(16))
    .join(":");
  return `${left}::${right}`;
}

function isPrivateIpv6Groups(groups: readonly number[]): boolean {
  const isLoopback = groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1;
  if (isLoopback) return true;
  if ((groups[0]! & 0xfe00) === 0xfc00 || (groups[0]! & 0xffc0) === 0xfe80) return true;
  const isIpv4Mapped = groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff;
  if (isIpv4Mapped) {
    const a = (groups[6]! >> 8) & 255;
    const b = groups[6]! & 255;
    return isPrivateIpv4Bytes(a, b);
  }
  return false;
}

function parseIpv6(raw: string): { host: string; isPrivate: boolean } | null {
  const input = raw.toLowerCase();
  const parts = input.split("::");
  if (parts.length > 2) return null;

  const parseSide = (side: string, allowIpv4: boolean): number[] | null => {
    if (!side) return [];
    const tokens = side.split(":");
    const groups: number[] = [];
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i]!;
      if (allowIpv4 && i === tokens.length - 1 && token.includes(".")) {
        const octets = token.split(".");
        if (octets.length !== 4) return null;
        const parsed: number[] = [];
        for (const octet of octets) {
          if (!DIGITS.test(octet) || (octet.length > 1 && octet.startsWith("0"))) return null;
          const n = Number.parseInt(octet, 10);
          if (n > 255) return null;
          parsed.push(n);
        }
        groups.push((parsed[0]! << 8) | parsed[1]!, (parsed[2]! << 8) | parsed[3]!);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
        groups.push(Number.parseInt(token, 16));
      }
    }
    return groups;
  };

  let groups: number[];
  if (parts.length === 2) {
    const left = parseSide(parts[0]!, false);
    const right = parseSide(parts[1]!, true);
    if (!left || !right || left.length + right.length >= 8) return null;
    groups = [...left, ...new Array<number>(8 - left.length - right.length).fill(0), ...right];
  } else {
    const full = parseSide(parts[0]!, true);
    if (!full || full.length !== 8) return null;
    groups = full;
  }

  return { host: formatIpv6(groups), isPrivate: isPrivateIpv6Groups(groups) };
}

export function toAsciiDomain(rawHost: string): string | null {
  const lowered = rawHost.normalize("NFC").toLowerCase();
  const host = lowered.endsWith(".") && !lowered.endsWith("..") ? lowered.slice(0, -1) : lowered;
  if (!host || host.length > MAX_DNS_NAME_LENGTH) return null;
  if (FORBIDDEN_HOST_CHAR.test(host) || host.includes("%")) return null;

  const labels = host.split(".");
  const asciiLabels: string[] = [];
  for (const label of labels) {
    if (!label || label.length > MAX_DNS_LABEL_LENGTH) return null;
    const encoded = encodePunycode(label);
    if (!encoded || !ASCII_LABEL.test(encoded)) return null;
    asciiLabels.push(encoded);
  }
  const asciiHost = asciiLabels.join(".");
  return asciiHost.length <= MAX_DNS_NAME_LENGTH ? asciiHost : null;
}

export interface ParsedUrl {
  protocol: "http:" | "https:";
  rawUserinfo: string;
  asciiHost: string;
  port: string;
  ipKind: "ipv4" | "ipv6" | null;
  isPrivateIp: boolean;
  remainder: string;
}

export function findAuthorityEnd(value: string): number {
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i]!;
    if (ch === "/" || ch === "\\" || ch === "?" || ch === "#") return i;
  }
  return value.length;
}

export function parseHttpUrl(raw: string): ParsedUrl | null {
  if (raw.length > MAX_URL_LENGTH) return null;
  const cleaned = trimControlsAndSpaces(raw);
  const schemeMatch = SCHEME_PREFIX.exec(cleaned);
  if (!schemeMatch) return null;
  const protocol = schemeMatch[1]!.toLowerCase() as "http:" | "https:";
  const afterScheme = cleaned.slice(schemeMatch[0].length);
  const authorityEnd = findAuthorityEnd(afterScheme);
  const authority = afterScheme.slice(0, authorityEnd);
  const remainder = afterScheme.slice(authorityEnd);
  if (!authority) return null;

  const atIndex = authority.lastIndexOf("@");
  const rawUserinfo = atIndex >= 0 ? authority.slice(0, atIndex) : "";
  const hostPort = atIndex >= 0 ? authority.slice(atIndex + 1) : authority;
  if (!hostPort) return null;

  if (hostPort.startsWith("[")) {
    const close = hostPort.indexOf("]");
    if (close < 0) return null;
    const ipv6Raw = hostPort.slice(1, close);
    const tail = hostPort.slice(close + 1);
    let port = "";
    if (tail) {
      if (!tail.startsWith(":")) return null;
      port = tail.slice(1);
      if (port && (!DIGITS.test(port) || Number.parseInt(port, 10) > 65535)) return null;
    }
    const ipv6 = parseIpv6(ipv6Raw);
    if (!ipv6) return null;
    return {
      protocol,
      rawUserinfo,
      asciiHost: ipv6.host,
      port,
      ipKind: "ipv6",
      isPrivateIp: ipv6.isPrivate,
      remainder,
    };
  }

  const colonIndex = hostPort.lastIndexOf(":");
  let rawHost = hostPort;
  let port = "";
  if (colonIndex >= 0) {
    rawHost = hostPort.slice(0, colonIndex);
    port = hostPort.slice(colonIndex + 1);
    if (port && (!DIGITS.test(port) || Number.parseInt(port, 10) > 65535)) return null;
  }
  if (!rawHost) return null;

  let decodedHost = rawHost;
  if (rawHost.includes("%")) {
    try {
      decodedHost = decodeURIComponent(rawHost);
    } catch {
      return null;
    }
  }
  if (FORBIDDEN_HOST_CHAR.test(decodedHost) || decodedHost.includes("%")) return null;

  if (looksLikeIpv4Attempt(decodedHost)) {
    const ipv4 = parseIpv4(decodedHost);
    if (!ipv4) return null;
    return {
      protocol,
      rawUserinfo,
      asciiHost: ipv4.host,
      port,
      ipKind: "ipv4",
      isPrivateIp: ipv4.isPrivate,
      remainder,
    };
  }

  const asciiHost = toAsciiDomain(decodedHost);
  if (!asciiHost) return null;
  return {
    protocol,
    rawUserinfo,
    asciiHost,
    port,
    ipKind: null,
    isPrivateIp: false,
    remainder,
  };
}

/** Domena, którą ktoś zarejestrował: `online.mbank.pl` daje `mbank.pl`. */
export function registrableDomain(asciiHost: string): string {
  const labels = asciiHost.split(".");
  if (labels.length <= 2) return asciiHost;
  const lastTwo = `${labels[labels.length - 2]}.${labels[labels.length - 1]}`;
  if (SECOND_LEVEL_SUFFIXES.has(lastTwo)) {
    if (labels.length === 3 && labels[0] === "www") return lastTwo;
    return `${labels[labels.length - 3]}.${lastTwo}`;
  }
  return lastTwo;
}

/** Adres `http(s)` w jednej postaci, żeby porównać go z tym, co oddaje widok strony na telefonie. Nie do otwierania. */
export function canonicalLinkUrl(raw: string): string | null {
  const parsed = parseHttpUrl(raw);
  if (!parsed) return null;
  const standardPort = parsed.protocol === "http:" ? "80" : "443";
  const port = parsed.port && parsed.port !== standardPort ? `:${parsed.port}` : "";
  const rest = parsed.remainder.split("#", 1)[0]!;
  const queryIndex = rest.indexOf("?");
  const path = queryIndex >= 0 ? rest.slice(0, queryIndex) : rest;
  const query = queryIndex >= 0 ? rest.slice(queryIndex) : "";
  const segments: string[] = [];
  for (const segment of path.replace(/\\/g, "/").split("/").slice(1)) {
    if (segment === "..") segments.pop();
    else if (segment !== ".") segments.push(segment);
  }
  // Odkodowanie zrównuje „ą” z „%C4%85” i spację z „%20”
  return safeDecodeOnce(
    `${parsed.protocol}//${parsed.rawUserinfo}@${parsed.asciiHost}${port}/${segments.join("/")}${query}`,
  );
}
