/**
 * Cytowana historia na końcu wiadomości, którą zwijamy, żeby od razu było widać nowy tekst. Reguły są wspólne, a drzewo
 * HTML każda aplikacja ma swoje: przeglądarka prawdziwy DOM, a telefon drzewo z `htmlparser2`.
 */

/** Zwinięta historia w stronie wiadomości; wygląd jest w `messagePage`. */
export const HISTORY_CLASS = "aven-history";
export const HISTORY_LABEL = "Cytowana treść";

/** Przekazana wiadomość jest treścią, a nie historią, więc zostaje widoczna. */
export const isForwarded = (subject: string | null | undefined): boolean =>
  /^\s*(?:fwd?|pd|wg|tr|rv|enc|vb)\s*:/i.test(subject ?? "");

/** Odstępy i niewidoczne znaki, którymi programy pocztowe wypełniają puste wiersze. */
const BLANK = /^[\s\p{Default_Ignorable_Code_Point}]*$/u;
const isBlank = (text: string): boolean => BLANK.test(text);

// ── Zapowiedź cytatu ────────────────────────────────────────────────────────

const LONGEST_ATTRIBUTION = 400;
const WROTE =
  /(?:wrote|writes|pisze|napisał(?:a|\(a\)|\/a)?|schrieb|a écrit|escribió|ha scritto|escreveu|schreef|skrev)\s*:$/i;
/** Początek takiego wiersza: „On …”, „W dniu …”, „pt., 26 gru 2026 …”. Bez niego to mógłby być nowy tekst. */
const WROTE_START =
  /^(?:(?:on|dnia|w dniu|am|le|el|il|op|em|den)\s|\p{L}{2,12}\.?,?\s+\d|\d{4}-\d{2}-\d{2}|\d{1,2}(?:[./]\d|\.?\s+\p{L}{3}))/iu;
const WRITTEN_BY = /^Wiadomość napisana przez .+:$/i;

/** Wiersz nad cytatem, np. „W dniu 26.12.2026 o 10:00 Anna Nowak napisał(a):”. */
function isAttribution(raw: string): boolean {
  if (raw.length > LONGEST_ATTRIBUTION) return false;
  const text = raw.replace(/\s+/g, " ").trim();
  return WRITTEN_BY.test(text) || (WROTE_START.test(text) && WROTE.test(text));
}

const FROM = /^[\s*]*(?:from|od|von|de|da|van|från|fra)[\s*]*:/i;
const SENT =
  /(?:^|[\s*])(?:sent|date|wysłano|data|gesendet|datum|envoyé|enviado|fecha|inviato|verzonden|skickat|sendt)[\s*]*:/i;
const SUBJECT = /(?:^|[\s*])(?:subject|temat|betreff|objet|asunto|oggetto|onderwerp|ämne|emne|assunto)[\s*]*:/i;

/** Początek przekazanej wiadomości: „---------- Forwarded message ---------” albo „Przekazana wiadomość”. */
const FORWARDED =
  /^[\s>*-]*(?:begin )?(?:forwarded message|przekazana wiadomość|wiadomość przekazana dalej|weitergeleitete nachricht|message transféré|mensaje reenviado|messaggio inoltrato)/i;

/** Nagłówek Outlooka nad cytatem: „Od: …, Wysłano: …, Do: …, Temat: …”. */
const isHeaderBlock = (text: string): boolean => FROM.test(text) && SENT.test(text) && SUBJECT.test(text);

// ── HTML ────────────────────────────────────────────────────────────────────

/** Dostęp do drzewa HTML bez DOM. */
export interface MessageTree<Node> {
  children: (node: Node) => ArrayLike<Node>;
  /** Nazwa znacznika małymi literami albo `null`, gdy to nie element. */
  tag: (node: Node) => string | null;
  attribute: (node: Node, name: string) => string | null;
  /** Treść węzła tekstowego. */
  text: (node: Node) => string;
}

const QUOTES =
  /(?:^|\s)(?:gmail_quote|gmail_quote_container|yahoo_quoted|protonmail_quote|tutanota_quote|zmail_extra|aven-quote|ms-outlook-mobile-reference-message)(?:\s|$)/;
const OUTLOOK_MOBILE = "mail-editor-reference-message-container";
const OUTLOOK_HEADER = "divRplyFwdMsg";
const SIGNATURES = /(?:^|\s)(?:gmail_signature|gmail_signature_prefix|moz-signature)(?:\s|$)/;
const ATTRIBUTIONS = /(?:^|\s)(?:moz-cite-prefix|gmail_attr)(?:\s|$)/;
const INLINE = new Set(
  "a abbr b bdi bdo big cite code em font i ins kbd mark q s small span strong sub sup u".split(" "),
);

/** Szybkie sprawdzenie, czy w ogóle warto szukać; większość wiadomości, np. newslettery, nie ma cytatów. */
export const mayHaveHistory = (html: string): boolean =>
  /gmail_quote|yahoo_quoted|protonmail_quote|tutanota_quote|zmail_extra|aven-quote|reference-message|<blockquote|divRplyFwdMsg|>\s*(?:From|Od|Von|De|Da|Van|Från|Fra)\s*:/i.test(
    html,
  );

interface Entry<Node> {
  node: Node;
  tag: string | null;
  /** Rodzic na liście; `-1` dla najwyższego poziomu. */
  parent: number;
  /** Miejsce wśród dzieci rodzica. */
  position: number;
  /** Zakres kawałków treści, które leżą w tym węźle. */
  start: number;
  end: number;
  children: number[];
}

/** Liczy od początku wiadomości, żeby odpowiedź na pytanie „czy coś tu jest” nie zależała od jej długości. */
class Counter {
  readonly #sums = [0];
  add(present: boolean): void {
    this.#sums.push(this.#sums.at(-1)! + (present ? 1 : 0));
  }
  between(from: number, to: number): number {
    return this.#sums[to]! - this.#sums[from]!;
  }
}

function outline<Node>(root: Node, tree: MessageTree<Node>) {
  const entries: Entry<Node>[] = [];
  const top: number[] = [];
  const pieces: string[] = [];
  /** Cokolwiek widocznego. */
  const visible = new Counter();
  /** Widoczne poza cytatami i podpisem, czyli napisane w tej wiadomości. */
  const written = new Counter();
  const signature = new Counter();
  let quotes = 0;
  let signatures = 0;
  const add = (text: string, present: boolean) => {
    pieces.push(text);
    visible.add(present);
    signature.add(present && signatures > 0);
    written.add(present && signatures === 0 && quotes === 0);
  };

  // Bez rekurencji, bo wiadomość może mieć tysiące zagnieżdżonych znaczników
  const open: { index: number; nodes: ArrayLike<Node>; next: number; signature: boolean }[] = [
    { index: -1, nodes: tree.children(root), next: 0, signature: false },
  ];
  while (open.length > 0) {
    const level = open.at(-1)!;
    const parent = level.index;
    if (level.next >= level.nodes.length) {
      open.pop();
      const entry = entries[parent];
      if (entry) entry.end = pieces.length;
      if (entry?.tag === "blockquote") quotes -= 1;
      if (level.signature) signatures -= 1;
      continue;
    }
    const node = level.nodes[level.next++]!;
    const tag = tree.tag(node);
    const index = entries.length;
    const siblings = entries[parent]?.children ?? top;
    const start = pieces.length;
    const entry: Entry<Node> = { node, tag, parent, position: siblings.length, start, end: start, children: [] };
    entries.push(entry);
    siblings.push(index);
    if (tag === null || tag === "img") {
      const text = tag === null ? tree.text(node) : "";
      add(text, tag === "img" || !isBlank(text));
      entry.end = pieces.length;
    } else if (tag !== "style") {
      const isSignature = SIGNATURES.test(tree.attribute(node, "class") ?? "");
      if (tag === "blockquote") quotes += 1;
      if (isSignature) signatures += 1;
      open.push({ index, nodes: tree.children(node), next: 0, signature: isSignature });
    }
  }
  return { entries, top, pieces, visible, written, signature };
}

/**
 * Znajduje historię na końcu wiadomości: sąsiednie węzły do zwinięcia albo `null`. Zostaje widoczne to, co napisała
 * osoba, także między cytatami, oraz cytat bez własnego tekstu nad nim i przekazana wiadomość.
 */
export function findHistory<Node>(root: Node, tree: MessageTree<Node>): Node[] | null {
  const { entries, top, pieces, visible, written, signature } = outline(root, tree);
  const total = pieces.length;
  const siblingsOf = ({ parent }: Entry<Node>): readonly number[] => entries[parent]?.children ?? top;
  const endOfParent = ({ parent }: Entry<Node>): number => entries[parent]?.end ?? total;
  const attribute = (entry: Entry<Node>, name: string) =>
    entry.tag === null ? "" : (tree.attribute(entry.node, name) ?? "");
  const isEmpty = ({ start, end }: Entry<Node>) => visible.between(start, end) === 0;
  const isInline = ({ tag }: Entry<Node>) => tag === null || INLINE.has(tag);
  const onlySignature = (from: number, to: number) => visible.between(from, to) === signature.between(from, to);

  /** Cały tekst zapowiedzi albo `null`, gdy jest na nią za długi. */
  const shortText = ({ start, end }: Entry<Node>): string | null => {
    let text = "";
    for (let piece = start; piece < end; piece += 1) {
      text += pieces[piece]!;
      if (text.length > LONGEST_ATTRIBUTION) return null;
    }
    return text;
  };
  /** Początek tekstu, w którym mieści się nagłówek z długą listą odbiorców. */
  const beginning = (start: number, end: number): string => {
    let text = "";
    for (let piece = start; piece < Math.min(end, start + 80) && text.length < 1500; piece += 1) {
      text = `${text}${pieces[piece]!} `.trimStart();
      if (text.length > 60 && !FROM.test(text)) break;
    }
    return text;
  };
  const skipEmpty = (siblings: readonly number[], position: number): number => {
    let first = position;
    while (first > 0 && isEmpty(entries[siblings[first - 1]!]!)) first -= 1;
    return first;
  };
  /** Początek zapowiedzi, która kończy się tuż przed `position`; bez niej samo `position`. */
  const attributionStart = (siblings: readonly number[], position: number): number => {
    const above = entries[siblings[position - 1] ?? -1];
    if (!above) return position;
    if (!isInline(above)) {
      const known = ATTRIBUTIONS.test(attribute(above, "class")) || isAttribution(shortText(above) ?? "");
      return known ? position - 1 : position;
    }
    // Zapowiedź wprost w treści: tekst i linki do poprzedniego końca wiersza
    let first = position;
    let text = "";
    for (; first > 0; first -= 1) {
      const before = entries[siblings[first - 1]!]!;
      if (!isInline(before)) break;
      const part = shortText(before);
      if (part === null || part.length + text.length > LONGEST_ATTRIBUTION) return position;
      text = part + text;
    }
    return isAttribution(text) ? first : position;
  };

  const kindOf = (entry: Entry<Node>): "quote" | "separator" | null => {
    if (entry.tag === null) return null;
    const id = attribute(entry, "id");
    if (isEmpty(entry)) return null;
    if (id === OUTLOOK_HEADER) return "separator";
    if (QUOTES.test(attribute(entry, "class")) || id === OUTLOOK_MOBILE) return "quote";
    if (entry.tag !== "blockquote") return isHeaderBlock(beginning(entry.start, entry.end)) ? "separator" : null;
    if (attribute(entry, "type").toLowerCase() === "cite") return "quote";
    const siblings = siblingsOf(entry);
    const position = skipEmpty(siblings, entry.position);
    return attributionStart(siblings, position) < position ? "quote" : null;
  };

  /** Odpowiedzi wpisane między cytatami w pudełku, tak jak robi to Gmail. */
  const hasInnerReply = (box: Entry<Node>): boolean => {
    const inner = box.children.find((child) => entries[child]!.tag === "blockquote");
    return inner !== undefined && written.between(entries[inner]!.start, box.end) > 0;
  };

  // Cytat bywa sam w kilku pudełkach, a zwijamy najwyższe z nich
  const boxes: number[] = [];
  for (const [index, entry] of entries.entries()) {
    const box = entries[entry.parent];
    const alone = box && visible.between(box.start, entry.start) === 0 && signature.between(entry.end, box.end) === 0;
    boxes.push(alone ? boxes[entry.parent]! : index);
    const kind = kindOf(entry);
    if (kind === null) continue;
    if (kind === "quote" && (written.between(entry.end, total) > 0 || hasInnerReply(entry))) continue;

    const outer = entries[boxes[index]!]!;
    const end = endOfParent(outer);
    if (!onlySignature(end, total)) continue;

    const siblings = siblingsOf(outer);
    let first = skipEmpty(siblings, outer.position);
    const announced = attributionStart(siblings, first);
    if (announced < first) first = skipEmpty(siblings, announced);
    const { start } = entries[siblings[first]!]!;
    if (written.between(0, start) === 0 || FORWARDED.test(beginning(start, end))) return null;

    // Podpis pod cytatem zostaje widoczny
    let last = siblings.length;
    if (signature.between(outer.end, end) > 0) {
      while (last - 1 > outer.position && onlySignature(entries[siblings[last - 1]!]!.start, end)) last -= 1;
    }
    return siblings.slice(first, last).map((item) => entries[item]!.node);
  }
  return null;
}

// ── Zwykły tekst ────────────────────────────────────────────────────────────

export interface TextWithHistory {
  text: string;
  /** Cytowana historia spod tekstu albo `null`. */
  history: string | null;
}

const QUOTED_LINE = /^\s?>/;
const ORIGINAL_MESSAGE =
  /^\s*-{2,}\s*(?:original message|oryginalna wiadomość|wiadomość oryginalna|ursprüngliche nachricht|message d'origine|mensaje original)\s*-{2,}\s*$/i;
/** Tyle wierszy ma nagłówek Outlooka razem z długą listą odbiorców. */
const HEADER_LINES = 10;

function historyLine(lines: readonly string[]): number | null {
  let start = lines.length;
  while (start > 0 && (isBlank(lines[start - 1]!) || QUOTED_LINE.test(lines[start - 1]!))) start -= 1;
  if (lines.slice(start).some((line) => QUOTED_LINE.test(line))) {
    // Długa zapowiedź bywa złamana na dwa albo trzy wiersze
    for (let count = 1; count <= 3 && count <= start; count += 1) {
      if (isAttribution(lines.slice(start - count, start).join(" "))) return start - count;
    }
    return start;
  }
  const found = lines.findIndex(
    (line, index) =>
      ORIGINAL_MESSAGE.test(line) ||
      (FROM.test(line) && isHeaderBlock(lines.slice(index, index + HEADER_LINES).join("\n"))),
  );
  if (found < 0) return null;
  let first = found;
  while (first > 0 && /^[\s_]*$/.test(lines[first - 1]!)) first -= 1;
  return first;
}

/** Oddziela nowy tekst od historii pod nim; bez nowego tekstu wszystko zostaje widoczne. */
export function splitHistory(text: string): TextWithHistory {
  const lines = text.split(/\r?\n/);
  const start = historyLine(lines);
  if (start === null) return { text, history: null };
  const own = lines.slice(0, start).join("\n").trimEnd();
  const history = lines
    .slice(start)
    .join("\n")
    .replace(/^\s*\n/, "")
    .trimEnd();
  return isBlank(own) || isBlank(history) ? { text, history: null } : { text: own, history };
}
