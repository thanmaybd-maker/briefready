/**
 * Round 3 · Improvement 2: which of the client's words are for the launch and which are for later.
 *
 * One classifier for phase cues, shared by the clause reader (interpret.ts) and the extractor
 * (extract.ts). It answers three questions:
 *   1. Is this word a real "later" cue, or a trap ("no later than 20 Dec", "I will send the logo later",
 *      "customers can pay later", "see the later section", "we added a blog later on")?
 *   2. Which candidate does a cue govern: the segment it sits in, a list it leads, or the item before it?
 *   3. Does a heading ("Phase 2:", "Nice to have:") carry its scope to the lines under it?
 *
 * Pure functions over the reading text. Every cue regex is global and only ever used with matchAll or on a
 * fresh slice, never `.test()` on a shared /g instance.
 */
import type { Range, Structure } from './segment';
import { DEADLINE_CUE_RE } from './lexicon';

export type ScopeSide = 'later' | 'launch';
/** 'tentative' only comes from headings such as "Maybe:" or "TBD:" and turns the lines under it into questions. */
export type SectionSide = ScopeSide | 'tentative';

export interface Cue extends Range {
  side: ScopeSide;
  /** "if budget allows", "nice to have": a condition or wish, not a date. */
  conditional?: boolean;
  /** "in 6 months", "next year": a time, which a deadline can also use. */
  timing?: boolean;
}

export interface ScopeVerdict {
  side: SectionSide;
  /** The client doubts the item itself ("maybe later we add a blog"): a question, not a Later entry. */
  hedged: boolean;
  /** The words that decided it, when they sit in the same sentence. */
  cue: Range | null;
  via: 'inline' | 'lead' | 'trail' | 'sequence' | 'label' | 'section';
  /** The cue describes something that already happened ("we added a blog later on"). */
  past?: boolean;
}

/* ------------------------------------------------------------------ cue lists */

const g = (src: string) => new RegExp(src, 'gi');

const LATER_CUES: { re: RegExp; conditional?: boolean; timing?: boolean }[] = [
  { re: g(String.raw`\bphase[\s-]*(?:[2-9]|two|three|four|ii|iii|iv)\b`) },
  { re: g(String.raw`(?<!(?:build|launch|release|redesign|create|develop|our|the)\s{1,4})\b(?:v|version\s*)[2-9]\b(?!\.\d)`) },
  { re: g(String.raw`\b(?:second|next|later|future|subsequent|following|2nd|third)\s+(?:phase|release|iteration|round|stage|sprint)s?\b`) },
  { re: g(String.raw`\b(?:after|post)[\s-]+(?:the\s+)?(?:launch|go[\s-]?live|release|mvp|first\s+(?:version|release|phase)|initial\s+(?:launch|release))\b|\bpost-?launch\b`) },
  // "After we go live, add X", "once the site is live", "after we launch": the same after-launch cue in a clause.
  { re: g(String.raw`\b(?:after|once)\s+(?:we|it|the\s+(?:site|website|app|store|shop|portal))\s+(?:(?:have\s+|has\s+)?(?:gone|go(?:es)?)\s+live|(?:is|are|'s|'re|’s|’re)\s+(?:live|launched|up\s+and\s+running)|launch(?:es|ed)?)\b`) },
  { re: g(String.raw`\bdown\s+the\s+(?:line|road)\b|\beventually\b|\bin\s+(?:the\s+)?future\b|\bat\s+a\s+later\s+(?:date|stage|point|time)\b|\bsome\s*time\s+(?:later|in\s+the\s+future)\b|\bin\s+due\s+course\b|\bsomeday\b|\bone\s+day\b|\bfuture\s+(?:scope|phase|enhancement|release|iteration|version)s?\b`) },
  // "In March we'd like to add a merch store": a dated addition after the first release.
  { re: g(String.raw`\b(?:in|from|by|after|around)\s+(?:early\s+|mid[\s-]|late\s+)?(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\b(?:\s+20\d\d)?\s*,?\s*(?:we|i)\s*(?:'d|’d|\s+would|'ll|’ll|\s+will|\s+want\s+to|\s+plan\s+to|\s+hope\s+to|\s+can)\s+(?:like\s+to\s+|love\s+to\s+)?(?:also\s+)?(?:add|introduce|start\s+selling|bring\s+in)\b`), timing: true },
  { re: g(String.raw`\bnext\s+(?:year|quarter|month)\b|\bin\s+(?:a\s+(?:few|couple\s+of)|some|\d+(?:\s*(?:-|–|to)\s*\d+)?)\s+(?:more\s+)?(?:months?|quarters?|years?)\b|\bafter\s+\d+(?:\s*(?:-|–|to)\s*\d+)?\s+(?:months?|quarters?|years?)\b|\bin\s+20\d\d\b`), timing: true },
  { re: g(String.raw`\bnice[\s-]*to[\s-]*haves?\b|\bgood[\s-]to[\s-]have\b|\b(?:on\s+(?:our|the|my)\s+wish[\s-]?list|wish[\s-]?list\s*(?:items?|features?|ideas?|:))|\bstretch[\s-]goals?\b|\bif\s+(?:the\s+)?(?:budget|time|money|funds?)\s+(?:allows|permits)\b|\bif\s+there(?:'s|\s+is)\s+(?:an[y]\s+)?(?:budget|money|time)(?:\s+(?:left|remaining|to\s+spare))?\b|\b(?:budget|time)\s+permitting\b|\bif\s+we\s+(?:have|get)\s+(?:the\s+)?(?:budget|money|time)\b`), conditional: true },
  { re: g(String.raw`\bnot\s+(?:for\s+)?now\b|\bnot\s+(?:in|for|part\s+of|included\s+in)\s+(?:the\s+)?(?:first\s+(?:version|release|phase)|v1|mvp|launch|initial\s+(?:version|release|launch))\b|\b(?:can|could|will|may|should|must)\s+wait\b|\bhold(?:ing)?\s+off\b|\bpark(?:ed)?\s+(?:for|until)\b|\bpostpone(?:d)?\b|\bdefer(?:red)?\b|\bnot\s+a\s+priority\b|\bfor\s+later\b|\bonce\s+we\s+(?:grow|scale|expand|have\s+more|get\s+more|get\s+bigger|are\s+bigger)\b|\bwhen\s+we\s+(?:grow|scale|expand|have\s+more)\b`) },
  { re: g(String.raw`\bbaad\s*(?:me|mein|mai)\b|\bagle\s+(?:phase|saal|version)\b`) },
  // A volume trigger ("only after we cross 100 orders", "once we reach 1,000 customers") and "can come after Diwali"
  // put the item after launch (blind set L3).
  { re: g(String.raw`\b(?:only\s+)?(?:after|once|when)\s+we\s+(?:cross|reach|hit|touch|pass|get\s+to|grow\s+to|have|get|make|do)\s+(?:(?:about|around|over|more\s+than|at\s+least)\s+)?(?:\d[\d,.]*\s*(?:k|lakh|lakhs|crore|thousand|hundred)?|a\s+(?:few\s+)?(?:hundred|thousand|lakh))\s+(?:\w+\s+)?(?:orders|customers|clients|users|members|sales|subscribers|students|followers|visitors|bookings|downloads|patients|guests|sign-?ups)\b`) },
  { re: g(String.raw`\b(?:can|could|will|should|may|might)\s+(?:come|follow|be\s+(?:added|done|built))\s+(?:later|afterwards|after\s+(?!(?:that|this)\b)[\w']+)`) },
  // "Once we get funding", "Once we raise seed funding", "jab orders badhenge": after launch (spent Gemini sets g1-L, g2-L).
  { re: g(String.raw`\bonce\s+(?:we\s+)?(?:get|have|raise|secure|receive|close)\s+(?:the\s+|some\s+|more\s+|our\s+|enough\s+|[\w-]+\s+)?(?:funding|funds|investment|investors?|money|grant|capital|seed\s+round)\b|\bjab\s+(?:orders?|business|sales|customers?|members?|students?)\s+(?:badh\w*|zyada\s+ho\w*)`) },
];

const LATER_WORD_RE = g(String.raw`\blater\b`);

const LAUNCH_CUES: { re: RegExp }[] = [
  { re: g(String.raw`\bfor\s+(?:the\s+)?(?:launch|first\s+(?:version|release|phase)|mvp|v1|initial\s+(?:launch|release|version)|phase[\s-]*(?:1|one))\b|\b(?:at|on)\s+launch\b|\bday[\s-]*(?:one|1)\b`) },
  // "table booking chahiye abhi": needed now, even when the next chat line was joined to this one.
  { re: g(String.raw`\b(?:chahiye|chahie|chaiye)\s+abhi\b|\babhi\s+(?:chahiye|chahie|chaiye)\b`) },
  { re: g(String.raw`\b(?:launch|launching|start|starting|begin|beginning)\s+(?:live\s+)?with\b|\bto\s+(?:start|begin)\s+with\b|\binitially\b|\bfirst\s+(?:version|release|phase)\b|\bv1\b|\bversion\s*(?:1|one)\b|\bmvp\b|\bphase[\s-]*(?:1|one)\b|\bmust[\s-]*haves?\b|\bfor\s+now\b|\babhi\s+ke\s+liye\b|\bright\s+now\b`) },
  // "basic search for classes now", "Android first": only as the last word of the piece (before a comma or stop).
  { re: g(String.raw`\b(?:now|first|right\s+away|straight\s+away|immediately)\b(?=\s*(?:na|yaar|please|pls)?\s*(?:$|[,;.]))`) },
];

/** Doubt about the item itself. Later words are not here: they are cues, not doubt. */
const REAL_HEDGE_RE = g(String.raw`\b(?:maybe|perhaps|probably|possibly|might|ideally|not\s+sure|unsure|undecided|not\s+decided|no\s+decision|thinking\s+(?:of|about)|considering|i\s+think|i\s+guess|i\s+suppose|kind\s+of|sort\s+of|tbd|tbc|shayad|depends(?:\s+on)?|we(?:'ll|\s+will)\s+see|will\s+see|let\s+me\s+(?:check|confirm|ask|think)|may\s+(?:be|need|want|add|have|include|also)|could\s+(?:also\s+)?(?:add|have|include|use|be))\b`);

/* --------------------------------------------------------------- trap filters */

const PROVISION_VERB_RE = /\b(?:send|share|upload|provide|give|email|e-?mail|forward|submit|follow|bring|hand\s*over|attach|mail|whatsapp|drop|supply|pass|text|get\s+back|come\s+back|revert|reply|respond|call|ring|ping|message|let\s+you\s+know|tell\s+you|confirm|clarify|finali[sz]e|decide|discuss|talk|think|check|review|see|look|sort|settle|pay|invoice|bill|collect|transfer|ask|answer|speak|update\s+you|get\s+in\s+touch|catch\s+up|meet|sign|approve|fill)\b/i;
const USER_ACTOR_RE = /\b(?:customers?|users?|visitors?|members?|students?|patients?|clients?|buyers?|people|parents?|guests?|shoppers?|subscribers?|admins?|staff|they|owners?)\s+(?:can|could|may|should|will|would|are\s+able\s+to|should\s+be\s+able\s+to|be\s+able\s+to|want\s+to|need\s+to|must)\s+(?:[\w'-]+\s+){0,6}$/i;
const USER_VERB_BEFORE_RE = /\b(?:edit|cancel|reschedule|save|read|watch|view|order|book|buy|bookmark|pay|checkout|log\s*in|sign\s*in|come\s+back|check\s+back|return|remind(?:\s+me)?|try|schedule|rebook|modify|change|update|download|share|post|publish)\s+(?:(?:it|this|that|them|their|his|her|an?|the|my|your)\s+){0,3}(?:[\w'-]+\s+){0,2}$/i;
const TIMING_AFTER_RE = /^\s*(?:this\s+(?:week|month|evening|afternoon|morning|day)|today|tonight|tomorrow|that\s+(?:day|week)|next\s+week|in\s+the\s+(?:day|week|month|evening|morning|afternoon)|(?:this\s+)?(?:evening|afternoon|morning)|by\b|at\b|during\b|on\s+(?:mon|tue|wed|thu|fri|sat|sun|the\s+\d|\d)|within\b|(?:in\s+)?\d)/i;
const DOC_AFTER_RE = /^\s*(?:section|sections|part|parts|paragraph|chapter|page|pages\s+of|slide|point|bullet|item|line|email|message|thread|doc|document|brief|mail|note|notes|call|conversation|discussion|in\s+(?:this|the|my|our)\s+(?:email|message|thread|doc|document|brief|mail|note|call|conversation|discussion|list|chat|file))\b/i;
const DOC_BEFORE_RE = /\b(?:see|read|refer(?:\s+to)?|check|mentioned|described|explained|listed|detailed|covered|discussed|noted|more\s+on\s+this|more\s+on\s+that|details|detail|below|above|in\s+detail)\b[^.;]{0,24}$/i;
const PAST_BEFORE_RE = /\b(?:we|they|i|he|she|client|team|company|studio|shop|store|the\s+\w+)\s+(?:also\s+|then\s+|just\s+|only\s+)?(?:\w+\s+){0,2}(?:added|built|launched|migrated|moved|switched|changed|started|introduced|released|redesigned|replaced|made|had|did|got|joined|opened|created|installed|bought|found|realised|realized|tried|shut|closed|removed|dropped|brought|expanded|grew|ran|used)\b(?:\s+[\w'-]+){0,6}\s*$/i;
const PAST_AFTER_RE = /^\s*(?:on\s+)?(?:we|they|i|he|she|the\s+\w+)\s+(?:also\s+|then\s+|just\s+)?(?:added|built|launched|migrated|moved|switched|changed|started|introduced|released|redesigned|replaced|made|had|did|got|joined|opened|created|installed|bought|found|realised|realized|tried|shut|closed|removed|dropped|brought|expanded|grew|ran|used)\b/i;
const FUTURE_MODAL_RE = /\b(?:will|would|can|could|should|shall|may|might|must|want|wants|need|needs|plan|plans|planning|going\s+to|gonna|like\s+to|hope|wish)\b/i;
const PAY_RE = /\b(?:pay|paid|payment|payments|balance|invoice|advance|deposit|fees?|amount|bill|billing|instal+ments?|settle|settled|dues?|money)\b/i;

type LaterWordVerdict = 'cue' | 'trap' | 'provision' | 'past';

/** Decides whether the word "later" at [start, end) of `s` is a scope cue. */
function laterWordVerdict(s: string, start: number, end: number): LaterWordVerdict {
  const before = s.slice(0, start);
  const after = s.slice(end);
  // Deadline wording: "no later than 20 Dec", "later than the 5th".
  if (/^\s+than\b/i.test(after)) return 'trap';
  // A capitalised "Later" after another capitalised word is part of a name: "a cloud kitchen called Dinner Later".
  // Title case only: in all-capitals writing ("CUSTOMER REVIEWS LATER ON") every word is capitalised.
  if (/^L[a-z]/.test(s.slice(start, end)) && /\b[A-Z][\w'&-]*\s+$/.test(before) && !/(?:^|[.!?:;\n]\s*)[A-Z][\w'&-]*\s+$/.test(before)) return 'trap';
  // Timing: "later this month", "later today", "later tonight".
  if (TIMING_AFTER_RE.test(after)) return 'provision';
  // Document references: "see the later section", "more on this later in this email".
  if (DOC_AFTER_RE.test(after) || DOC_BEFORE_RE.test(before.slice(-48))) return 'trap';
  // Payment timing: "later is fine for the invoice", "pay the balance later".
  if (/^\s+is\s+(?:fine|ok|okay|good|alright|all\s+right|acceptable|enough)\b/i.test(after)) return 'trap';
  const clauseBefore = before.split(/[;.!?]|\bbut\b/i).pop() ?? '';
  const nearBefore = clauseBefore.slice(-90);
  const nearAfter = after.slice(0, 60);
  if (PAY_RE.test(nearBefore.slice(-45)) && !/\b(?:add|build|feature|option|plan|module|gateway|checkout|online)\b/i.test(nearBefore.slice(-45))) return 'trap';
  if (/^\s*(?:is|are|can\s+be|will\s+be)?\s*(?:fine\s+)?for\s+(?:the\s+)?(?:invoice|payment|balance|advance|bill)/i.test(nearAfter)) return 'trap';
  // Something the client or the freelancer does later: send, share, upload, decide, call, discuss.
  const segBefore = nearBefore.split(/,|\band\b|\bthen\b/i).pop() ?? '';
  if (PROVISION_VERB_RE.test(segBefore.slice(-60)) && !/\b(?:add|build|include|need\s+a|want\s+a)\b/i.test(segBefore)) return 'provision';
  // What a visitor does later: "customers can edit their booking later", "save for later", "pay later option".
  if (USER_ACTOR_RE.test(nearBefore)) return 'trap';
  if (/\b(?:save|keep|store|reserve|bookmark|add\s+to\s+(?:cart|wishlist))\s+(?:\w+\s+){0,2}for\s*$/i.test(before)) return 'trap';
  if (/\b(?:buy\s+now[,\s]*)?(?:pay|buy|order|book|read|watch|view|checkout|remind(?:\s+me)?|try|rebook|reschedule)\s*$/i.test(before) && /^\s*(?:option|feature|button|plan|method|scheme|link|btn|\)|[,.;!]|$)/i.test(after) && !FUTURE_MODAL_RE.test(nearBefore)) return 'trap';
  if (USER_VERB_BEFORE_RE.test(nearBefore) && /\b(?:can|could|may|able\s+to|option\s+to|allow(?:s|ing)?|let(?:s|ting)?)\b/i.test(nearBefore) && !/\b(?:add|build|include|we\s+(?:will|can|want)|phase|launch|v2)\b/i.test(nearBefore)) return 'trap';
  // Past tense: "we added a blog later on" is history, not a plan.
  if ((PAST_BEFORE_RE.test(nearBefore) || PAST_AFTER_RE.test(nearAfter)) && !FUTURE_MODAL_RE.test(nearBefore.slice(-40))) return 'past';
  return 'cue';
}

/* ---------------------------------------------------------------- cue finding */

function overlap(a: Range, b: Range): boolean {
  return a.start < b.end && a.end > b.start;
}

/** Every real cue in `text[from, to)`, longest-first overlap removal, ordered by position. */
/** True when a bare "later" at [start, end) is a trap (a deadline, a delivery promise, a user behaviour, a document pointer), not a phase. */
export function isLaterTrap(text: string, start: number, end: number): boolean {
  return /^later$/i.test(text.slice(start, end)) && laterWordVerdict(text, start, end) === 'trap';
}

/** Whether `text` hedges, ignoring a bare "later" that is only a trap word. */
export function hasRealHedge(text: string, hedgeRe: RegExp): boolean {
  const re = new RegExp(hedgeRe.source, hedgeRe.flags.includes('g') ? hedgeRe.flags : `${hedgeRe.flags}g`);
  for (const m of text.matchAll(re)) if (!isLaterTrap(text, m.index, m.index + m[0].length)) return true;
  return false;
}

export function findCues(text: string, from = 0, to = text.length): { cues: Cue[]; past: boolean } {
  const s = text.slice(from, to);
  const found: Cue[] = [];
  let past = false;
  for (const { re, conditional, timing } of LATER_CUES) {
    for (const m of s.matchAll(re)) {
      const start = from + m.index;
      const end = start + m[0].length;
      found.push({ start, end, side: 'later', ...(conditional ? { conditional } : {}), ...(timing ? { timing } : {}) });
    }
  }
  for (const m of s.matchAll(LATER_WORD_RE)) {
    const v = laterWordVerdict(s, m.index, m.index + m[0].length);
    if (v === 'past') { past = true; continue; }
    if (v === 'cue') found.push({ start: from + m.index, end: from + m.index + m[0].length, side: 'later' });
  }
  for (const { re } of LAUNCH_CUES) {
    for (const m of s.matchAll(re)) {
      const start = from + m.index;
      found.push({ start, end: start + m[0].length, side: 'launch' });
    }
  }
  found.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
  const out: Cue[] = [];
  for (const c of found) {
    const prev = out[out.length - 1];
    if (prev && overlap(prev, c)) continue;
    out.push(c);
  }
  return { cues: out, past };
}

/** True when `t` holds a real later cue (traps like "no later than" do not count). */
export function hasLaterCue(t: string): boolean {
  return findCues(t).cues.some((c) => c.side === 'later');
}

/** True when `t` says a later cue about the past ("we added a blog later on"). */
export function hasPastLater(t: string): boolean {
  const r = findCues(t);
  return r.past && !r.cues.some((c) => c.side === 'later');
}

/* ------------------------------------------------------------------ headings */

const LATER_HEADING_RE =
  /^(?:phase[\s-]*(?:[2-9]|two|three|four|ii|iii)|v[2-9]|version\s*[2-9]|later(?:\s+(?:phases?|scope|releases?|work))?|future(?:\s+(?:phases?|scope|ideas|work|enhancements|features|plans|releases?|roadmap))?|roadmap|next\s+phase|second\s+phase|post[\s-]?launch|after\s+(?:the\s+)?launch|down\s+the\s+(?:line|road)|nice[\s-]*to[\s-]*haves?|wish[\s-]?list|stretch(?:\s+goals?)?|backlog|parking\s+lot|not\s+(?:for\s+)?now|not\s+in\s+(?:the\s+)?(?:first\s+(?:version|release|phase)|v1|mvp|launch)|can\s+wait|eventually|someday|extras)$/i;
const LAUNCH_HEADING_RE =
  /^(?:phase[\s-]*(?:1|one|i)|v1|version\s*1|mvp(?:\s+scope)?|must[\s-]*haves?|launch(?:\s+(?:scope|list|requirements|features|version))?|for\s+(?:the\s+)?launch|at\s+launch|on\s+launch|first\s+(?:version|release|phase)|to\s+(?:start|begin)\s+with|initially|initial\s+(?:scope|release|version)|day[\s-]*(?:one|1)|now|core\s+features|first\s+release)$/i;
const TENTATIVE_HEADING_RE = /^(?:maybe|tbd|tbc|perhaps|undecided|unsure|not\s+sure|to\s+decide|open\s+(?:points|questions)|questions?|could[\s-]*haves?)$/i;
// MoSCoW "Won't have" and its plain forms rule the bullets under them out, with or without a colon.
const EXCLUDED_HEADING_RE =
  /^(?:not\s+(?:needed|required|wanted|included|in\s+scope)|out\s+of\s+scope|exclusions?|excluded|do\s+not\s+(?:build|include|want|need)|don['’]?t\s+(?:build|include|want|need)|no\s+need|skip|avoid|exclude|won['’]?t[\s-]*(?:haves?|need|want|build|include)(?:\s+(?:this\s+time|for\s+now))?|will\s+not\s+(?:have|need|want|build|include))$/i;
/** A heading that is none of the above ("Notes:", "Pages:") ends the section above it. */
const OTHER_HEADING_RE = /^[*_#>\s-]*[A-Za-z][A-Za-z0-9 /&'.-]{0,30}[*_]*\s*:\s*$/;
const BULLET_RE = /^\s*(?:[-*•–·]|\d{1,2}[.)]|[a-z][.)](?=\s))\s*/;

function classifyLabel(label: string): SectionSide | 'other' | null {
  const l = label.trim().replace(/\s*\([^)]*\)\s*$/, '').replace(/\s+/g, ' ');
  if (LATER_HEADING_RE.test(l)) return 'later';
  if (LAUNCH_HEADING_RE.test(l)) return 'launch';
  if (TENTATIVE_HEADING_RE.test(l)) return 'tentative';
  return null;
}

interface LineInfo {
  start: number;
  end: number;
  blank: boolean;
  /** Offset where the line's content starts (after bullet marks and markdown). */
  contentStart: number;
  heading: boolean;
  label: SectionSide | null;
  carried: SectionSide | null;
  excludedSection?: boolean;
}

export interface ScopeIndex {
  text: string;
  lines: LineInfo[];
  bySentence: Map<number, { cues: Cue[]; past: boolean; segs?: Seg[] }>;
}

const HEAD_SPLIT_RE = /^([*_#>\s-]*)((?:[A-Za-z][A-Za-z0-9 /'-]{0,34}?))(\s*\([^)]*\))?\s*[*_]*\s*(?:(:)|(\s[—–-]+)|(?=\s*$))\s*[*_]*\s*(.*)$/;

export function buildScopeIndex(st: Structure): ScopeIndex {
  const text = st.text;
  const lines: LineInfo[] = [];
  let pos = 0;
  for (const raw of text.split('\n')) {
    const start = pos;
    const end = pos + raw.length;
    pos = end + 1;
    const body = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    const blank = !body.trim();
    let contentStart = start;
    let heading = false;
    let label: SectionSide | null = null;
    let other = false;
    if (!blank) {
      const bullet = BULLET_RE.exec(body);
      let rest = bullet ? body.slice(bullet[0].length) : body;
      let off = bullet ? bullet[0].length : 0;
      // A chat prefix ("Sam: ...", "[10/12/26, 9:41 pm] Riya: ...") is not a heading, but a label can follow it.
      const sp = st.speakerMeta.find((x) => x.start >= start && x.start - start <= 40 && !text.slice(start, x.start).replace(/[\s[\]\d/:,.apmAPM-]/g, ''));
      if (sp) {
        const skip = sp.end - start;
        if (skip > off) { rest = body.slice(skip); off = skip; }
      }
      const m = HEAD_SPLIT_RE.exec(rest);
      if (m) {
        const side = classifyLabel(m[2]!);
        const tail = (m[6] ?? '').trim();
        const hasSep = Boolean(m[4] || m[5]);
        if (side && side !== 'other') {
          if (!tail && (hasSep || ((!bullet || /^\s*(?:\*\*|__)/.test(body)) && rest.trim().length <= 28)) && !sp) { heading = true; label = side; }
          else if (tail && hasSep) { label = side; contentStart = start + off + rest.indexOf(tail, m[0].length - tail.length - 1 < 0 ? 0 : m[0].length - tail.length - 1); }
        } else if (!tail && !sp && (!bullet || /^\s*(?:\*\*|__)/.test(body)) && (hasSep || rest.trim().length <= 28)
          && EXCLUDED_HEADING_RE.test(m[2]!.trim().replace(/\s*\([^)]*\)\s*$/, '').replace(/\s+/g, ' '))) {
          // "**Won't have**" on its own line is a heading too; the carry loop below marks its bullets excluded.
          heading = true;
        }
      }
      if (!heading && !label && !sp && OTHER_HEADING_RE.test(rest) && !classifyLabel(rest.replace(/[:*_\s]+$/, ''))) other = true;
      if (other) heading = true;
    }
    lines.push({ start, end, blank, contentStart, heading, label, carried: null });
  }
  // Carry: a heading scopes the lines under it until the next heading or a blank line.
  let state: SectionSide | null = null;
  let bulletState: SectionSide | null = null;
  let excludedState = false;
  for (const ln of lines) {
    if (ln.blank) { state = null; bulletState = null; excludedState = false; continue; }
    if (ln.heading) {
      const cleanHeading = text.slice(ln.start, ln.end).replace(BULLET_RE, '');
      const m = HEAD_SPLIT_RE.exec(cleanHeading);
      const headingName = m ? m[2]!.trim().replace(/\s*\([^)]*\)\s*$/, '').replace(/\s+/g, ' ') : cleanHeading.replace(/[:*_\s]+$/, '').trim();
      const side = m ? classifyLabel(m[2]!) : null;
      state = side && side !== 'other' ? side : null;
      excludedState = EXCLUDED_HEADING_RE.test(headingName);
      bulletState = null;
      continue;
    }
    const isBullet = BULLET_RE.test(text.slice(ln.start, ln.end));
    // "Phase 2: these\n- a\n- b" carries to the bullets under it; "- Phase 2: X" is one bullet and its
    // siblings stay launch ("- Like PhysicsWallah has quiz polls" is not phase 2; spent Gemini set g2-L).
    if (ln.label) { bulletState = isBullet ? null : ln.label; excludedState = false; continue; }
    if (excludedState) ln.excludedSection = true;
    else if (state) ln.carried = state;
    else if (bulletState && isBullet) ln.carried = bulletState;
    else bulletState = null;
  }
  return { text, lines, bySentence: new Map() };
}

/** True when `pos` sits on a list line under an explicit exclusion heading ("Not needed:", "Out of scope:"). */
export function isExcludedSection(idx: ScopeIndex, pos: number): boolean {
  const ln = lineAt(idx, pos);
  return Boolean(ln && !ln.heading && ln.excludedSection);
}

/** Non-heading lines inside explicit exclusion sections ("Not needed:\n- X"), with clean content ranges. */
export function excludedSectionLines(idx: ScopeIndex): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  for (const ln of idx.lines) {
    if (!ln.heading && !ln.blank && ln.excludedSection) {
      const raw = idx.text.slice(ln.start, ln.end).replace(/\r$/, '');
      const bullet = BULLET_RE.exec(raw);
      const start = ln.start + (bullet ? bullet[0].length : 0);
      const trimmed = raw.slice(bullet ? bullet[0].length : 0).trimEnd();
      const end = start + trimmed.length;
      if (end > start) out.push({ start, end });
    }
  }
  return out;
}

function lineAt(idx: ScopeIndex, pos: number): LineInfo | undefined {
  let lo = 0;
  let hi = idx.lines.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const ln = idx.lines[mid]!;
    if (pos < ln.start) hi = mid - 1;
    else if (pos > ln.end) lo = mid + 1;
    else return ln;
  }
  return undefined;
}

/* ------------------------------------------------------------------- segments */

const FILLER_WORDS = new Set([
  'maybe', 'probably', 'will', 'can', 'could', 'should', 'would', 'may', 'be', 'is', 'are', 'was', 'a', 'an', 'the', 'it', 'this', 'that', 'these', 'those',
  'for', 'in', 'to', 'come', 'comes', 'done', 'considered', 'added', 'do', 'we', 'then', 'and', 'also', 'just', 'only', 'but', 'not', 'now', 'so', 'na',
  'hai', 'hain', 'yaar', 'bhai', 'pls', 'please', 'of', 'on', 'at', 'as', 'well', 'too', 'thing', 'things', 'stuff', 'i', 'you', 'they', 'let', 'lets', "let's",
  'put', 'have', 'has', 'been', 'being', 'later', 'phase', 'after', 'by', 'when', 'if', 'once', 'ok', 'okay', 'mein', 'me', 'ka', 'ki', 'ke', 'raha', 'rahega', 'rakhna',
]);

interface Seg extends Range {
  /** The separator before this segment was a hard break (;, but, a dash, a new sentence). */
  hard: boolean;
}

const HARD_SEP_RE = /;|\bbut\b|\bhowever\b|\bwhile\b|\bwhereas\b|\balthough\b|\bthough\b|\bthen\b|—|–|\s-\s|:/gi;

/** Splits a sentence into comma/semicolon/colon/dash/then segments, ignoring separators inside brackets. */
function segmentsOf(text: string, sent: Range): Seg[] {
  const segs: Seg[] = [];
  let depth = 0;
  let segStart = sent.start;
  let hardNext = true;
  const push = (end: number, hard: boolean) => {
    if (end > segStart && text.slice(segStart, end).trim()) segs.push({ start: segStart, end, hard: hardNext });
    hardNext = hard;
  };
  const seps: { start: number; end: number; hard: boolean }[] = [];
  const s = text.slice(sent.start, sent.end);
  // Bracket depth before each character, computed once (a long pasted chat made the per-separator rescan quadratic).
  const depthAt = new Uint16Array(s.length + 1);
  for (let i = 0; i < s.length; i++) {
    depthAt[i] = depth;
    const ch = s[i]!;
    if (ch === '(' || ch === '[') depth = Math.min(depth + 1, 65535);
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    // "1,000 customers" is one number, not two segments.
    else if (depth === 0 && ch === ',' && !(/\d/.test(s[i - 1] ?? '') && /\d/.test(s[i + 1] ?? ''))) seps.push({ start: sent.start + i, end: sent.start + i + 1, hard: false });
  }
  depthAt[s.length] = depth;
  for (const m of s.matchAll(HARD_SEP_RE)) {
    const at = m.index;
    // Brackets: skip separators inside parentheses.
    if (depthAt[at]! > 0) continue;
    seps.push({ start: sent.start + at, end: sent.start + at + m[0].length, hard: true });
  }
  seps.sort((a, b) => a.start - b.start);
  for (const sp of seps) {
    if (sp.start < segStart) continue;
    push(sp.start, sp.hard);
    segStart = sp.end;
  }
  push(sent.end, true);
  return segs;
}

function isCueOnly(text: string, seg: Range, cues: Cue[]): boolean {
  const inside = cues.filter((c) => c.start >= seg.start && c.end <= seg.end);
  if (!inside.length) return false;
  let rest = '';
  let at = seg.start;
  for (const c of inside) { rest += text.slice(at, c.start) + ' '; at = c.end; }
  rest += text.slice(at, seg.end);
  const words = rest.toLowerCase().replace(/[^a-z0-9'\s]/g, ' ').split(/\s+/).filter(Boolean);
  return words.every((w) => FILLER_WORDS.has(w));
}

/** Words that start a new item inside one segment, so a cue after them no longer reaches back over them. */
const ITEM_BOUNDARY_RE = /\b(?:with|including|featuring|having|then|plus|add|adding|also|need|needs|want|wants|wanted|require|requires|include|includes|build|make|create|looking\s+for|would\s+like)\b/i;
const HEDGE_FILLER_RE = /^[\s,]*(?:maybe|probably|perhaps|ok|okay|na|yaar|bhai|pls|please)?[\s,.]*$/i;
const SEQUENCE_LEAD_RE = /^\s*(?:and\s+)?(?:then|after\s+that|afterwards|next|followed\s+by|later\s+on|and\s+then)\b/i;

/* ------------------------------------------------------------------- binding */

interface SentenceInfo {
  range: Range;
  segs: Seg[];
  cues: Cue[];
  past: boolean;
}

function sentenceInfo(idx: ScopeIndex, st: Structure, pos: number): SentenceInfo | null {
  const si = st.sentences.findIndex((r) => pos >= r.start && pos < r.end);
  if (si < 0) return null;
  const range = st.sentences[si]!;
  let cached = idx.bySentence.get(si);
  if (!cached) {
    cached = findCues(idx.text, range.start, range.end);
    // A time ("in 6 months") is a scope cue only when nothing in the sentence makes it a deadline.
    const stripped = (c: Cue) => (idx.text.slice(range.start, c.start) + ' ' + idx.text.slice(c.end, range.end));
    cached = { ...cached, cues: cached.cues.filter((c) => !c.timing || !DEADLINE_CUE_RE.test(stripped(c))) };
    idx.bySentence.set(si, cached);
  }
  if (!cached.segs) cached.segs = segmentsOf(idx.text, range);
  return { range, segs: cached.segs, cues: cached.cues, past: cached.past };
}

function hedgesIn(text: string, r: Range, cues: Cue[]): Range[] {
  const out: Range[] = [];
  const s = text.slice(r.start, r.end);
  for (const m of s.matchAll(REAL_HEDGE_RE)) {
    const start = r.start + m.index;
    const end = start + m[0].length;
    const after = text.slice(end, Math.min(r.end, end + 40));
    // "maybe, if budget allows": the condition is the cue, and the "maybe" belongs to it.
    if (/^\s*,?\s*(?:if\s+(?:the\s+)?(?:budget|time|money|funds?)|(?:budget|time)\s+permitting)/i.test(after)) continue;
    // "after launch, maybe in 6 months": a firm cue came first, so the doubt is only about the date.
    if (/^\s*(?:in|by|around|after|within|next|sometime|some\s+time)\s+(?:\d|a\s+few|a\s+couple|next|the)/i.test(after)
      && cues.some((c) => c.side === 'later' && !c.timing && c.end <= start && c.start >= r.start)) continue;
    out.push({ start, end });
  }
  return out;
}

export interface ScopeOptions {
  /** The deliverable is the whole project; only an explicit phase word moves it, never a date or a bare "later". */
  decision?: string;
}

/** True when cue `c` sits in a bracket that also holds other words and the candidate is outside that bracket. */
function asideCue(text: string, seg: Range, c: Cue, start: number, end: number, cues: Cue[]): boolean {
  let open = -1;
  let depth = 0;
  for (let i = seg.start; i < c.start; i++) {
    const ch = text[i];
    if (ch === '(' || ch === '[') { if (depth === 0) open = i; depth++; }
    else if ((ch === ')' || ch === ']') && depth > 0) depth--;
  }
  if (depth === 0 || open < 0) return false;
  let close = c.end;
  while (close < seg.end && text[close] !== ')' && text[close] !== ']') close++;
  if (start > open && end <= close + 1) return false;
  return !isCueOnly(text, { start: open + 1, end: close }, cues);
}

function inlineVerdict(info: SentenceInfo, text: string, start: number, end: number, opts: ScopeOptions): ScopeVerdict | null {
  const { segs, cues } = info;
  let k = segs.findIndex((s) => start >= s.start && start < s.end);
  // A candidate that starts on a separator ("then measurement form later"): use the segment it reaches into.
  if (k < 0) k = segs.findIndex((s) => s.start < end && s.end > start);
  if (k < 0 || !cues.length) return null;
  const seg = segs[k]!;
  const strict = opts.decision === 'deliverable';
  const usable = (c: Cue) => !strict || (c.side === 'later' ? !c.timing && /^(?:phase|v[2-9]|version|second|next|later\s+phase|future|after|post|down|eventually|in\s+(?:the\s+)?future|not|can|could|will|may|hold|park|postpone|defer|nice|wish|stretch|if)/i.test(text.slice(c.start, c.end)) || text.slice(c.start, c.end).toLowerCase() === 'later' : true);
  const verdict = (c: Cue, via: ScopeVerdict['via']): ScopeVerdict => ({ side: c.side, hedged: !!c.conditional, cue: c, via, ...(info.past ? { past: true } : {}) });

  // 1. A cue in the candidate's own segment. A cue inside a bracket that says more than the cue ("Canva please
  // (our team edits later)") is an aside about that bracket only; "online report download (next year)" still counts.
  let own = cues.filter((c) => c.start >= seg.start && c.end <= seg.end && usable(c) && !asideCue(text, seg, c, start, end, cues));
  if (own.length) {
    // Both sides in one segment ("start with X and add Y next year"): cut at the "and" between them.
    if (own.some((c) => c.side === 'later') && own.some((c) => c.side === 'launch')) {
      const sub = text.slice(seg.start, seg.end);
      const cuts = [...sub.matchAll(/\s(?:and|&|while)\s/gi)].map((m) => seg.start + m.index + m[0].length);
      const firstLater = own.find((c) => c.side === 'later')!;
      const firstLaunch = own.find((c) => c.side === 'launch')!;
      const lo = Math.min(firstLater.end, firstLaunch.end);
      const hi = Math.max(firstLater.start, firstLaunch.start);
      const cut = cuts.find((x) => x >= lo && x <= hi);
      if (cut !== undefined) own = own.filter((c) => (start < cut ? c.end <= cut : c.start >= cut));
      else own = own.filter((c) => c.side === 'later');
    }
    // The nearest cue wins; a trailing cue must not reach back over the start of a new item.
    const ranked = [...own].sort((a, b) => Math.abs((a.start + a.end) / 2 - start) - Math.abs((b.start + b.end) / 2 - start));
    for (const c of ranked) {
      if (c.start >= end) {
        const between = text.slice(end, c.start);
        // "A student portal with mock tests can be considered in phase 2": the cue is said of the whole subject (dev L-09).
        // Not across a relative clause: "a website with booking that can be added later" defers only the booking.
        const predicate = !/\b(?:that|which|who|where|and|or|plus)\b/i.test(between)
          && /\b(?:can|could|will|would|should|may|might)\s+(?:be\s+)?(?:considered|added|done|built|planned|taken\s+up|launched|introduced|come|follow)\b[\s\w]{0,12}$/i.test(between);
        if (predicate) return verdict(c, 'inline');
        if (ITEM_BOUNDARY_RE.test(between)) continue;
        // "A, B, C later" is one list; "Loyalty points ... later" in another sentence part is not reached here.
        // A deliverable ("a website with booking later") only follows a cue next to it.
        if (strict && !/^(?:phase|v[2-9]|version|second|next|future|after|post)/i.test(text.slice(c.start, c.end)) && between.trim().split(/\s+/).filter(Boolean).length > 4) continue;
      }
      return verdict(c, 'inline');
    }
  }

  // 1b. A list that ends in a cue ("a shop, a blog and a chatbot in phase 2"): the cue governs every plain item
  // in the run of comma-separated pieces before it, as long as none of them starts a new request.
  if (!cues.some((c) => c.start >= seg.start && c.end <= seg.end && usable(c))) {
    for (let j = k + 1; j < segs.length; j++) {
      const sj = segs[j]!;
      if (sj.hard) break;
      const c = cues.find((x) => x.start >= sj.start && x.end <= sj.end && usable(x));
      if (c) {
        // A bracketed cue ("online report download (next year)") belongs to its own item, and a cue in the middle
        // of a list ("a, b later, c and d") only to the item it sits with (blind set L3).
        const pre = text.slice(sj.start, c.start);
        if ((pre.match(/[([]/g)?.length ?? 0) > (pre.match(/[)\]]/g)?.length ?? 0)) break;
        const next = segs[j + 1];
        if (next && !next.hard && !isCueOnly(text, next, cues) && !HEDGE_FILLER_RE.test(text.slice(next.start, next.end))) break;
        const run = segs.slice(k, j);
        const plain = run.every((sg) => {
          const t = text.slice(sg.start, sg.end);
          return t.trim().split(/\s+/).length <= 6 && !ITEM_BOUNDARY_RE.test(t) && !cues.some((x) => x.start >= sg.start && x.end <= sg.end);
        });
        if (plain && c.side === 'later' && !c.conditional) return verdict(c, 'inline');
        break;
      }
    }
  }

  const first = segs[0]!;
  // 3. "launch with X, then Y": a segment that opens with "then" follows a launch segment.
  if (k > 0 && (SEQUENCE_LEAD_RE.test(text.slice(seg.start, seg.end)) || /\bthen\b\s*$/i.test(text.slice(segs[k - 1]!.end, seg.start)))) {
    if (cues.some((c) => c.side === 'launch' && c.end <= seg.start && c.start >= first.start)) {
      return { side: 'later', hedged: false, cue: null, via: 'sequence' };
    }
  }

  // 2. A sentence that opens with a cue ("Phase 2: A, B", "Later we will add A and B", "In phase 2, ...").
  const leadCues = cues.filter((c) => c.start >= first.start && c.end <= first.end && c.start - first.start <= 22 && usable(c));
  // A firm phase label in the same lead ("Stretch goal for v2:") takes priority over a conditional wish-word.
  const lead = leadCues.find((c) => !c.conditional) ?? leadCues[0];
  if (lead && k > 0) {
    let blocked = false;
    for (let j = 1; j <= k; j++) {
      const sj = segs[j]!;
      // A contrast ("Eventually an app, but first the website") ends the lead cue's reach at once; a
      // semicolon only after the first item, so "Phase 2: a shop; a blog" still carries to "a shop".
      const sep = text.slice(segs[j - 1]!.end, sj.start);
      if (sj.hard && (/\bbut\b|\bhowever\b|\byet\b/i.test(sep) || (j > 1 && /;/.test(sep)))) { blocked = true; break; }
      if (cues.some((c) => c.start >= sj.start && c.end <= sj.end && c.side !== lead.side)) { blocked = true; break; }
    }
    if (!blocked) return verdict(lead, 'lead');
  }
  if (lead && k === 0 && lead.end <= start) return verdict(lead, 'lead');

  // 4. A cue-only segment right after ("Loyalty points, phase 2", "Gift cards, maybe, if budget allows").
  for (let j = k + 1; j < segs.length; j++) {
    const sj = segs[j]!;
    if (sj.hard && /;|\bbut\b|\bhowever\b/i.test(text.slice(segs[j - 1]!.end, sj.start))) break;
    if (isCueOnly(text, sj, cues)) {
      const c = cues.find((x) => x.start >= sj.start && x.end <= sj.end)!;
      return verdict(c, 'trail');
    }
    if (!HEDGE_FILLER_RE.test(text.slice(sj.start, sj.end)) && !/^\s*(?:maybe|probably)\s*$/i.test(text.slice(sj.start, sj.end))) break;
  }
  return null;
}

/**
 * The scope of the words at [start, end): inline cues first, then the line's own label ("Phase 2: A, B"),
 * then the section heading above it. Returns null when nothing says anything, which means launch.
 */
export function scopeFor(idx: ScopeIndex, st: Structure, start: number, end: number, opts: ScopeOptions = {}): ScopeVerdict | null {
  const info = sentenceInfo(idx, st, start);
  let verdict = info ? inlineVerdict(info, idx.text, start, end, opts) : null;
  if (!verdict) {
    const ln = lineAt(idx, start);
    if (ln && !ln.heading) {
      const side = ln.label ?? ln.carried;
      if (side && start >= ln.contentStart) verdict = { side, hedged: side === 'tentative', cue: null, via: ln.label ? 'label' : 'section' };
    }
  }
  if (!verdict) {
    return info?.past ? { side: 'later', hedged: false, cue: null, via: 'inline', past: true } : null;
  }
  if (verdict.side === 'later' && info) {
    const clauseRange = { start: info.range.start, end: info.range.end };
    const hedges = hedgesIn(idx.text, clauseRange, info.cues);
    const mine = hedges.filter((h) => {
      const hseg = info.segs.find((s) => h.start >= s.start && h.start < s.end);
      const cseg = info.segs.find((s) => start >= s.start && start < s.end);
      if (hseg === cseg) return true;
      // A doubt right before the segment ("maybe, later we add X") or bare hedge filler after it
      // ("item later, maybe") hedges it; an optional variant after a comma (", maybe AI one") does not.
      if (verdict!.cue && h.start >= verdict!.cue.start - 14 && h.end <= verdict!.cue.end + 14) {
        if (h.start <= verdict!.cue.start) return true;
        if (hseg && /^[\s,]*(?:maybe|perhaps|probably|not\s+sure|unsure|let['’]?s\s+see|we(?:'ll|\s+will)\s+see|if\s+possible|tbd|tbc|i\s+guess|i\s+think)[\s,.!?]*$/i.test(idx.text.slice(hseg.start, hseg.end))) {
          return true;
        }
      }
      return false;
    });
    if (mine.length) verdict = { ...verdict, hedged: true };
  }
  return verdict;
}

/* ------------------------------------------------------------------ phrases */

export interface ScopedPiece extends Range {
  side: SectionSide;
  cue: Range | null;
  via: ScopeVerdict['via'];
  /** The sentence also says what is for launch, so the launch side of the contrast is worth listing. */
  contrast: boolean;
  hedged: boolean;
}

const LEAD_JUNK_RE = /^(?:(?:and|plus|also|then|so|but|or|add|adding|want|wants|need|needs|we\s+(?:need|want|will|can|would\s+like)|can|could|will|would|should|shall|come|comes|in|for|to|have|get|do|build|make|include|including|a\s+few|more|new|maybe|probably|perhaps|ok|okay|please|pls|kindly|only|just|also|the|a|an|some|our|my|your|their|his|her|its|that|this|these|those|any|all|with)\b[\s,]*)+/i;
const TRAIL_JUNK_RE = /(?:\s+(?:later|hum|ham|humlog|hamlog|na|yaar|bhai|hai|hain|please|pls|too|also|as\s+well|ok|okay|only|now|first|can\s+wait|eventually|maybe|then|and|or|for|to|in|of|is|are|will|can|be|come|comes|done|added|considered|if\s+possible|mein|me|ka|ki|ke))+\s*[.,;:!?]*\s*$/i;
const STOP_START_RE = /^(?:once|until|unless|whenever|from|via|through|will|would|can|could|should|shall|is|are|was|were|be|been|do|does|did|have|has|had|it|this|that|these|those|they|we|i|you|he|she|there|here|when|if|so|as|not|no|nothing|everything|something|anything|everyone|nobody|someone|what|which|who|how|why|where|let|lets|please|thanks?|thank|hi|hello|dear|regards|warm|best|sure|yes|yeah|okay|ok|hope|sorry|actually|however|also)\b/i;
const BLOCK_PIECE_RE = /\b(?:budget|cost|costs|payment\s+terms?|invoice|deadline|date|dates|timeline|delivery(?![\s-]+(?:boys?|agents?|staff|partners?|tracking|tracker|areas?|zones?|maps?|slots?|apps?|charges?|radius|checker|status|fees?|options?|routes?|routing))|call|meeting|email|e-?mail|message|domain|hosting|brand|branding|feedback|approval|sign-?off|revisions?|rounds?|quote|quotation|estimate|proposal|contract|advance|deposit|decision|answer|reply|details?|thoughts?|time|week|weeks|month|months|year|years|today|tonight|tomorrow|launch|go-?live|version|phase|scope|work|project|site|website|idea|ideas|thing|things|stuff|rest|others?|more|lot|bit)\b/i;
const NOUNISH_RE = /[A-Za-z]{3,}/;
/** Material the client sends ("the photos", "brand colours") is not an item; "AI photo doubt-solver scanner" is. */
const BLOCK_HEAD_RE = /\b(?:photos?|pictures?|images?|logo|logos|content|text|copy|wording|colours?|colors?|fonts?|price|prices|pricing)$/i;
/** The words before a trailing phrase: "Test list with prices" is a list, not prices (dev L-21). */
const headOf = (s: string) => s.split(/\s+(?:with|for|of|on|by|via|from|including|showing)\s+/i)[0] ?? s;
/** "dekh lenge" (we'll see), "soch ke batayenge": a Hinglish verb phrase is never an item (critic audit C5). */
const HINGLISH_VERB_PIECE_RE = /^(?:dekh|soch|sochte|dekhte|decide|baat)\b|\b(?:lenge|lunga|lungi|denge|dunga|dungi|karenge|karunga|karungi|dekhenge|sochenge|batayenge|bataunga|hoga|hogi|honge)\s*$/i;

const HINGLISH_TRAIL_VERB_RE = /\s+(?:add|daal|dal|bana|banwa|rakh|laga|lagwa|chalu|shuru|start|include)\s+(?:kar(?:enge|unga|ungi|na|ni|o|do|e|en|ke)?|karwa(?:enge|na|do)?|denge|dena|dunga|dungi|lenge|do)(?:\s+(?:hai|hain|he|hoga|chahiye))?[\s.,;:!?]*$/i;

/** Cleans a candidate phrase down to the client's noun phrase; returns null when nothing item-like is left. */
export function cleanPiece(text: string, r: Range): Range | null {
  let start = r.start;
  let end = r.end;
  let s = text.slice(start, end);
  // " we will add a macro calculator": leading space defeated the junk strip, and "we" then stopped the piece.
  const ws = /^\s+/.exec(s);
  if (ws) { start += ws[0].length; s = text.slice(start, end); }
  const lead = LEAD_JUNK_RE.exec(s);
  if (lead) { start += lead[0].length; s = text.slice(start, end); }
  const bullet = BULLET_RE.exec(s);
  if (bullet) { start += bullet[0].length; s = text.slice(start, end); }
  const trail = TRAIL_JUNK_RE.exec(s);
  if (trail) { end = start + trail.index; s = text.slice(start, end); }
  // "online test series add karenge": the noun phrase before a Hinglish verb is the item (blind set L3).
  const hv = HINGLISH_TRAIL_VERB_RE.exec(s);
  if (hv && hv.index > 0) { end = start + hv.index; s = text.slice(start, end); }
  const leadStrip = /^[\s(*_-]+/.exec(text.slice(start, end))?.[0].length ?? 0;
  start += leadStrip;
  s = s.replace(/^[\s(*_-]+/, '').replace(/[\s.,;:!?*_)-]+$/, '');
  end = start + s.length;
  if (end <= start) return null;
  let words = s.split(/\s+/).filter(Boolean);
  // "private client galleries where couples pick album photos": keep the item before a clause or long phrase.
  if (words.length > 7) {
    const firstEnd = s.search(/\s/);
    const cut = /\s+(?:where|which|that|so\s+that|from|for|in|at|with|by|across|within)\s+/i.exec(s.slice(firstEnd));
    if (cut) {
      const keep = s.slice(0, firstEnd + cut.index);
      s = keep;
      end = start + s.length;
      words = s.split(/\s+/).filter(Boolean);
    }
  }
  if (!words.length || words.length > 7) return null;
  if (!NOUNISH_RE.test(s) || STOP_START_RE.test(s) || BLOCK_PIECE_RE.test(s) || BLOCK_HEAD_RE.test(headOf(s)) || HINGLISH_VERB_PIECE_RE.test(s)) return null;
  if (/[?]/.test(s)) return null;
  return { start, end };
}

/** Splits `r` at commas, " and ", "+" and "&" (never "/" or inside brackets), then cleans each piece. */
export function splitPieces(text: string, r: Range): Range[] {
  const s = text.slice(r.start, r.end);
  const cuts: Range[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    if (depth > 0) continue;
    if (ch === ',' || ch === '+' || ch === '&' || ch === ';') { cuts.push({ start: from, end: i }); from = i + 1; }
    else if (/\s/.test(ch) && /^\s(?:and|plus|aur)\s/i.test(s.slice(i, i + 6))) { cuts.push({ start: from, end: i }); from = i + (s.slice(i, i + 6).match(/^\s(?:and|plus|aur)\s/i)![0].length); i = from - 1; }
  }
  cuts.push({ start: from, end: s.length });
  const out: Range[] = [];
  for (const c of cuts) {
    const p = cleanPiece(text, { start: r.start + c.start, end: r.start + c.end });
    if (p) out.push(p);
  }
  return out;
}

/**
 * The phrases a cue or heading governs, as pieces ready to become items when no rule recognised them:
 * list lines under a heading, labelled lines ("Must have: a, b"), and segments a later cue governs.
 */
export function scopedPieces(idx: ScopeIndex, st: Structure): ScopedPiece[] {
  const text = idx.text;
  const out: ScopedPiece[] = [];
  for (const sent of st.sentences) {
    const info = sentenceInfo(idx, st, sent.start);
    if (!info) continue;
    const ln = lineAt(idx, sent.start);
    const sectionSide = ln && !ln.heading ? (ln.label ?? ln.carried) : null;
    const sentLater = info.cues.some((c) => c.side === 'later');
    const sentLaunch = info.cues.some((c) => c.side === 'launch');
    for (const seg of info.segs) {
      if (isCueOnly(text, seg, info.cues)) continue;
      const v = scopeFor(idx, st, seg.start, seg.end);
      if (!v || v.past) continue;
      const inline = v.via === 'inline' || v.via === 'lead' || v.via === 'trail' || v.via === 'sequence';
      if (!inline && !sectionSide) continue;
      const side = v.side;
      if (side === 'launch' && !sectionSide && !(sentLater && sentLaunch)) continue;
      let from = seg.start;
      let to = seg.end;
      if (ln && sectionSide && ln.contentStart > from) from = ln.contentStart;
      // Take the words after a leading verb/cue ("Phase 2: ...", "we can add ...").
      for (const c of info.cues) {
        if (c.start >= from && c.end <= to) {
          // ", and after launch we want X": only joining words before the cue, so it leads its part.
          // " In phase 2 we will add X": the sentence can start with a space, and "in/for/during" belong to the cue.
          if (c.start - from <= 3 || /^[\s,(]*(?:(?:and|then|so|also|but|plus|or|aur|phir|in|for|during|from|at)\s+)*$/i.test(text.slice(from, c.start))) from = c.end;
          else if (to - c.end <= 3 || /^\s*(?:na|yaar|bhai|hai)?[\s,.;]*$/i.test(text.slice(c.end, to))) to = c.start;
          else if (c.start > from) to = c.start;
        }
      }
      if (to <= from) continue;
      const cue = v.cue;
      for (const p of splitPieces(text, { start: from, end: to })) {
        out.push({ ...p, side, cue, via: v.via, contrast: sentLater && sentLaunch, hedged: v.hedged });
      }
    }
  }
  return out;
}
