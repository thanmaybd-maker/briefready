/**
 * Splits a request into sentences, clauses and phrases while keeping every
 * character offset, so later steps can quote the original text exactly.
 */

export interface Range {
  start: number;
  end: number;
}

export type BreakType = 'comma' | 'and' | 'or' | 'other';

export interface PhraseBreak extends Range {
  type: BreakType;
}

export interface Structure {
  text: string;
  /** Chat speaker prefixes such as "sarah:" or "Sarah Chen:" (name plus colon). */
  speakers: Range[];
  sentences: Range[];
  clauses: Range[];
  breaks: PhraseBreak[];
}

/** Words that look like "Name:" at a line start but are field labels, not speakers. */
const FIELD_LABELS = new Set([
  'budget', 'deadline', 'timeline', 'pages', 'page', 'scope', 'features', 'feature', 'note', 'notes',
  'platform', 'hosting', 'content', 'design', 'goal', 'goals', 'objective', 'deliverables', 'deliverable',
  'requirements', 'requirement', 'project', 'subject', 're', 'update', 'ps', 'p.s', 'step', 'phase',
  'website', 'site', 'tech', 'stack', 'contact', 'location', 'client', 'about', 'home', 'services',
  'gallery', 'reviews', 'summary', 'overview', 'background', 'details', 'important', 'example',
  'structure', 'pricing', 'faq', 'blog', 'portfolio', 'team', 'careers', 'shop', 'menu', 'url',
  'link', 'email', 'phone', 'date', 'time', 'price', 'cost', 'payment', 'payments', 'brand',
  'logo', 'domain', 'seo', 'priority', 'status', 'type', 'name', 'q', 'a', 'question', 'answer',
  'warning', 'tip', 'todo', 'nb', 'fyi', 'stage', 'round', 'milestone', 'milestones', 'output',
  'not', 'no', 'out', 'exclude', 'excluded', 'exclusions', 'without', 'skip', 'avoid', 'remove', 'in',
  'login', 'logins', 'signup', 'sign-up', 'accounts', 'e-commerce', 'ecommerce', 'store', 'booking', 'bookings',
  'cms', 'analytics', 'newsletter', 'search', 'chat', 'whatsapp', 'map', 'maps', 'language', 'languages',
  'integration', 'integrations', 'copy', 'photos', 'images', 'assets', 'launch', 'delivery', 'maintenance',
  'support', 'admin', 'dashboard', 'checkout', 'cart', 'app', 'mobile', 'android', 'ios', 'theme', 'colours',
  'colors', 'fonts', 'style', 'must', 'nice', 'later', 'extras', 'optional', 'mvp',
]);

/** "Login: not required", "Shop: later" — a value-shaped answer after the colon marks a field label. */
const LABEL_ANSWER_RE = /^\s*(?:no|nope|none|yes|n\/a|na|not\b|later|maybe|optional|tbd|tbc|required|needed|must|nice to have|phase\b|skip|\d)/i;

const SPEAKER_RE =
  /^([ \t]*)((?:\[?\d{1,2}:\d{2}(?::\d{2})?(?:\s*[APap][Mm])?\]?[ \t]+)?((?:(?:Dr|Mr|Mrs|Ms|Prof)\.[ \t]+)?(?:[A-Z][\w'’.-]*|[a-z][\w'’.-]*)(?: [A-Z][\w'’.-]*){0,2}))[ \t]*:[ \t]+(?=\S)/;

const SENTENCE_SEP = /\.{3}|…|(?<!\b(?:Dr|Mr|Mrs|Ms|Prof|Rs|vs|etc))[.!?]+(?=\s|$)|\n+/gi;
const CLAUSE_SEP =
  /;|\bbut\b|\bhowever\b|\balthough\b|\bthough\b|\bwhereas\b|—|(?<=\s)–(?=\s)|(?=\brather than\b|\binstead of\b)|,\s+(?=(?:just|only|instead|rather|include|add|build|make|create|design|use)\b)|(?:,|\band\b)\s+(?=(?:we|i|you|they|he|she|the client)\b)(?!(?:we|i)\s+(?:think|guess|suppose|believe)\s*,)/gi;
const PHRASE_SEP = /,|\band\b|&|\bplus\b|\bwith\b|\balso\b|\bas well as\b|\bor\b|\/|—|–|:|\(|\)/gi;

export function segment(text: string): Structure {
  const speakers = findSpeakers(text);
  const sentences = splitRanges(text, { start: 0, end: text.length }, SENTENCE_SEP)
    .map((r) => {
      const sp = speakers.find((x) => x.start >= r.start && x.start < r.end);
      return sp ? { start: Math.max(r.start, sp.end), end: r.end } : r;
    })
    .filter((r) => text.slice(r.start, r.end).trim());
  const clauses: Range[] = [];
  for (const s of sentences) clauses.push(...splitRanges(text, s, CLAUSE_SEP));
  const breaks: PhraseBreak[] = [];
  PHRASE_SEP.lastIndex = 0;
  for (const m of text.matchAll(PHRASE_SEP)) {
    const token = m[0].toLowerCase();
    const type: BreakType = token === ',' ? 'comma' : token === 'and' || token === '&' || token === 'plus' ? 'and' : token === 'or' || token === '/' ? 'or' : 'other';
    breaks.push({ start: m.index, end: m.index + m[0].length, type });
  }
  return { text, speakers, sentences, clauses, breaks };
}

function findSpeakers(text: string): Range[] {
  const out: Range[] = [];
  let lineStart = 0;
  const lines = text.split('\n');
  for (const line of lines) {
    const m = SPEAKER_RE.exec(line);
    if (m) {
      const fullLead = (m[2] ?? '').trim();
      const name = (m[3] ?? '').trim();
      const cleaned = name.replace(/^(?:Dr|Mr|Mrs|Ms|Prof)\.\s+/i, '');
      const first = cleaned.split(' ')[0]!.toLowerCase().replace(/[.']/g, '');
      const isLabel =
        FIELD_LABELS.has(first) ||
        FIELD_LABELS.has(name.toLowerCase()) ||
        /^(?:not |out of |no )/i.test(name) ||
        /[*_`]/.test(fullLead) ||
        LABEL_ANSWER_RE.test(line.slice(m[0].length));
      const twoLowerWords = /^[a-z]+ [a-z]/.test(cleaned);
      if (!isLabel && !twoLowerWords && name.length <= 30) {
        const start = lineStart + (m[1]?.length ?? 0);
        const colon = m[0].lastIndexOf(':');
        out.push({ start, end: lineStart + colon + 1 });
      }
    }
    lineStart += line.length + 1;
  }
  return out;
}

/** Splits `range` of `text` at every separator match, dropping empty pieces. */
function splitRanges(text: string, range: Range, sep: RegExp): Range[] {
  const out: Range[] = [];
  const slice = text.slice(range.start, range.end);
  let cursor = 0;
  sep.lastIndex = 0;
  for (const m of slice.matchAll(sep)) {
    const piece = { start: range.start + cursor, end: range.start + m.index };
    if (text.slice(piece.start, piece.end).trim()) out.push(piece);
    cursor = m.index + m[0].length;
  }
  const last = { start: range.start + cursor, end: range.end };
  if (text.slice(last.start, last.end).trim()) out.push(last);
  return out;
}

/** The range in `ranges` containing `pos`, or null. */
export function rangeAt(ranges: Range[], pos: number): Range | null {
  let lo = 0;
  let hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const r = ranges[mid]!;
    if (pos < r.start) hi = mid - 1;
    else if (pos >= r.end) lo = mid + 1;
    else return r;
  }
  return null;
}

/** Phrase bounds around [start, end): from the last break before to the first break after, inside `clause`. */
export function phraseAround(st: Structure, clause: Range, start: number, end: number): Range {
  let pStart = clause.start;
  let pEnd = clause.end;
  const breaks = st.breaks;
  // Last break with b.end <= start
  let lo = 0;
  let hi = breaks.length - 1;
  let beforeIdx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (breaks[mid]!.end <= start) {
      beforeIdx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (beforeIdx >= 0 && breaks[beforeIdx]!.start >= clause.start && breaks[beforeIdx]!.end > pStart) {
    pStart = breaks[beforeIdx]!.end;
  }
  // First break with b.start >= end
  lo = 0;
  hi = breaks.length - 1;
  let afterIdx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (breaks[mid]!.start >= end) {
      afterIdx = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  if (afterIdx >= 0 && breaks[afterIdx]!.end <= clause.end && breaks[afterIdx]!.start < pEnd) {
    pEnd = breaks[afterIdx]!.start;
  }
  return { start: pStart, end: pEnd };
}

/** True when [a, b) overlaps any range in sorted or small `ranges`. */
export function overlapsAny(ranges: Range[], a: number, b: number): boolean {
  let lo = 0;
  let hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const r = ranges[mid]!;
    if (b <= r.start) hi = mid - 1;
    else if (a >= r.end) lo = mid + 1;
    else return true;
  }
  return false;
}

/** Shrinks a range so it starts and ends on non-space, non-separator characters. */
export function trimRange(text: string, r: Range): Range {
  let { start, end } = r;
  while (start < end && /[\s,;:—–\-•*(]/.test(text[start]!)) start++;
  while (end > start && /[\s,;:—–\-•*)]/.test(text[end - 1]!)) end--;
  return { start, end };
}
