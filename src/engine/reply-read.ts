/**
 * Round 3 · Improvement 1 — reading one client reply, line by line and clause by clause.
 *
 * Pure helpers for reply.ts. Everything here works on the reply text and returns exact offsets into it, so
 * every quote built from these ranges is a verbatim slice. Reuses the engine's own parsers wherever one
 * exists: the speaker and field-label parser (segment.ts), later-phase cues (scope.ts), the money role
 * classifier (extract.ts), handoff wording (interpret.ts), chrono day-first dates and the item lexicon
 * through `analyze` (the rules engine itself) on the clause.
 */
import * as chrono from 'chrono-node';
import { analyze } from './analyze';
import { classifyMonetaryRole } from './extract';
import { isHandoff } from './interpret';
import { findCues } from './scope';
import { detectFieldLabel, segment } from './segment';
import type { DecisionKey, Finding, MonetaryRole } from './types';

export interface Range {
  start: number;
  end: number;
}

/* --------------------------------------------------------------------------------------------- lines */

export interface ReplyLine extends Range {
  /** Where the reply starts after any chat prefix, bullet, question number or field label. */
  bodyStart: number;
  /** The question number the line starts with ("2." "2)" "2 -" "Q2" "#2"), when there is one. */
  number?: number;
  /** The decision a field label names ("Budget: 40k"), when there is one. */
  labelDecision?: DecisionKey;
}

const TIMESTAMP_RE = /^\[?\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?\]?\s*(?:[-–]\s+)?|^\[\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?\]\s*/i;
const BULLET_RE = /^(?:[-*•·–]\s+)/;
const NUMBER_RE = /^(?:(?:q|que|question)\s*\.?\s*|#\s*)?(\d{1,2})(?=[^\d]|$)/i;

const LABEL_DECISION: [RegExp, DecisionKey][] = [
  [/^(?:budget|price|cost|pricing|project budget|total budget|target budget|fee)$/i, 'budget'],
  [/^(?:deadline|launch|launch date|go-live date|date|timeline|delivery|delivery date|target date|due date|live)$/i, 'deadline'],
  [/^(?:pages?|screens?|sections?)$/i, 'pages'],
  [/^(?:platform|tech|stack|tech stack|technology|cms|framework)$/i, 'platform'],
  [/^(?:hosting|domain|host)$/i, 'hosting'],
  [/^(?:content|copy|text|wording)$/i, 'content'],
  [/^(?:photos?|images?|logo|assets|brand|colou?rs|fonts|style|theme)$/i, 'assets'],
  [/^(?:integrations?|payments?|payment gateway|checkout)$/i, 'integrations'],
  [/^(?:features?|core features)$/i, 'features'],
  [/^(?:not needed|not required|not wanted|not included|out of scope|exclusions?|excluded|exclude|skip)$/i, 'exclusions'],
  [/^(?:acceptance|acceptance criteria|sign-off|signoff|approval)$/i, 'acceptance'],
  [/^(?:deliverable|deliverables|project)$/i, 'deliverable'],
];

/** Each non-empty line of the reply with the position where the client's own words start. */
export function parseLines(text: string): ReplyLine[] {
  const lines: ReplyLine[] = [];
  const re = /[^\r\n]+/g;
  for (let m = re.exec(text); m !== null; m = re.exec(text)) {
    const raw = m[0];
    const lead = raw.length - raw.trimStart().length;
    const body = raw.trim();
    if (!body) continue;
    const start = m.index + lead;
    const end = start + body.length;
    let at = 0; // offset inside `body`
    // Chat prefix: the engine's own speaker parser (shared with field labels), then a bare timestamp.
    const speaker = segment(body).speakerMeta.find((s) => !body.slice(0, s.start).trim());
    if (speaker) at = speaker.end;
    else {
      const ts = TIMESTAMP_RE.exec(body);
      if (ts) at = ts[0].length;
    }
    at += body.slice(at).length - body.slice(at).trimStart().length;
    const bullet = BULLET_RE.exec(body.slice(at));
    if (bullet) at += bullet[0].length;
    const line: ReplyLine = { start, end, bodyStart: start + at };
    const n = readNumberMarker(body.slice(at));
    if (n) {
      line.number = n.number;
      at += n.length;
      line.bodyStart = start + at;
    }
    const rest = body.slice(at);
    const label = detectFieldLabel(rest);
    if (label) {
      const colon = rest.indexOf(':');
      const decision = LABEL_DECISION.find(([re]) => re.test(label.trim()))?.[1];
      if (colon >= 0 && decision) {
        line.labelDecision = decision;
        const skip = colon + 1 + (rest.slice(colon + 1).length - rest.slice(colon + 1).trimStart().length);
        line.bodyStart = start + at + skip;
      }
    }
    if (line.bodyStart >= end) {
      // A bare "2." with nothing after it: keep the whole line visible as one fragment.
      line.bodyStart = start;
      delete line.number;
    }
    lines.push(line);
  }
  return lines;
}

/** "2." "2)" "2:" "2 -" "Q2" "#2" at the start of a line. "2.5L" and "10 Dec" are not markers. */
function readNumberMarker(s: string): { number: number; length: number } | null {
  const m = NUMBER_RE.exec(s);
  if (!m) return null;
  const prefixed = /^(?:q|que|question|#)/i.test(m[0]);
  const after = s.slice(m[0].length);
  const sep = /^(?:\s*[.)\]:](?!\d)|\s+[-–—](?=\s|$)|:)\s*/.exec(after) ?? (prefixed ? /^\s+/.exec(after) : null);
  if (!sep) return null;
  const length = m[0].length + sep[0].length;
  if (length >= s.trimEnd().length) return null;
  return { number: Number(m[1]), length };
}

/* ---------------------------------------------------------------------------------------- fragments */

/** A clause of the reply, with exact offsets (trimmed of surrounding space). */
export interface Fragment extends Range {
  text: string;
}

const CLAUSE_START_RE = /^(?:and\s+)?(?:maybe|perhaps|probably|possibly|but|so|because|since|as|first|then|also|we|i|it|they|that|which|this|the|our|my|let\s+me|not|no|only|just|if|once|after|before|until|for\s+now|till|later|please|can|will|would|should|still|otherwise)\b/i;

/**
 * Splits the client's words into sentences, then clauses: at full stops, semicolons, "but", a comma before a
 * new clause, and "and we/I/it…". A list ("UPI, cards and netbanking") stays whole.
 */
export function splitFragments(text: string, from: number, to: number): Fragment[] {
  const cuts: number[] = [];
  const body = text.slice(from, to);
  const sentenceEnd = /(?<!\b(?:Dr|Mr|Mrs|Ms|Rs|Prof|vs|etc|eg|ie))(?:\.{3}|…|[.!?।]+)(?=\s|$)/g;
  for (const m of body.matchAll(sentenceEnd)) cuts.push(m.index + m[0].length);
  for (const m of body.matchAll(/;/g)) cuts.push(m.index + 1);
  for (const m of body.matchAll(/,/g)) {
    const next = body.slice(m.index + 1);
    if (CLAUSE_START_RE.test(next.trimStart())) cuts.push(m.index + 1);
  }
  for (const m of body.matchAll(/\s+(?=(?:but|however)\s)/gi)) cuts.push(m.index);
  for (const m of body.matchAll(/\s+(?=(?:and|also|so)\s+(?:we|i|they|it|our|my|please|let|can)\b)/gi)) cuts.push(m.index);
  // "yes to reviews and no to the newsletter": a second answer opens with its own yes or no and a preposition.
  for (const m of body.matchAll(/\s+(?=(?:and\s+|but\s+|also\s+)?(?:yes|yeah|yep|no|nope|nah)\s+(?:to|for|about)\s)/gi)) if (m.index > 0) cuts.push(m.index);
  const points = [...new Set([0, ...cuts, body.length])].sort((a, b) => a - b);
  const out: Fragment[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const raw = body.slice(points[i]!, points[i + 1]!);
    const lead = raw.length - raw.trimStart().length;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const start = from + points[i]! + lead;
    const text = trimmed.replace(/[\s,;]+$/, '');
    if (!text) continue;
    out.push({ start, end: start + text.length, text });
    continue;
    out.push({ start, end: start + trimmed.length, text: trimmed });
  }
  return out;
}

/* ----------------------------------------------------------------------------------- word cues, tokens */

/** Words that name a decision, most specific first. Used on a question and, more loosely, on a clause. */
const DECISION_WORDS: [DecisionKey, RegExp][] = [
  ['exclusions', /\b(?:anything\s+(?:that\s+)?you\s+(?:do\s+not|don'?t)\s+want|out\s+of\s+scope|(?:do\s+not|don'?t)\s+want\b|not\s+(?:be\s+)?included|leave\s+out|exclude)\b/i],
  ['budget', /\b(?:budget|costs?|pric(?:e|es|ing)|spend|how\s+much|rupees?|inr|quote|afford|lakhs?|lacs?)\b|₹/i],
  ['deadline', /\b(?:deadline|launch\s+date|go[- ]?live|due\s+date|what\s+date|which\s+date|when\b|by\s+when|dates?\b|timeline|live\s+by|need\s+it\s+live|be\s+live)\b/i],
  ['pages', /\b(?:pages?|screens?|sitemap)\b/i],
  ['hosting', /\b(?:hosting|hosted|domain|ssl|servers?)\b/i],
  ['integrations', /\b(?:gateways?|payment\s+methods?|third[- ]party|integrat\w*|connect(?:ed|ing)?\b|apis?\b|courier|crm|razorpay|stripe|upi|paypal|zapier|mailchimp|calendly|google\s+maps|sms|shipping)\b/i],
  ['platform', /\b(?:platforms?|wordpress|webflow|shopify|wix|squarespace|tech(?:nology)?|stack|android|ios|iphone|framework|cms|react|flutter)\b/i],
  ['assets', /\b(?:logo|photos?|images?|pictures?|brand\w*|colou?rs?|fonts?|videos?|footage|graphics|artwork|illustrations?)\b/i],
  ['content', /\b(?:text|copy|content|wording|written|descriptions?|articles?|translations?|languages?)\b/i],
  ['acceptance', /\b(?:sign[- ]?off|approv\w+|revisions?|rounds?\s+of\s+changes|acceptance|definition\s+of\s+done|finished|testing)\b/i],
  ['deliverable', /\bwhat\s+(?:exactly\s+)?(?:should|are\s+we|do\s+you\s+want\s+us\s+to)\s+(?:be\s+)?build|\btype\s+of\s+(?:site|website)|\bwhat\s+kind\s+of\s+(?:site|website|app)\b/i],
  ['features', /\b(?:do\s+you\s+want|should\s+(?:it|the|customers?|users?|visitors?)|include|support|features?|let\s+(?:customers?|users?)|option\s+to|ability|pay\b|payments?|checkout|cart|booking|login|search|blog|forms?|reviews?|discounts?|codes?|export|notifications?|chat)\b/i],
];

/** The decision a question or clause is about, from its words; undefined when none fit. */
export function inferDecision(text: string): DecisionKey | undefined {
  for (const [key, re] of DECISION_WORDS) if (re.test(text)) return key;
  return undefined;
}

const STOP = new Set((
  'a an the and or of for to in on at by with from is are was were be been it its this that these those we you i our your my me they their them can could should would will shall do does did have has had '
  + 'not no yes ok okay please pls just also too as well so if then than but about into up out over some any all more most like want need needs required fine good great now first version launch site website '
  + 'app page pages which what who how when where why there here use used using go going get got let lets send sent give think best whatever'
).split(' '));

/** Content words of a text, lightly stemmed, for relating a reply clause to a question or a finding. */
export function tokens(text: string): string[] {
  const out: string[] = [];
  for (const w of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (!w || STOP.has(w) || w.length < 2) continue;
    let t = w;
    if (t.length > 6 && t.endsWith('ment')) t = t.slice(0, -4);
    else if (t.length > 4 && t.endsWith('ies')) t = `${t.slice(0, -3)}y`;
    else if (t.length > 3 && t.endsWith('es') && /(?:ss|sh|ch|x)es$/.test(t)) t = t.slice(0, -2);
    else if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss')) t = t.slice(0, -1);
    out.push(t);
  }
  return out;
}

export function overlapCount(a: string[], b: string[]): number {
  const set = new Set(b);
  let n = 0;
  for (const t of new Set(a)) if (set.has(t)) n++;
  return n;
}

/* ----------------------------------------------------------------------------------- yes, no, thanks */

const AFFIRM_RE = /^(?:yes|yeah|yep|yup|ya|yea|haan|han|ji|ok(?:ay)?|k|sure|sure thing|sounds good|fine|correct|right|absolutely|definitely|agreed|go ahead|go for it|done|confirmed|👍|✅|✔️)(?![\p{L}\p{N}])[\s,.!:;-]*/iu;
const DENY_RE = /^(?:no|nope|nah|nahi|nahin|not needed|not required)(?![\p{L}\p{N}])[\s,.!:;-]*$/iu;
const GREETING_RE = /^(?:hi|hello|hey|hii+|dear\b[^,.!]*|good\s+(?:morning|evening|afternoon|night)|thanks?(?:\s+a\s+lot|\s+so\s+much)?|thank\s+you(?:\s+so\s+much)?|thx|regards|best\s+regards|cheers|noted|got\s+it|great|awesome|perfect|nice|cool|super|ok\s+thanks?|okay\s+thanks?|will\s+do|take\s+care|bye|cheerio|🙏|😊|👌|🙂|😀|😁|😄|🙌|👏|❤️)[\s,.!:;-]*(?:\p{Extended_Pictographic}|\s)*$/iu;

/** The leading yes-word of a clause, with what follows it. */
export function leadingAffirm(s: string): { length: number } | null {
  const m = AFFIRM_RE.exec(s);
  return m ? { length: m[0].length } : null;
}

const POLAR_PREP_RE = /^(?:to|for|about|on|with)\s+/i;
const POLAR_SKIP_RE = /^(?:now|the\s+(?:moment|time\s+being|first|initial|launch|rest|same|above|lot)|first|initial|this\s+time|launch|start(?:ers)?|v1|mvp|all|both|everything|everyone|that|this|it|these|those|sure|real|good|a\s+(?:while|bit))(?![\p{L}\p{N}])/iu;

/**
 * "Yes to reviews", "yes for the blog", "fine with UPI": a yes-word, a preposition, then what the client agrees to.
 * Returns that object as the client wrote it (trailing punctuation and emoji dropped), or null for "yes for now",
 * "yes to all" and other wording that names no item.
 */
export function readPolarObject(s: string): string | null {
  const aff = leadingAffirm(s.trim());
  if (!aff) return null;
  const rest = s.trim().slice(aff.length);
  const prep = POLAR_PREP_RE.exec(rest);
  if (!prep) return null;
  const obj = rest.slice(prep[0].length).replace(/[\p{Extended_Pictographic}\uFE0F\u200D"'“”‘’.,;:!?\s-]+$/u, '').replace(/^["“”‘]+/, '').trim();
  if (!/[\p{L}\p{N}]/u.test(obj) || POLAR_SKIP_RE.test(obj)) return null;
  return obj;
}

export function isBareNo(s: string): boolean {
  return DENY_RE.test(s.trim());
}

export function isGreeting(s: string): boolean {
  const t = s.trim();
  if (!/[\p{L}\p{N}]/u.test(t)) return !/(?:👍|✅)/u.test(t);
  return GREETING_RE.test(t);
}

/** Only a yes-word (or a thumbs-up) with nothing about what it agrees to. */
export function isBareYes(s: string): boolean {
  const a = leadingAffirm(s.trim());
  return Boolean(a) && a!.length >= s.trim().length;
}

/** "Whatever you think is best": the client hands the choice over. */
export const DELEGATE_RE = /\b(?:whatever\s+(?:you|u)\s+(?:think|feel|decide|prefer)|up\s+to\s+you|your\s+(?:call|choice|decision)|you\s+decide|as\s+you\s+(?:think|see)\s+fit|go\s+ahead\s+with\s+whatever|you\s+choose|surprise\s+me)\b/i;

/* -------------------------------------------------------------------------------------------- hedges */

/**
 * Doubt about the answer itself. "Will send" is a promise, not a hedge; "will confirm" is. Phase cues ("later",
 * "phase 2") are not here: they decide where an item goes, not whether it is wanted.
 */
const TENTATIVE_RE = /\b(?:maybe|perhaps|probably|possibly|might|may\s+be|may\s+(?:need|want|add|have|include|also)|not\s+(?:sure|certain|decided|final|confirmed)|unsure|undecided|yet\s+to\s+(?:decide|confirm|finali[sz]e)|haven'?t\s+(?:decided|finali[sz]ed|confirmed)|have\s+not\s+(?:decided|finali[sz]ed|confirmed)|don'?t\s+know|do\s+not\s+know|no\s+idea|idk|i\s+(?:think|guess|suppose|feel)|(?:will|shall|need\s+to|have\s+to|let\s+me|going\s+to|gotta|must)\s+(?:check|confirm|ask|discuss|decide|think|revert|clarify|finali[sz]e)|(?:will|shall|let\s+me|i'?ll|we'?ll)\s+(?:let\s+you\s+know|get\s+back|come\s+back|update\s+you)|(?:check|checking|confirm|confirming|discuss|discussing|ask(?:ing)?)\s+(?:with|my|the|our|him|her|them)\b|depends|tbd|tbc|shayad|pata\s+nahi|we'?ll\s+see|will\s+see|if\s+possible|ideally|hopefully|(?:can|could|may|might)\s+(?:go|stretch|extend)\s+(?:up\s+)?to|up\s+to|at\s+most|not\s+more\s+than|approx(?:imately)?\.?|roughly|around(?=\s*(?:[₹$€£]|\d))|about(?=\s*(?:[₹$€£]|\d))|or\s+so|something\s+like)\b/i;

export interface Hedge extends Range {
  text: string;
}

/** The first doubtful phrase in a clause (offsets are inside `s`). */
export function findHedge(s: string): Hedge | null {
  const m = TENTATIVE_RE.exec(s);
  if (!m) return null;
  // "up to you" and "at most" before a non-amount are not doubt about the answer.
  if (/^up\s+to$/i.test(m[0]) && /^\s+you\b/i.test(s.slice(m.index + m[0].length))) return null;
  return { start: m.index, end: m.index + m[0].length, text: m[0] };
}

/** A cap or approximate amount: "up to 50k", "around 40k", "can go up to 1.5L". Not "budget is 40k". */
export function isApproximateMoney(s: string): boolean {
  return /\b(?:(?:can|could|may|might)\s+(?:go|stretch|extend)\s+(?:up\s+)?to|up\s*to|upto|around|about|approx(?:imately)?\.?|roughly|or\s+so|somewhere\s+(?:around|near)|ballpark)\b/i.test(s);
}

/* ------------------------------------------------------------------------------------------- phase */

export interface LaterCue extends Range {
  text: string;
  conditional: boolean;
  timing: boolean;
}

/** A real "later / phase 2 / next year / not now" cue in the clause (scope.ts traps already removed). */
const LATER_LABEL_RE = /^(?:(?:stage|release|milestone|version|v)\s*(?:#|no\.?\s*)?(?:2|3|4|two|three|four|ii|iii|iv)|second\s+(?:stage|release|version)|next\s+(?:stage|release|version))\s*[:\-–—)]+\s*/i;

export function findLaterCue(s: string): LaterCue | null {
  const cues = findCues(s).cues.filter((c) => c.side === 'later');
  const c = cues.find((x) => !x.timing) ?? cues[0];
  if (!c) {
    // "Stage 2: reviews", "Release 3 - blog": a numbered label in front of the item is a later phase, whatever the project calls its phases.
    const label = LATER_LABEL_RE.exec(s);
    return label ? { start: 0, end: label[0].length, text: label[0].trim(), conditional: false, timing: false } : null;
  }
  return { start: c.start, end: c.end, text: s.slice(c.start, c.end), conditional: Boolean(c.conditional), timing: Boolean(c.timing) };
}

/** "Not in the first version", "not for now", "for now no X": out of the launch scope, not a later phase. */
export const LAUNCH_QUALIFIER_RE = /\b(?:for\s+now|at\s+the\s+moment|right\s+now|first\s+(?:version|release|launch|phase)|initial\s+(?:version|release|launch)|at\s+launch|this\s+time|to\s+start\s+with|for\s+the\s+moment|v1|mvp)\b/i;

/* ----------------------------------------------------------------------------------------- exclusion */

const EXCL_LEAD_RE = /^(?:(?:oh|and|also|so|well|ok|okay|actually|btw|please|pls|yes|haan|but|however|then|plus)\b[\s,]*)*(?:(?:we|i)\s+)?(?:(?:don'?t|do\s+not|dont)\s+(?:need|want|require)|no\s+need\s+(?:for|of|to\s+(?:add|have|include|build|make))|(?:skip|drop|remove|exclude|avoid|cancel|ignore|scrap|without|leave\s+out|forget(?:\s+about)?)|(?:not|no|nahi)(?!\s+(?:later|more|less|sure|decided|yet|idea|clue|rush|hurry|problem|worries|issue|doubt|matter|thanks)\b)(?:\s+(?:to|for|about)(?!\s+(?:now|the\s+(?:moment|time\s+being|first|initial)|first|initial|this\s+time|launch|start(?:ers)?|v1|mvp)\b))?)(?![\p{L}\p{N}'’])[\s,:-]*/iu;
const EXCL_TRAIL_RE = /\s+(?:(?:is|are|will\s+be|should\s+be|can\s+be|would\s+be)\s+)?(?:not\s+(?:needed|required|necessary|wanted|included|in\s+(?:the\s+)?(?:first|initial)\s+(?:version|release|launch|phase)|for\s+now|at\s+launch|this\s+time|in\s+scope)|(?:isn|aren)'?t\s+(?:needed|required|necessary)|skipped|dropped|out\s+of\s+scope|nahi\s+chahiye|nahin\s+chahiye|mat\s+\w+)\b/i;
const OBJ_NOISE_LEAD_RE = /^(?:(?:a|an|the|any|our|my|more|extra|that|this|these|those|need\s+for|a\s+need\s+for|the\s+need\s+for|to\s+(?:add|have|include|build|make)|to)\s+)+/i;
const OBJ_NOISE_TRAIL_RE = /\s*(?:[,.;!]|\b(?:for\s+now|at\s+launch|in\s+the\s+first\s+(?:version|release|launch|phase)|in\s+first\s+(?:version|release|launch|phase)|for\s+the\s+first\s+(?:version|release|launch|phase)|at\s+the\s+moment|right\s+now|this\s+time|to\s+start\s+with|initially|yet|please|pls|thanks|thank\s+you|needed|required|necessary|is\s+fine|is\s+ok|as\s+of\s+now|too|also|as\s+well|for\s+the\s+moment|in\s+v1)\b)\s*$/i;

export interface Exclusion {
  /** What is ruled out, as the client wrote it. */
  object: Range & { text: string };
  /** True for "not now / first version"; false for a flat "no blog". */
  forLaunchOnly: boolean;
}

/** Reads "no reviews for now", "skip the blog", "we don't need cards", "blog not in first version". */
export function readExclusion(s: string): Exclusion | null {
  let objStart = -1;
  let objEnd = s.length;
  const lead = EXCL_LEAD_RE.exec(s);
  const trail = EXCL_TRAIL_RE.exec(s);
  if (lead) {
    objStart = lead[0].length;
    if (trail && trail.index >= objStart) objEnd = trail.index;
  } else if (trail && trail.index > 0) {
    objStart = 0;
    objEnd = trail.index;
  } else return null;
  return trimObject(s, objStart, objEnd);
}

function trimObject(s: string, a: number, b: number): Exclusion | null {
  let start = a;
  let end = b;
  for (let guard = 0; guard < 6; guard++) {
    const piece = s.slice(start, end);
    const lead = OBJ_NOISE_LEAD_RE.exec(piece);
    if (lead) start += lead[0].length;
    const tail = OBJ_NOISE_TRAIL_RE.exec(s.slice(start, end));
    if (tail && tail[0].length > 0) end = start + tail.index;
    if (!lead && !tail) break;
  }
  // The object is the first phrase: "reviews for now" -> "reviews", "cards. thanks" -> "cards".
  const piece = s.slice(start, end);
  const cut = piece.search(/\s+(?:for\s+now|at\s+launch|in\s+the\s+first|in\s+first|because|since|as\s+|but\b|and\s+(?:we|i)\b)|[.;!?]/i);
  if (cut > 0) end = start + cut;
  while (end > start && /[\s,.;:!?-]/.test(s[end - 1]!)) end--;
  // Quote marks around the item and a trailing emoji are the client's decoration, not part of the item.
  const edge = /[\p{Extended_Pictographic}\uFE0F\u200D"'“”‘’\s]+$/u.exec(s.slice(start, end));
  if (edge && edge.index > 0) end = start + edge.index;
  while (start < end && /["“”‘]/.test(s[start]!)) start++;
  while (end > start && /[,.;:!?\s-]/.test(s[end - 1]!)) end--;
  if (!/[\p{L}\p{N}]/u.test(s.slice(start, end))) return null;
  const text = s.slice(start, end);
  return { object: { start, end, text }, forLaunchOnly: LAUNCH_QUALIFIER_RE.test(s) };
}

/* ------------------------------------------------------------------------------------------- money */

export interface MoneyHit extends Range {
  text: string;
  /** Rupees (or the stated currency's units), for comparing two amounts. */
  amount: number;
  role: MonetaryRole;
  hasCurrency: boolean;
  isRange: boolean;
}

const MULT: Record<string, number> = { k: 1e3, thousand: 1e3, l: 1e5, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, cr: 1e7, crore: 1e7, crores: 1e7, m: 1e6, mn: 1e6, million: 1e6 };
const MONEY_ITEM_RE = /(?:(₹|\brs\.?|\binr\b|\$|\busd\b|€|£)\s?)?(\d[\d,]*(?:\.\d+)?)(?:\s?(crores?|cr|lakhs?|lacs?|lac|thousand|million|mn|k|l|m)(?![\p{L}\p{N}]))?(?:\s?(?:rupees|rupee|rs\.?|inr|bucks)(?![\p{L}]))?/giu;
const NOT_MONEY_AFTER_RE = /^\s*(?:visitors?|users?|customers?|orders?|products?|photos?|pictures?|people|members?|views?|items?|skus?|followers?|subscribers?|downloads?|requests?|sessions?|pages?|rows?|students?|riders?|employees?|staff|days?|weeks?|months?|years?|hours?|minutes?|mins?|secs?|seconds?|px|kb|mb|gb|km|kg|%|sq|x\b)/i;

/** Amounts in a clause: "40k", "1.5L", "2.5 lakh", "₹60,000", "Rs. 50,000", "60000 rupees". */
export function findMoney(s: string): MoneyHit[] {
  const out: MoneyHit[] = [];
  for (const m of s.matchAll(MONEY_ITEM_RE)) {
    const cur = m[1];
    const digits = m[2]!;
    const unit = m[3]?.toLowerCase();
    const hasRupeeWord = /(?:rupees?|rs\.?|inr|bucks)\s*$/i.test(m[0]);
    const plain = digits.replace(/,/g, '');
    const big = /^\d{5,7}$/.test(plain) || (/,/.test(digits) && /^\d{1,3}(?:,\d{2,3})+$/.test(digits));
    if (!cur && !unit && !hasRupeeWord && !big) continue;
    if (!cur && unit === 'm' && !hasRupeeWord) continue;
    const before = s.slice(0, m.index);
    const after = s.slice(m.index + m[0].length);
    if (/\d[:/.-]\s*$/.test(before) || /^[:/]\d/.test(after) || /\b(?:version|v|room|flat|no\.?|phone|call|whatsapp|\+91)\s*$/i.test(before)) continue;
    if (!cur && NOT_MONEY_AFTER_RE.test(after) && unit !== undefined && /^(?:k|m|l|mn)$/.test(unit)) continue;
    if (plain.length >= 8 && !cur) continue;
    const value = Number(plain) * (unit ? (MULT[unit] ?? 1) : 1);
    if (!Number.isFinite(value) || value <= 0) continue;
    let end = m.index + m[0].length;
    let isRange = false;
    const rangeTail = /^\s?(?:-|–|—|to)\s?(?:₹|rs\.?|\$)?\s?\d[\d,]*(?:\.\d+)?\s?(?:crores?|cr|lakhs?|lacs?|lac|thousand|k|l)?(?![\p{L}\p{N}])/iu.exec(after);
    if (rangeTail) {
      end += rangeTail[0].length;
      isRange = true;
    }
    const text = s.slice(m.index, end);
    const trailing = /^\s?(?:upfront|in\s+advance|advance|deposit)\b/i.test(s.slice(end));
    const role = trailing ? 'installment' : classifyMonetaryRole(s, text, s.slice(end));
    out.push({ start: m.index, end, text, amount: value, role, hasCurrency: Boolean(cur) || hasRupeeWord, isRange });
  }
  return out;
}

/* -------------------------------------------------------------------------------------------- dates */

export interface DateHit extends Range {
  text: string;
  iso: string;
  certainDay: boolean;
  isRange: boolean;
  isRelativeOffset: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Dates in a clause by chrono (day first, forward dated). Rates, durations and past references are left out. */
export function findDates(s: string, now: Date): DateHit[] {
  const out: DateHit[] = [];
  for (const r of chrono.en.GB.parse(s, now, { forwardDate: true })) {
    const raw = r.text.trim();
    if (/^(?:right\s+)?now$/i.test(raw)) continue;
    if (/^(?:the|a|an|per|every|each)\s+(?:second|sec|minute|min|hour|hr|day|week|month|year|night|weekend)s?$/i.test(raw)) continue;
    if (/^(?:last|past|previous)\s|^yesterday$/i.test(raw)) continue;
    if (/^\d\s?d$/i.test(raw)) continue;
    if (/^(?:\d+|an?|one|two|three)\s*(?:minutes?|mins?|hours?|hrs?|seconds?)\b/i.test(raw)) continue;
    const isRelativeOffset = /^(?:in\s+|within\s+)?(?:\d+|an?|one|two|three|four|five|six|seven|ten|fourteen)\s+(?:days?|weeks?|months?)\b/i.test(raw) || /\bfrom now\b/i.test(raw);
    const certainDay = r.start.isCertain('day') || r.start.isCertain('weekday');
    if (!isRelativeOffset && !certainDay && !r.start.isCertain('month')) continue;
    // A bare number with no month is not a date ("5" in "5 pages").
    if (!/[a-z]/i.test(raw) && !/[/.-]/.test(raw)) continue;
    const d = r.start.date();
    const iso = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const end = r.index + raw.replace(/\.$/, '').length;
    out.push({ start: r.index, end, text: s.slice(r.index, end), iso: certainDay ? iso : iso.slice(0, 7), certainDay, isRange: Boolean(r.end), isRelativeOffset });
  }
  return out;
}

/** True when the date belongs to the client handing something over, not to the launch. */
export function isHandoffClause(s: string): boolean {
  return isHandoff(s);
}

/** Wording that ties a date to the launch itself. */
export const LAUNCH_WORDS_RE = /\b(?:launch(?:ed|ing)?|go[- ]?live|live|deadline|due|deliver(?:y|ed)?|ready|finish(?:ed)?|complete(?:d)?|release|open(?:ing)?|by|before|latest|go\s+with|let'?s\s+(?:go|do)|stick\s+(?:to|with)|final|real|need\s+it|want\s+it|date)\b/i;

/* ------------------------------------------------------------------------------------ engine reading */

export interface EngineItem extends Range {
  decision: DecisionKey;
  value: string;
  kind: Finding['kind'];
  text: string;
}

/**
 * Runs the rules engine on one clause and returns what it recognised, with offsets inside the clause. Used for
 * the item lexicon (features, pages, integrations, platform, assets, content, hosting, acceptance) so replies
 * are read with the same vocabulary as the request.
 */
export function engineItems(clause: string, now: Date): EngineItem[] {
  if (!/[\p{L}\p{N}]/u.test(clause)) return [];
  const review = analyze(clause, { now });
  const out: EngineItem[] = [];
  for (const f of review.findings) {
    if (f.kind === 'missing' || f.spans.length === 0) continue;
    if (f.decision === 'deadline' || f.decision === 'budget') continue;
    const first = f.spans[0]!;
    const last = f.spans[f.spans.length - 1]!;
    out.push({ decision: f.decision, value: f.value, kind: f.kind, start: Math.min(first.start, last.start), end: Math.max(first.end, last.end), text: clause.slice(Math.min(first.start, last.start), Math.max(first.end, last.end)) });
  }
  return out;
}

/* --------------------------------------------------------------------------------------- phrases */

const LEAD_FILLER_RE = /^(?:(?:oh|and|also|so|well|ok|okay|actually|btw|yes|yeah|yep|yup|ya|haan|sure|please|pls|can\s+you|could\s+you|would\s+you|will\s+you|we\s+(?:want|need|would\s+like|also\s+need|also\s+want)|i\s+(?:want|need|would\s+like)|let'?s|add|include|have|go\s+with|going\s+with|with|just|only|one\s+more\s+thing|forgot\s+to\s+(?:say|mention)|forgot|by\s+the\s+way|another\s+thing|also\s+add|and\s+also)\b[\s,:.-]*)+/i;
const TRAIL_FILLER_RE = /(?:\s*[,.;!?]+|\s+(?:(?:is|are|will\s+be|would\s+be)\s+(?:fine|ok|okay|good|great|needed|required|necessary|enough|sufficient|perfect|alright|all\s+right)|for\s+now|at\s+launch|please|pls|thanks|thank\s+you|too|also|as\s+well|both|only\s+for\s+now|we\s+forgot\s+to\s+mention\s+it|right\s+now|as\s+of\s+now|in\s+the\s+first\s+(?:version|release|launch)|to\s+start\s+with|initially))+\s*$/i;

/** The client's own words for what they want, without the yes/please/is-fine wrapping. */
export function cleanPhrase(s: string): string {
  let t = s.trim();
  for (let i = 0; i < 4; i++) {
    const before = t;
    t = t.replace(LEAD_FILLER_RE, '').trim();
    t = t.replace(TRAIL_FILLER_RE, '').trim();
    if (t === before) break;
  }
  if (!/[\p{L}\p{N}]/u.test(t)) t = s.trim().replace(/[.!?,;:\s]+$/g, '');
  return t;
}

export function capitalise(s: string): string {
  const t = s.trim();
  return t ? `${t[0]!.toUpperCase()}${t.slice(1)}` : t;
}

/** The item a "later" clause is about: the words around the cue minus the verbs that connect them. */
export function itemAroundCue(s: string, cue: Range): string {
  const connectors = /\b(?:is|are|will\s+be|can\s+be|should\s+be|would\s+be|to\s+be|also|can|could|will|should|let'?s|we'?ll|put|move|keep|do|have|leave|push|park|hold|wait|for|till|until|and|only|just|but|so|the|a|an|our|my|that|this|it)\b/gi;
  const strip = (x: string) => x.replace(connectors, ' ').replace(/[\s,;:.\-–—]+/g, ' ').trim();
  const left = strip(s.slice(0, cue.start));
  if (left && /[\p{L}\p{N}]/u.test(left)) return left;
  const right = strip(s.slice(cue.end).replace(/^[\s:,-]+(?:for\s+)?/i, ''));
  return right;
}
