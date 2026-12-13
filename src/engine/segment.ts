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

export interface SpeakerMatch extends Range {
  /** Normalised speaker name without timestamp or trailing colon. */
  name: string;
}

export interface Structure {
  text: string;
  /** Chat speaker prefixes such as "sarah:" or "Sarah Chen:" (name plus colon). */
  speakers: Range[];
  /** Speaker prefixes with normalised speaker names. */
  speakerMeta: SpeakerMatch[];
  /** Leading speaker for each entry in `sentences`, or null if none directly prefixed that sentence. */
  sentenceSpeakers: (SpeakerMatch | null)[];
  sentences: Range[];
  clauses: Range[];
  breaks: PhraseBreak[];
}

/** Words that look like "Name:" at a line or sentence start but are field labels, not speakers. */
export const FIELD_LABELS = new Set([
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
  'maybe', 'tbd', 'tbc', 'future', 'wishlist', 'stretch', 'v1', 'v2', 'perhaps', 'eventually', 'backlog',
  'turnover', 'revenue', 'sales', 'income', 'profit', 'valuation', 'funding', 'rent', 'salary', 'expenses',
  'billing', 'invoicing', 'invoice', 'deposit', 'advance', 'installment', 'instalment', 'terms', 'format',
  'export', 'audience', 'users', 'browser', 'browsers', 'devices', 'security', 'privacy', 'compliance', 'region', 'currency',
  'from', 'to', 'cc', 'bcc', 'sent', 'organization', 'organisation', 'company', 'department',
]);

/** Multi-word commercial/spec labels kept intact in cleanSpan and surfaced via `fieldLabel`. */
const MULTIWORD_FIELD_LABELS = new Set([
  'not needed', 'not required', 'not wanted', 'not included', 'out of scope', 'no need',
  'payment terms', 'payment schedule', 'payment split', 'annual turnover', 'monthly turnover',
  'annual revenue', 'monthly revenue', 'project budget', 'total budget', 'target budget',
  'launch date', 'go-live date', 'target date', 'delivery date', 'delivery format', 'output format',
  'operating cost', 'operating costs', 'monthly rent', 'ad spend', 'monthly spend',
  'key sections', 'core features', 'acceptance criteria', 'sign-off', 'nice to have', 'target users', 'target audience',
]);

/** Discourse/structural words that may appear before a colon mid-line but are never chat speakers. */
const NON_SPEAKER_LEAD = new Set([
  'wait', 'actually', 'however', 'also', 'plus', 'first', 'second', 'third', 'next', 'then',
  'finally', 'lastly', 'remember', 'clarification', 'context', 'reason', 'option', 'options',
  'choice', 'choices', 'rule', 'rules', 'limit', 'limits', 'constraint', 'constraints',
  'issue', 'problem', 'solution', 'result', 'results', 'hint', 'action', 'bonus', 'extra',
  'caveat', 'exception', 'exceptions', 'assumption', 'assumptions', 'risk', 'risks',
  'dependency', 'dependencies', 'target', 'tone', 'voice', 'references', 'reference',
  'inspiration', 'links', 'urls', 'files', 'attachments', 'agenda', 'minutes', 'recap',
  'feedback', 'comments', 'edits', 'changes', 'revisions', 'approval', 'signoff', 'sign-off',
  'handover', 'handoff', 'schedule', 'dates', 'rates', 'fees', 'taxes', 'gst', 'vat',
  'total', 'subtotal', 'discount', 'discounts', 'balance', 'refund', 'refunds', 'cancellation',
  'shipping', 'returns', 'warranty', 'hours', 'address', 'yes', 'maybe', 'sorry', 'please',
  'thanks', 'thank', 'hi', 'hello', 'hey', 'dear', 'regards', 'best', 'cheers',
]);

/**
 * "Login: not required", "Shop: later" — a short value-only answer after the colon
 * marks a field label rather than a chat speaker utterance ("Sneha: must work offline...",
 * "Rohit: no online payment for now, cash/UPI on delivery only", "Meera: 5 pages total").
 */
const LABEL_ANSWER_RE =
  /^\s*(?:no|nope|none|yes|n\/a|na|not\s+(?:needed|required|included|wanted|necessary|in scope)|out of scope|excluded|later|maybe(?:\s+later)?|not sure|perhaps|optional|tbd|tbc|required|needed|nice to have|phase\s*(?:2|two|ii|\d+)|skip)(?:\s+(?:for now|at launch|yet|please|pls))?\s*[.!]?\s*$/i;

/** Keep an answer out of a requested object's name ("Add login: No"). */
export function formLabelRange(text: string, row: Range): Range {
  const value = text.slice(row.start, row.end);
  const colon = value.lastIndexOf(':');
  if (colon <= 0 || !LABEL_ANSWER_RE.test(value.slice(colon + 1).replace(/[*_]/g, '').trim())) return row;
  return { start: row.start, end: row.start + colon };
}

/**
 * Keep a form answer with its label even when the writer used a dash.
 * Change one character in the reading copy only. Leave "Blog — no login"
 * as two clauses, and keep every original UTF-16 evidence offset.
 */
export function foldFormSeparators(text: string): string {
  const dashed = text.replace(/(?:[–—]|(?<=[ \t])-)(?=([^;\n.!?–—]{1,64})(?:[;\n.!?]|$))/g,
    (dash, tail: string) => {
      const answer = tail.replace(/[*_]/g, '').trim();
      // Phase markers need the original clause boundary to route the preceding item.
      if (/^(?:phase|later|yes|required|needed)/i.test(answer)) return dash;
      return LABEL_ANSWER_RE.test(answer) ? ':' : dash;
    });
  return foldTableAnswers(dashed);
}

const TABLE_ROW_RE = /^([ \t]*)\|(.*)\|([ \t]*)$/;

/**
 * Read a markdown table row ("| Staff login | No |") like the form line "Staff login: No".
 * Only rows whose answer cell is a refusal or a doubt change; phase and yes cells keep their pipes,
 * which already route the item. Same length, one character per pipe, so every evidence offset holds.
 */
export function foldTableAnswers(text: string): string {
  if (!text.includes('|')) return text;
  let changed = false;
  const lines = text.split('\n').map((line) => {
    const body = line.endsWith('\r') ? line.slice(0, -1) : line;
    const m = TABLE_ROW_RE.exec(body);
    if (!m) return line;
    const inner = m[2]!;
    const cells = inner.split('|');
    if (cells.length < 2) return line;
    let answerAt = -1;
    for (let i = 1; i < cells.length; i++) {
      const answer = cells[i]!.replace(/[*_]/g, '').trim();
      if (!answer) continue;
      if (/^(?:phase|later|yes|required|needed)/i.test(answer) || !LABEL_ANSWER_RE.test(answer)) break;
      answerAt = i;
      break;
    }
    if (answerAt < 0 || !cells[0]!.trim()) return line;
    // " Staff login    : No      ." — the leading pipe becomes a space, the pipe before the answer a colon,
    // every later pipe a stop.
    let out = `${m[1]} `;
    cells.forEach((cell, i) => {
      if (i > 0) out += i === answerAt ? ':' : (i < answerAt ? ',' : '.');
      out += cell;
    });
    out += `.${m[3]}`;
    changed = true;
    return out + (line.endsWith('\r') ? '\r' : '');
  });
  return changed ? lines.join('\n') : text;
}

const SPEAKER_RE =
  /^([ \t]*)((?:\[?\d{1,2}:\d{2}(?::\d{2})?(?:\s*[APap][Mm])?(?:,\s*\d{1,2}[/-]\d{1,2}[/-]\d{2,4})?\]?[ \t]+|\[?\d{1,2}[/-]\d{1,2}[/-]\d{2,4},?\s*\d{1,2}:\d{2}(?::\d{2})?(?:\s*[APap][Mm])?\]?[ \t]+(?:-[ \t]+)?)?((?:(?:Dr|Mr|Mrs|Ms|Prof)\.[ \t]+)?(?:[A-Z][\w'’.-]*|[a-z][\w'’.-]*)(?: [A-Z][\w'’.-]*){0,2}(?:[ \t]+\([^()\n:]{1,40}\))?))[ \t]*:[ \t]+(?=\S)/;

/** Inline mid-line speaker after a sentence boundary must start with a timestamp, honorific, or capitalised name. */
const INLINE_SPEAKER_RE =
  /^((?:\[?\d{1,2}:\d{2}(?::\d{2})?(?:\s*[APap][Mm])?(?:,\s*\d{1,2}[/-]\d{1,2}[/-]\d{2,4})?\]?[ \t]+|\[?\d{1,2}[/-]\d{1,2}[/-]\d{2,4},?\s*\d{1,2}:\d{2}(?::\d{2})?(?:\s*[APap][Mm])?\]?[ \t]+(?:-[ \t]+)?)?((?:(?:Dr|Mr|Mrs|Ms|Prof)\.[ \t]+)?[A-Z][\w'’.-]*(?: [A-Z][\w'’.-]*){0,2}(?:[ \t]+\([^()\n:]{1,40}\))?))[ \t]*:[ \t]+(?=\S)/;

const PHASE_HEADING_RE = /^(?:phase|version|stage|release)[-–](?:\d+|one|two|three|ii|iii)$/i;

const INLINE_SENTENCE_BOUNDARY_RE = /(?<!\b(?:Dr|Mr|Mrs|Ms|Prof|Rs|vs|VS|etc|ETC))[.!?।。！？]+[ \t]+/g;

const FIELD_LABEL_PREFIX_RE = /^(?:[*_]{0,2})([A-Za-z][A-Za-z0-9 /\-'.]{0,28}?)(?:[*_]{0,2})\s*:(?:\s+|$)/;

/** Detects a semantic commercial/spec field label at the start of a cleaned clause (without stripping it). */
export function detectFieldLabel(cleanText: string): string | undefined {
  const t = cleanText.trim();
  const m = FIELD_LABEL_PREFIX_RE.exec(t);
  if (!m) return undefined;
  const rawLabel = m[1]!.trim();
  const norm = rawLabel.toLowerCase().replace(/\s+/g, ' ');
  const rest = t.slice(m[0].length).trim();
  if (FIELD_LABELS.has(norm) || MULTIWORD_FIELD_LABELS.has(norm)) return rawLabel;
  if (rawLabel.split(/\s+/).length <= 3 && LABEL_ANSWER_RE.test(rest)) return rawLabel;
  return undefined;
}

const SENTENCE_SEP = /\.{3}|…|(?<!\b(?:Dr|Mr|Mrs|Ms|Prof|Rs|vs|VS|etc|ETC))[.!?।。！？]+(?=\s|$)|\n+/g;
const CLAUSE_SEP =
  /;|\bbut\b(?<!\b(?:anything|everything|all|nothing)\s{1,3}but)|\bhowever\b|\balthough\b|\bthough\b|\bwhereas\b|\blekin\b|\bmagar\b|\bkintu\b|\bparantu\b|,\s+(?=par\s)|—|(?<=\s)–(?=\s)|(?=\brather than\b|\binstead of\b)|,\s+(?=(?:just|only|instead|rather|include|add|build|make|create|design|use)\b)|,\s+(?=no\s+(?!(?:later|more|less|matter|one|rush|hurry|worries|problem|doubt|wait|need)\b)[a-z][\w-]*(?:\s+[a-z][\w-]*)?\s*(?:[,.;!)]|$))|(?:,|\band\b)\s+(?=(?:we|i|you|they|he|she|the client)\b)(?!(?:we|i)\s+(?:think|guess|suppose|believe)\s*,)/gi;
const PHASE_LEAD_RE =
  /^(?:for\s+(?:this|the|our)\s+(?:release|version|phase|stage|round|sprint|launch|mvp|v1|first\s+(?:version|release|phase))|in\s+(?:this\s+(?:release|version|phase|stage)|v1|version\s*1|phase\s*(?:1|one|i)|the\s+first\s+(?:version|release|phase))|at\s+launch|for\s+(?:now|v1|phase\s*1|launch)|on\s+launch|this\s+(?:release|version|time|phase))$/i;
const PHRASE_SEP = /(?:(?<!\d),|,(?!\d))|\band\b|&|\bplus\b|\bwith\b|\balso\b|\bas well as\b|\bor\b|\/|—|–|:|\(|\)/gi;

export function segment(text: string): Structure {
  const speakerMeta = findSpeakers(text);
  const speakers: Range[] = speakerMeta.map(({ start, end }) => ({ start, end }));
  const sentences: Range[] = [];
  const sentenceSpeakers: (SpeakerMatch | null)[] = [];
  for (const r of splitRanges(text, { start: 0, end: text.length }, SENTENCE_SEP)) {
    const sp = speakerMeta.find((x) => x.start >= r.start && x.start < r.end && !text.slice(r.start, x.start).trim()) ?? null;
    const clean = sp ? { start: Math.max(r.start, sp.end), end: r.end } : r;
    if (text.slice(clean.start, clean.end).trim()) {
      sentences.push(clean);
      sentenceSpeakers.push(sp);
    }
  }
  const clauses: Range[] = [];
  for (const s of sentences) clauses.push(...splitClauses(text, s));
  const breaks: PhraseBreak[] = [];
  PHRASE_SEP.lastIndex = 0;
  for (const m of text.matchAll(PHRASE_SEP)) {
    const token = m[0].toLowerCase();
    const type: BreakType = token === ',' ? 'comma' : token === 'and' || token === '&' || token === 'plus' ? 'and' : token === 'or' || token === '/' ? 'or' : 'other';
    breaks.push({ start: m.index, end: m.index + m[0].length, type });
  }
  return { text, speakers, speakerMeta, sentenceSpeakers, sentences, clauses, breaks };
}

function findSpeakers(text: string): SpeakerMatch[] {
  const out: SpeakerMatch[] = [];
  let lineStart = 0;
  const rawLines = text.split('\n');
  for (const rawLine of rawLines) {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    // 1. Line-start speakers (allows lowercase chat handles like "sarah:" and "me:")
    const m = SPEAKER_RE.exec(line);
    if (m) {
      const fullLead = (m[2] ?? '').trim();
      // "Karthik (CleanShield Hyd):" — the business in brackets is not part of the person's name.
      const name = (m[3] ?? '').trim().replace(/\s*\([^()]*\)$/, '');
      const cleaned = name.replace(/^(?:Dr|Mr|Mrs|Ms|Prof)\.\s+/i, '');
      const first = cleaned.split(' ')[0]!.toLowerCase().replace(/[.']/g, '');
      const rest = firstSentenceTail(line.slice(m[0].length));
      const restWords = rest.split(/\s+/).filter(Boolean).length;
      const isChatRoleSpeaker = /^(?:client|customer|founder|owner|manager|designer|developer|lead)$/i.test(name) && restWords >= 4;
      const hasTimestamp = /\d{1,2}:\d{2}/.test(fullLead);
      const isLabel =
        PHASE_HEADING_RE.test(name) ||
        (!isChatRoleSpeaker && (FIELD_LABELS.has(first) || FIELD_LABELS.has(name.toLowerCase()) || MULTIWORD_FIELD_LABELS.has(name.toLowerCase()))) ||
        /^(?:not |out of |no )/i.test(name) ||
        /[*_`]/.test(fullLead) ||
        (!hasTimestamp && LABEL_ANSWER_RE.test(rest));
      const twoLowerWords = /^[a-z]+ [a-z]/.test(cleaned);
      if (!isLabel && !twoLowerWords && name.length <= 30) {
        const start = lineStart + (m[1]?.length ?? 0);
        const colon = m[0].lastIndexOf(':');
        out.push({ start, end: lineStart + colon + 1, name });
      }
    }

    // 2. Inline mid-line speaker turns after sentence punctuation ("Rina: ... Omar: ...")
    INLINE_SENTENCE_BOUNDARY_RE.lastIndex = 0;
    for (const b of line.matchAll(INLINE_SENTENCE_BOUNDARY_RE)) {
      const pos = b.index + b[0].length;
      const tail = line.slice(pos);
      const im = INLINE_SPEAKER_RE.exec(tail);
      if (!im) continue;
      const fullLead = (im[1] ?? '').trim();
      const name = (im[2] ?? '').trim();
      const cleaned = name.replace(/^(?:Dr|Mr|Mrs|Ms|Prof)\.\s+/i, '');
      const first = cleaned.split(' ')[0]!.toLowerCase().replace(/[.']/g, '');
      const rest = firstSentenceTail(tail.slice(im[0].length));
      const restWords = rest.split(/\s+/).filter(Boolean).length;
      const isChatRoleSpeaker = /^(?:client|customer|founder|owner|manager|designer|developer|lead)$/i.test(name) && restWords >= 4;
      const isAllCapsAcronym = /^[A-Z]{2,5}$/.test(cleaned);
      const isLabel =
        PHASE_HEADING_RE.test(name) ||
        (!isChatRoleSpeaker && (FIELD_LABELS.has(first) || FIELD_LABELS.has(name.toLowerCase()) || MULTIWORD_FIELD_LABELS.has(name.toLowerCase()))) ||
        NON_SPEAKER_LEAD.has(first) ||
        isAllCapsAcronym ||
        /^(?:not |out of |no )/i.test(name) ||
        /[*_`]/.test(fullLead) ||
        LABEL_ANSWER_RE.test(rest);
      if (!isLabel && name.length <= 30 && restWords >= 2) {
        const start = lineStart + pos;
        const colon = im[0].lastIndexOf(':');
        const end = lineStart + pos + colon + 1;
        if (!out.some((x) => start < x.end && end > x.start)) {
          out.push({ start, end, name });
        }
      }
    }

    lineStart += rawLine.length + 1;
  }
  out.sort((a, b) => a.start - b.start);
  return out;
}

/**
 * Closed-class words a sentence cannot end on. A line that ends on one of these was wrapped mid-sentence
 * (an email or a chat box breaking "must be able to / reserve a wheel").
 */
const WRAP_TAIL_WORDS = new Set([
  'a', 'an', 'the', 'to', 'of', 'for', 'with', 'and', 'or', 'but', 'nor', 'in', 'on', 'at', 'by', 'from', 'into',
  'onto', 'about', 'than', 'as', 'our', 'my', 'your', 'their', 'its', 'his', 'her', 'this', 'that', 'these',
  'those', 'be', 'been', 'is', 'are', 'was', 'were', 'will', 'would', 'can', 'could', 'should', 'must', 'may',
  'might', 'shall', 'able', 'have', 'has', 'had', 'not', 'so', 'if', 'when', 'which', 'who', 'where', 'some',
  'any', 'each', 'every', 'also', 'very', 'more', 'most', 'up', 'out',
]);
const BULLET_LEAD_RE = /^\s*(?:[-*•–·]|\d{1,2}[.)]|[a-z][.)](?=\s))\s*/;
const LABEL_LEAD_RE = /^[\p{L}][\p{L}\p{N} /'&-]{0,28}:(?:\s|$)/u;
/** Hindi/Hinglish sentence-final verbs and endings (SOV): an unpunctuated chat line ending on one is complete, not soft-wrapped. */
const HINGLISH_SENTENCE_END_RE =
  /\b(?:(?:chahiye|chahie|chaiye)(?:\s+(?:abhi|bas|sirf|hi|bhi))?|karenge|karunga|karungi|karna|karo|kar\s+do|kar\s+dena|hoga|hogi|honge|hai|hain|lenge|lunga|lungi|denge|dunga|dungi|dekhenge|sochenge|batayenge|bataunga|rakhna|lagana|banwana|daalna|dalna|nahi|nahin|nhi)(?:\s+(?:bhai|yaar|bro|pls|please|ji))?$/i;
/** A wrapped line is long enough to be prose; short unpunctuated lines are list items ("contact form", "blog"). */
const PROSE_LINE_CHARS = 40;

/**
 * Returns `text` with every soft-wrapped line break replaced by a space, keeping the same length so that
 * all offsets stay valid against the original. A break is soft only when the line before it carries no
 * sentence-ending punctuation, the next line continues in lower case (not a bullet, label or speaker turn),
 * and the line before reads as wrapped prose: at least 40 characters, or three or more words ending on a word a sentence
 * cannot end on. Blank lines, bullets, field labels and speaker turns always stay hard breaks.
 */
export function unwrapSoftBreaks(text: string): string {
  if (!text.includes('\n')) return text;
  const speakerStarts = new Set(findSpeakers(text).map((s) => s.start));
  let out = '';
  let lineStart = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch !== '\n') { out += ch; continue; }
    const hasCr = i > 0 && text[i - 1] === '\r';
    const prevLine = text.slice(lineStart, hasCr ? i - 1 : i);
    lineStart = i + 1;
    if (isSoftBreak(text, prevLine, i + 1, speakerStarts)) {
      out = hasCr ? out.slice(0, -1) + '  ' : out + ' ';
    } else {
      out += '\n';
    }
  }
  return out;
}

/**
 * Produces a normalised reading copy where every soft break (LF or CRLF) is a single space and
 * every hard CRLF/CR break is a single LF, plus an exact reading-index -> original-offset map
 * (`map` is null when `text` has no `\r` and offsets are already 1:1).
 *
 * This guarantees Windows CRLF inputs parse identically to LF inputs (never creating double spaces
 * that break multi-word patterns or leaving trailing `\r` on hard breaks) while every span maps
 * back to exact verbatim UTF-16 offsets in `text`.
 */
/** Invisible marks that phones, WhatsApp, browsers and Word leave in copied text. */
const INVISIBLE_RE = /[\u00ad\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/;
/**
 * Emoji and their modifiers (variation selectors, skin tones, keycap marks). A sentence that starts with
 * "🔥 If budget allows" must read as starting with "If", so they are dropped like invisible marks.
 */
const EMOJI_RE = /^(?:\p{Extended_Pictographic}|[\u{1F3FB}-\u{1F3FF}\u{1F1E6}-\u{1F1FF}\uFE0E\uFE0F\u20E3])$/u;
const EMOJI_TRIGGER_RE = /\p{Extended_Pictographic}/u;
/** Unicode spaces the rules' literal spaces would not match (no-break, narrow, thin, ideographic). */
const ODD_SPACE_RE = /[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/;
const QUOTE_FOLD: Record<string, string> = {
  '\u2018': "'", '\u2019': "'", '\u201a': "'", '\u201b': "'", '\u2032': "'", '\u02bc': "'",
  '\u201c': '"', '\u201d': '"', '\u201e': '"', '\u201f': '"', '\u2033': '"',
};
const FOLD_TRIGGER_RE = /[\u00ad\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000\u2018\u2019\u201a\u201b\u2032\u02bc\u201c-\u201f\u2033]/;

/**
 * Folds pasted text into what the rules expect from typed text: curly quotes become straight ones
 * ("don’t" reads as "don't"), odd Unicode spaces become plain spaces, and invisible marks (zero-width
 * spaces and joiners, direction marks, byte-order marks, soft hyphens) are dropped, or become a space when
 * they were the only thing between two words. `map[i]` is the index in `text` of reading character `i`
 * (with `map[length]` = `text.length`), so every quote is still sliced verbatim from the original.
 */
export function foldPaste(text: string): { text: string; map: number[] | null } {
  if (!FOLD_TRIGGER_RE.test(text) && !EMOJI_TRIGGER_RE.test(text)) return { text, map: null };
  const out: string[] = [];
  const map: number[] = [];
  const dropped = (ch: string) => INVISIBLE_RE.test(ch) || EMOJI_RE.test(ch);
  for (let i = 0; i < text.length;) {
    const cp = text.codePointAt(i)!;
    const width = cp > 0xffff ? 2 : 1;
    const ch = text.slice(i, i + width);
    if (dropped(ch)) {
      // Dropped, or a single space when an emoji was the only thing between two words ("ok👍thanks"). An invisible
      // mark inside a word is only dropped: "Per\u200Chaps" and "prob\u00ADably" read as the words they show (tester report).
      const prev = out[out.length - 1];
      let j = i + width;
      let emoji = EMOJI_RE.test(ch);
      while (j < text.length) {
        const ncp = text.codePointAt(j)!;
        const nch = text.slice(j, j + (ncp > 0xffff ? 2 : 1));
        if (!dropped(nch)) break;
        if (EMOJI_RE.test(nch)) emoji = true;
        j += nch.length;
      }
      const next = text[j];
      if (emoji && prev !== undefined && next !== undefined && !/\s/.test(prev) && !/\s/.test(next)) {
        out.push(' ');
        map.push(i);
      }
      i = j;
      continue;
    }
    for (let k = 0; k < width; k++) {
      const unit = text[i + k]!;
      out.push(width === 1 ? (ODD_SPACE_RE.test(unit) ? ' ' : (QUOTE_FOLD[unit] ?? unit)) : unit);
      map.push(i + k);
    }
    i += width;
  }
  map.push(text.length);
  return { text: out.join(''), map };
}

export function unwrapForReading(text: string): { text: string; map: number[] | null } {
  // Odd spaces and invisible marks (NBSP, zero-width space, BOM) are left to foldPaste, which drops a
  // zero-width mark instead of turning it into a second space ("If\u200b there" must read "If there").
  if (!text.includes('\n') && !text.includes('\r')) return { text, map: null };
  if (!text.includes('\r')) return { text: unwrapSoftBreaks(text), map: null };
  const speakerStarts = new Set(findSpeakers(text).map((s) => s.start));
  const chars: string[] = [];
  const map: number[] = [];
  let lineStart = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '\r') {
      const hasLf = i + 1 < text.length && text[i + 1] === '\n';
      const prevLine = text.slice(lineStart, i);
      const nextStart = hasLf ? i + 2 : i + 1;
      lineStart = nextStart;
      chars.push(hasLf && isSoftBreak(text, prevLine, nextStart, speakerStarts) ? ' ' : '\n');
      map.push(i);
      if (hasLf) i++;
      continue;
    }
    if (ch === '\n') {
      const prevLine = text.slice(lineStart, i);
      const nextStart = i + 1;
      lineStart = nextStart;
      chars.push(isSoftBreak(text, prevLine, nextStart, speakerStarts) ? ' ' : '\n');
      map.push(i);
      continue;
    }
    chars.push(ch);
    map.push(i);
  }
  map.push(text.length);
  return { text: chars.join(''), map };
}

function isSoftBreak(text: string, prevLine: string, nextStart: number, speakerStarts: Set<number>): boolean {
  const prev = prevLine.trimEnd();
  if (!prev.trim()) return false;
  if (/[.!?:;…]["'”’)\]]*$/.test(prev)) return false;
  let p = nextStart;
  while (p < text.length && (text[p] === ' ' || text[p] === '\t')) p++;
  const first = text[p];
  if (!first || !/[\p{L}\p{N}₹$€£]/u.test(first)) return false;
  if (speakerStarts.has(p) || speakerStarts.has(nextStart)) return false;
  const lineEnd = text.indexOf('\n', p);
  const nextLine = text.slice(p, lineEnd === -1 ? text.length : lineEnd).replace(/\r$/, '');
  if (BULLET_LEAD_RE.test(nextLine) || LABEL_LEAD_RE.test(nextLine)) return false;
  const content = prev.replace(BULLET_LEAD_RE, '');
  // A standalone negation governs the next line, even a capitalised feature.
  // "Login: No" is already a complete answer and must not negate its neighbour.
  if (/^(?:please\s+)?(?:no|without|(?:do not|don't) (?:include|add|want))$/i.test(content.trim())) return true;
  const words = content.trim().split(/\s+/);
  const lastWord = (/([\p{L}']+)[^\p{L}']*$/u.exec(content)?.[1] ?? '').toLowerCase();
  const tailWrap = words.length >= 3 && WRAP_TAIL_WORDS.has(lastWord);
  if (tailWrap && /[\p{N}₹$€£]/u.test(first)) return true;
  if (!/\p{Ll}/u.test(first)) return false;
  if (HINGLISH_SENTENCE_END_RE.test(content)) return false;
  if (content.length >= PROSE_LINE_CHARS) return true;
  // One or two words on a line is a list item ("About", "home page"), whatever the word.
  return tailWrap;
}

/** Slices up to the end of the current sentence on the same line, for label-answer checks. */
function firstSentenceTail(s: string): string {
  const m = /(?<!\b(?:Dr|Mr|Mrs|Ms|Prof|Rs|vs|VS|etc|ETC))[.!?]+(?=\s|$)/.exec(s);
  return (m ? s.slice(0, m.index) : s).trim();
}

/** Splits a sentence into clauses without detaching short phase leads ("For this release, only export invoices"). */
function splitClauses(text: string, range: Range): Range[] {
  const out: Range[] = [];
  const slice = text.slice(range.start, range.end);
  let cursor = 0;
  CLAUSE_SEP.lastIndex = 0;
  for (const m of slice.matchAll(CLAUSE_SEP)) {
    if (m[0].trimStart().startsWith(',')) {
      const beforeText = text.slice(range.start + cursor, range.start + m.index).trim();
      if (PHASE_LEAD_RE.test(beforeText)) continue;
    }
    const piece = { start: range.start + cursor, end: range.start + m.index };
    if (text.slice(piece.start, piece.end).trim()) out.push(piece);
    cursor = m.index + m[0].length;
  }
  const last = { start: range.start + cursor, end: range.end };
  if (text.slice(last.start, last.end).trim()) out.push(last);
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
  const leadCheck = /^\[[ xX]\]\s*/.exec(text.slice(start, end));
  if (leadCheck) start += leadCheck[0].length;
  while (start < end && /[\s,;:—–\-•*(]/.test(text[start]!)) start++;
  while (end > start && /[\s,;:—–\-•*)]/.test(text[end - 1]!)) end--;
  return { start, end };
}
