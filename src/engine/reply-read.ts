/**
 * Round 3 · Improvement 1 — reading one client reply, line by line and clause by clause.
 *
 * Pure helpers for reply.ts. Everything here works on the reply text and returns exact offsets into it, so
 * every quote built from these ranges is a verbatim slice. Reuses the engine's own parsers wherever one
 * exists: the speaker and field-label parser (segment.ts), later-phase cues (scope.ts), the money role
 * classifier (extract.ts), handoff wording (interpret.ts), chrono day-first dates and the item lexicon
 * through `analyze` (the rules engine itself) on the clause.
 */
import { originalRange, visible } from './invisible';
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
  /** Where the line's own words start: after the chat prefix and bullet, before any question number. */
  contentStart: number;
  /** The question number the line starts with ("2." "2)" "2 -" "Q2" "#2"), when there is one. */
  number?: number;
  /** The decision a field label names ("Budget: 40k"), when there is one. */
  labelDecision?: DecisionKey;
}

const TIMESTAMP_RE = /^\[?\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?\]?\s*(?:[-–]\s+)?|^\[\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?\]\s*/i;
const BULLET_RE = /^(?:[-*•·–]\s+)/;
const REF_LEAD_RE = /^(?:regarding|re|about|for|on|as\s+for|coming\s+to|ref|reply\s+to|answer\s+to|answering)\s+(?:q|que|ques|question|#)\s*\.?\s*(\d{1,2})(?![\d\p{L}])/iu;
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
    const baseStart = m.index + lead;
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
    const firstNum = readNumberMarker(body.slice(at));
    const afterFirstNum = at + (firstNum?.length ?? 0);
    // Split inline numbered answers on one line ("1) A 2) actually C not B 3) B 5) skip that 6) B").
    const inlineStarts: number[] = [];
    const inlineRe = /(?:[\s,;]|^)(((?:q|que|question)\s*\.?\s*|#\s*)?\d{1,2}\s*[).:])(?=\s+\S)/gi;
    for (const im of body.slice(afterFirstNum).matchAll(inlineRe)) {
      const fullMatch = im[0];
      const marker = im[1]!;
      const markerOffsetInMatch = fullMatch.length - marker.length;
      const pos = afterFirstNum + im.index! + markerOffsetInMatch;
      if (pos <= afterFirstNum) continue;
      const beforeMarker = body.slice(0, pos);
      if (/\b(?:phase|stage|release|milestone|version|v|step|round|part|option|choice|chapter|section|tier|level|no\.?|number)\s*$/i.test(beforeMarker)) continue;
      if (!firstNum && !/^(?:q|que|question|#)/i.test(marker) && !/[).]/.test(marker)) continue;
      if (readNumberMarker(body.slice(pos))) inlineStarts.push(pos);
    }
    const splitPoints = firstNum || inlineStarts.length >= 2 || (inlineStarts.length === 1 && /[.!?;,]\s*$/.test(body.slice(0, inlineStarts[0]!)))
      ? inlineStarts
      : [];
    const segments: [number, number][] = [];
    if (splitPoints.length) {
      let segStart = 0;
      for (const sp of splitPoints) {
        let segEnd = sp;
        while (segEnd > segStart && /\s/.test(body[segEnd - 1]!)) segEnd--;
        if (segEnd > segStart) segments.push([segStart, segEnd]);
        segStart = sp;
      }
      if (segStart < body.length) segments.push([segStart, body.length]);
    } else {
      segments.push([0, body.length]);
    }
    for (let si = 0; si < segments.length; si++) {
      const [segA, segB] = segments[si]!;
      const segRaw = body.slice(segA, segB);
      const segLead = segRaw.length - segRaw.trimStart().length;
      const segTrimmed = segRaw.trim();
      if (!segTrimmed) continue;
      const start = baseStart + segA + segLead;
      const end = start + segTrimmed.length;
      let segAt = si === 0 ? Math.max(0, at - segA - segLead) : 0;
      const line: ReplyLine = { start, end, bodyStart: start + segAt, contentStart: start + segAt };
      const n = readNumberMarker(segTrimmed.slice(segAt));
      if (n) {
        line.number = n.number;
        segAt += n.length;
        line.bodyStart = start + segAt;
      }
      const rest = segTrimmed.slice(segAt);
      const label = detectFieldLabel(rest);
      if (label) {
        const colon = rest.indexOf(':');
        const decision = LABEL_DECISION.find(([re]) => re.test(label.trim()))?.[1];
        if (colon >= 0 && decision) {
          line.labelDecision = decision;
          const skip = colon + 1 + (rest.slice(colon + 1).length - rest.slice(colon + 1).trimStart().length);
          line.bodyStart = start + segAt + skip;
        }
      }
      if (line.bodyStart >= end) {
        // A bare "2." with nothing after it: keep the whole line visible as one fragment.
        line.bodyStart = start;
        delete line.number;
      }
      lines.push(line);
    }
  }
  return lines;
}

/** "2." "2)" "2:" "2 -" "Q2" "#2" at the start of a line. "2.5L" and "10 Dec" are not markers. */
function readNumberMarker(s: string): { number: number; length: number } | null {
  // "Regarding Q3, ...", "For Q2: ...": the question it answers, never a calendar quarter.
  const ref = REF_LEAD_RE.exec(s);
  if (ref) {
    const tail = /^[\s,:.)\-–—]*/.exec(s.slice(ref[0].length))![0];
    const length = ref[0].length + tail.length;
    return length >= s.trimEnd().length ? null : { number: Number(ref[1]), length };
  }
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

const CLAUSE_START_RE = /^(?:and\s+)?(?:maybe|perhaps|probably|possibly|but|so|because|since|as|first|then|also|we|i|it|they|that|which|this|the|our|my|let\s+me|not|no|only|just|if|once|after|before|until|for\s+now|till|later|please|can|will|would|should|still|otherwise|skip|drop|remove|exclude|cancel|scrap|forget|leave\s+out|hata(?:o|\s+do)?|nikal(?:o|\s+do)?|(?:also\s+)?(?:add|include)\s+(?:a|an|the|some|more|another|online|our))\b/i;
const SCOPING_LABEL_RE =
  /^(?:budget|deadline|launch(?:\s+date)?|go[- ]?live|timeline|pages?|screens?|platform|hosting|domain|integrations?|features?|acceptance|sign[- ]?off|wording|content|copy|logo|photos?)(?:\s*[:=-]\s*\S|\s+(?!(?:and|or|too|also|as\s+well|only|please|thanks?|pls)\b)\S)/i;
const SCOPING_VALUE_RE = /^(?:wordpress|webflow|shopify|wix|custom\s+build|online\s+payments?)\b/i;
const LIST_GOVERNING_NEG_RE = /\b(?:no|not|don'?t|do\s+not|without|skip|drop|remove|exclude|leave\s+out|never|avoid)\b/i;
const LABEL_HAS_VALUE_CUE_RE = /[:=₹$€£\d]|\b(?:is|are|will|by|on|in|for|before|after|within|around|about)\b/i;
const PRONOUN_REASON_TAIL_RE = /^(?:(?:we|i|our\s+team|my\s+team|they)\s+(?:already|currently|just|also)?\s*(?:pay|paid|have|use|own|know|prefer|like)\s+(?:for\s+)?(?:it|that|this|them)|(?:because|since|as)\s+(?:we|i)\s+(?:already\s+)?(?:pay|paid|have|use|own)\s+(?:for\s+)?(?:it|that|this|them)|(?:it|that)(?:'s|\s+is)\s+(?:already\s+)?(?:paid\s+for|set\s+up|ready|live|active))\b[^,.;!?]*$/i;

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
  let prevComma = 0;
  let lastSentenceStart = 0;
  for (const m of body.matchAll(/,/g)) {
    const next = body.slice(m.index + 1);
    const trimmedNext = next.trimStart();
    if (CLAUSE_START_RE.test(trimmedNext)) {
      // "Referral rewards, perhaps next Ugadi": a tail that is only a doubt about when stays with the item it qualifies.
      const tail = next.split(/[,.;!?]/)[0]!;
      const left = body.slice(0, m.index);
      if (/^\s*(?:maybe|perhaps|probably|possibly)\b/i.test(tail) && findLaterCue(tail) && !findLaterCue(left.split(/[,.;!?]/).pop()!) && itemAroundCue(tail, findLaterCue(tail)!) === '') {
        prevComma = m.index + 1;
        continue;
      }
      // "wix please, we already pay for it": explanatory pronoun reason stays with its answer rather than splitting into a second item.
      if (PRONOUN_REASON_TAIL_RE.test(tail.trim()) && !findHedge(tail) && !findLaterCue(tail) && !findMoney(tail).length) {
        prevComma = m.index + 1;
        continue;
      }
      cuts.push(m.index + 1);
      lastSentenceStart = m.index + 1;
    } else {
      // "English only for now, Kannada maybe next Ugadi": a doubt or a later cue after the comma starts a clause of its own.
      const tail = next.split(/[,.;!?]/)[0]!;
      const left = body.slice(lastSentenceStart, m.index).split(/[.;!?]/).pop()!;
      if (tail.trim() && !/\d/.test(tail) && (findHedge(tail) || findLaterCue(tail)) && !findHedge(left) && !findLaterCue(left)) {
        cuts.push(m.index + 1);
        lastSentenceStart = m.index + 1;
      } else {
        const leftClause = body.slice(Math.max(prevComma, lastSentenceStart), m.index).split(/[.;!?]/).pop()!;
        const isHinglishSplit =
          /\b(?:chahiye|chaiye|chahie|lagao|laga\s+do|daal\s+do|dal\s+do|add\s+karo|kar\s+do|karo|kardo|rakho|rakhna|banao|bana\s+do|zaroori\s+hai|must\s+hai|nahi|nahin|nai|nhi|mat)\s*$/i.test(leftClause) &&
          !/^(?:and|or|aur)\b/i.test(trimmedNext) &&
          tokens(tail).length >= 1;
        const isDenialCommaSplit =
          /\b(?:not\s+(?:needed|ned+ed|required|reqd|necessary|ness?ess?ary|wanted)|no\s+need|not\s+for\s+now|skip\s+it)\s*$/i.test(leftClause) &&
          tokens(tail).length >= 1;
        if (isHinglishSplit || isDenialCommaSplit) {
          cuts.push(m.index + 1);
          lastSentenceStart = m.index + 1;
        } else if (SCOPING_LABEL_RE.test(trimmedNext) || SCOPING_VALUE_RE.test(trimmedNext)) {
          const leftDec = inferDecision(leftClause);
          const rightDec = inferDecision(tail);
          const sameCategory = Boolean(leftDec && rightDec && leftDec === rightDec);
          const leftHasSubstance =
            Boolean(leftDec || /\d/.test(leftClause) || findMoney(leftClause).length > 0) ||
            (!onlyFiller(leftClause) && !isGreeting(leftClause) && !/^(?:hi|hello|hey|dear|thanks?)\b/i.test(leftClause.trim()) && tokens(leftClause).length > 0);
          const isLabel = SCOPING_LABEL_RE.test(trimmedNext);
          const leftScope = left.length > 240 ? left.slice(-240) : left;
          const leftGovernsList = LIST_GOVERNING_NEG_RE.test(leftScope) || Boolean(findLaterCue(leftScope));
          if (leftHasSubstance && !sameCategory && (isLabel ? (!leftGovernsList || LABEL_HAS_VALUE_CUE_RE.test(tail)) : (Boolean(leftDec) && !leftGovernsList))) {
            cuts.push(m.index + 1);
            lastSentenceStart = m.index + 1;
          }
        }
      }
    }
    prevComma = m.index + 1;
  }
  for (const m of body.matchAll(/\s+(?=(?:but|however)\s)/gi)) cuts.push(m.index);
  // "Budget sixty thousand — sorry, seventy", "55k—no wait, 65k": the words taken back end before the correction.
  for (const m of body.matchAll(/\s*[—–]\s*(?=(?:no\s*,?\s*wait|wait\s*,?\s*no|sorry|i\s+mean|scratch\s+that|correction|make\s+(?:it|that)|actually)\b)|\s+-+\s*(?=(?:no\s*,?\s*wait|sorry|i\s+mean|scratch\s+that|actually)\b)|(?<=\w)-(?=(?:no\s*,?\s*wait|sorry|i\s+mean)\b)|\s+(?=(?:no\s*,?\s*wait|wait\s*,?\s*no|scratch\s+that)\b)/gi)) if (m.index > 0) cuts.push(m.index);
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
  // Who writes the text, which language, who tests or signs off: the words of these questions beat "pages" in the same sentence.
  ['content', /\b(?:who\s+(?:will\s+)?(?:write|writes|draft|drafts)\b|(?:the\s+)?(?:text|copy|wording)\b|languages?\b|translations?\b)/i],
  ['integrations', /\b(?:gateways?|payment\s+providers?|crm|connect(?:ed|ing)?\b|integrat\w*)/i],
  ['acceptance', /\b(?:test(?:s|ed|ing)?|check(?:s|ed|ing)?|sign[- ]?off|approve\s+(?:the\s+)?(?:site|website|design|final)|speed|how\s+(?:fast|quickly)|loads?\b|loading|devices?|phones)\b/i],
  ['pages', /\b(?:pages?|screens?|sitemap)\b/i],
  ['hosting', /\b(?:hosting|hosted|domain|ssl|servers?)\b/i],
  ['integrations', /\b(?:gateways?|payment\s+methods?|third[- ]party|integrat\w*|connect(?:ed|ing)?\b|apis?\b|courier|crm|razorpay|stripe|upi|paypal|zapier|mailchimp|calendly|google\s+maps|sms|shipping)\b/i],
  ['platform', /\b(?:platforms?|wordpress|webflow|shopify|wix|squarespace|tech(?:nology)?|stack|android|ios|iphone|framework|cms|react|flutter)\b/i],
  ['assets', /\b(?:logo|photos?|images?|pictures?|brand\w*|colou?rs?|fonts?|videos?|footage|graphics|artwork|illustrations?)\b/i],
  ['content', /\b(?:text|copy|content|wording|written|descriptions?|articles?|translations?|languages?)\b/i],
  ['acceptance', /\b(?:sign[- ]?off|approv\w+|revisions?|rounds?\s+of\s+changes|acceptance|definition\s+of\s+done|finished|testing|speed|loads?|loading|devices?|phones)\b/i],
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
const DENY_RE = /^(?:no|nope|nah|nahi|nahin|not\s+(?:needed|ned+ed|required|reqd|necessary|ness?ess?ary|wanted|included))(?![\p{L}\p{N}])[\s,.!:;-]*$/iu;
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
export const DELEGATE_RE = /\b(?:whatever\s+(?:you|u)\s+(?:think|feel|decide|prefer)|up\s+to\s+you|your\s+(?:call|choice|decision)|you\s+decide|(?:proceed|continue|go\s+ahead)\s+(?:as\s+(?:you|u)\s+(?:think|see|feel)|however\s+(?:you|u)\s+(?:want|prefer|think))|as\s+(?:you|u)\s+(?:think|feel|see)\s+(?:best|fit|right|appropriate)|go\s+ahead\s+with\s+whatever|you\s+choose|surprise\s+me)\b/i;

/** Acceptance of the freelancer's/AI's suggested defaults ("Go with whatever you suggested"). */
export const SUGGESTED_ACCEPT_RE = /\b(?:go(?:\s+ahead)?\s+with|use|take|keep|accept|apply|agree\s+(?:to|with)|stick\s+(?:to|with)|follow|do)\s+(?:what(?:ever)?|anything|everything|the\s+(?:ones?|options?|defaults?))\s+(?:you(?:'ve|\s+have)?\s+)?(?:suggested|recommended|proposed|assumed|listed|shared)|\b(?:your|the)\s+(?:suggested|recommended|assumed)\s+(?:defaults?|options?|values?|choices?|answers?)|\bgo\s+with\s+your\s+(?:suggestions?|recommendations?|assumptions?)\b/i;

/** Meta explanation/retraction clause ("the insta one was a mistake", "that date was a typo") naming no new scope. */
export function isRetractionComment(s: string): boolean {
  const t = s.trim();
  return /^(?:(?:the|that|this|our|my)\s+)?[\w\s'-]{0,36}\b(?:was|is|were)\s+(?:just\s+|simply\s+)?(?:a\s+)?(?:mistake|typo|error|wrong|incorrect|outdated|accidental|old\s+(?:date|info|number|figure|post))\b|^(?:please\s+)?(?:ignore|disregard|forget)\s+(?:the|that|our)\s+(?:earlier|old|previous|other|insta\w*)\b/i.test(t);
}

/* -------------------------------------------------------------------------------------------- hedges */

/**
 * Doubt about the answer itself. "Will send" is a promise, not a hedge; "will confirm" is. Phase cues ("later",
 * "phase 2") are not here: they decide where an item goes, not whether it is wanted.
 */
const TENTATIVE_RE = /\b(?:maybe|perhaps|probably|possibly|might|may\s+be|may\s+(?:need|want|add|have|include|also)|not\s+(?:sure|certain|decided|final|confirmed)|unsure|undecided|yet\s+to\s+(?:decide|confirm|finali[sz]e)|haven'?t\s+(?:decided|finali[sz]ed|confirmed)|have\s+not\s+(?:decided|finali[sz]ed|confirmed)|don'?t\s+know|do\s+not\s+know|no\s+idea|idk|i\s+(?:think|guess|suppose|feel)|(?:i['’]?ll|we['’]?ll|will|shall|need\s+to|have\s+to|let\s+me|going\s+to|gotta|must)\s+(?:check|confirm|ask|discuss|decide|think|revert|clarify|finali[sz]e|talk|speak|consult)|(?:will|shall|let\s+me|i['’]?ll|we['’]?ll)\s+(?:let\s+you\s+know|get\s+back|come\s+back|update\s+you)|(?:check|checking|confirm|confirming|discuss|discussing|ask(?:ing)?)\s+(?:with|my|the|our|him|her|them)\b|depends|tbd|tbc|shayad|pata\s+nahi|we'?ll\s+see|will\s+see|if\s+possible|ideally|hopefully|(?:can|could|may|might)\s+(?:go|stretch|extend)\s+(?:up\s+)?to|up\s+to|at\s+most|not\s+more\s+than|approx(?:imately)?\.?|roughly|around(?=\s*(?:[₹$€£]|\d))|about(?=\s*(?:[₹$€£]|\d))|or\s+so|something\s+like|let(?:['’]?s|\s+us)\s+(?:discuss|see|think|talk|wait|decide|check|confirm|ask|verify|finali[sz]e)|let\s+me\s+see|(?:will|shall|i'?ll|we'?ll)\s+tell\s+you\s+(?:after|once|when|later)|(?:pooch|puch|poochh|soch|dekh|check|confirm|baat|discuss|ask|puchh)\w*\s*(?:ke|kar|karke|krke|kr)\s+bata\w*|bata(?:unga|ungi|yenge|aunga|ayenge)|bata(?:ta|ti)\s+h(?:oon|un)|dekh(?:te|ege|enge|unga|ungi)(?:\s+h(?:ain|ai))?|still\s+(?:sketch\w*|work\w*\s+on|being\s+\w+|in\s+progress|design\w*|think\w*|decid\w*|figur\w*|draft\w*|finali[sz]\w*|wait\w*)|not\s+ready(?:\s+yet)?|pending|in\s+progress|work\s+in\s+progress|being\s+(?:designed|finali[sz]ed|worked\s+on|drafted|created))\b/i;

export interface Hedge extends Range {
  text: string;
}

/** The first doubtful phrase in a clause (offsets are inside `s`). */
export function findHedge(s: string): Hedge | null {
  // "may\u200Bbe" reads as "maybe" to the client: match on the visible text, quote the original (tester report).
  const v = visible(s);
  const m = TENTATIVE_RE.exec(v.text);
  if (!m) return null;
  // "up to you" and "at most" before a non-amount are not doubt about the answer.
  if (/^up\s+to$/i.test(m[0]) && /^\s+you\b/i.test(v.text.slice(m.index + m[0].length))) return null;
  const r = originalRange(v, m.index, m.index + m[0].length);
  return { start: r.start, end: r.end, text: s.slice(r.start, r.end) };
}

/**
 * "Logo hasn't been sent yet", "still being designed", "yet to buy the domain", "abhi tak book nahi hua", "logo abhi
 * baaki hai": the thing is not ready or not done, so the reply reports a status, not an answer (cross-model read-back).
 */
export const PENDING_RE = /\b(?:(?:(?:has|have|had|is|are|was|were)\s*n['’]?t|(?:has|have|is|are|was|were)\s+not|not)\s+(?:yet\s+)?(?:been\s+)?(?:sent|shared|given|finali[sz]ed|approved|received|decided|booked|bought|purchased|registered|made|done|ready|clicked|shot|written|delivered|designed|created|uploaded|confirmed|sorted|arranged|completed|prepared)\b|still\s+(?:being\s+[a-z]+|in\s+progress|pending|waiting|sketching|working\s+on|checking|deciding|finali[sz]ing|thinking|designing|writing|editing|preparing|shooting|figuring|making|drafting|discussing)\b|(?:is|are)\s+(?:still\s+)?pending\b|yet\s+to\s+(?:be\s+)?[a-z]+|abhi(?:\s+tak)?\b[^.!?;,]{0,30}?\b(?:nahi|nahin|nai)\b|baaki\s+(?:hai|he|h)\b|pending\s+(?:hai|he|h)\b)/i;

/** "we can think about it after Diwali", "we'll look into it in phase 3", "dekhenge": a later item only to be considered. */
export const CONSIDER_LATER_RE = /\b(?:(?:we|i|you)\s*(?:can|could|may|might|will|shall|'ll|’ll)\s+(?:also\s+|then\s+|maybe\s+)?(?:look\s+(?:at|into)|think\s+(?:about|of|over)|consider|re-?visit|discuss|explore|see|check|review|decide|talk\s+about|evaluate)|will\s+see|(?:dekh|soch)\s*(?:lenge|enge)|dekhenge|sochenge|baat\s+karenge)\b/i;

/** "sharing them on Drive today", "will send the menu PDF tomorrow": the date is when material arrives, not the launch. */
export const HANDOVER_RE = /\b(?:shar(?:e|es|ed|ing)|send(?:s|ing)?|sent|upload(?:s|ed|ing)?|giv(?:e|es|ing)|hand(?:s|ing)?\s+(?:it\s+|them\s+)?over|drop(?:s|ping)?\s+(?:it|them|off)|e-?mail(?:s|ed|ing)?|whatsapp(?:ed|ing)?|forward(?:s|ed|ing)?|bhej\w*)\b(?!\s+(?:me|us)\b)/i;
/** Words that tie a date to the launch even inside a hand-over sentence. */
export const STRICT_LAUNCH_RE = /\b(?:launch(?:ed|ing)?|go[- ]?live|live|deadline|due|release[ds]?|site\s+(?:open|opens|ready))\b/i;

/** A cap or approximate amount: "up to 50k", "around 40k", "can go up to 1.5L", "30k se zyada nahi". Not "budget is 40k". */
export function isApproximateMoney(s: string): boolean {
  return /\b(?:(?:can|could|may|might)\s+(?:go|stretch|extend)\s+(?:up\s+)?to|up\s*to|upto|not\s+more\s+than|at\s+most|around|about|approx(?:imately)?\.?|roughly|or\s+so|somewhere\s+(?:around|near)|ballpark|se\s+(?:zyada|jyada|jada|zada|upar|oopar)\s+(?:nahi|nahin|nai|nhi|mat))\b/i.test(s);
}

/* ------------------------------------------------------------------------------------------- phase */

export interface LaterCue extends Range {
  text: string;
  conditional: boolean;
  timing: boolean;
}

/** A real "later / phase 2 / next year / not now" cue in the clause (scope.ts traps already removed). */
const LATER_LABEL_RE = /^(?:(?:stage|release|milestone|version|v)\s*(?:#|no\.?\s*)?(?:2|3|4|two|three|four|ii|iii|iv)|second\s+(?:stage|release|version)|next\s+(?:stage|release|version))\s*[:\-–—)]+\s*/i;

/** Later wording scope.ts does not know: Hinglish, "next <festival>", "in Q2", "after the monsoon", "revisit". */
export const FESTIVAL_NAMES = 'ugadi|diwali|deepavali|pongal|sankranti|makar\\s+sankranti|holi|onam|navratri|dussehra|dasara|eid|christmas|xmas|easter|raksha\\s+bandhan|rakhi|durga\\s+puja|ganesh\\s+chaturthi|baisakhi|vaisakhi|vishu|lohri|bihu|chhath|janmashtami|dhanteras|new\\s+year(?:[\'’]?s)?';
const FESTIVAL = `${FESTIVAL_NAMES}|season|festival|quarter|semester|term|summer|winter|monsoon`;
const EXTRA_LATER: RegExp[] = [
  /\bbaad\s+(?:mein|me|main)\b|\bbaadme\b|\bagle\s+(?:saal|sal|mahine|mahina|hafte|quarter|season)\b|\bage\s+(?:chalke|chalkar)\b/i,
  new RegExp(`\\bnext\\s+(?:${FESTIVAL})\\b`, 'i'),
  new RegExp(`\\bafter\\s+(?:the\\s+)?(?:${FESTIVAL}|rains?|exams?|festivities|harvest|elections?)\\b`, 'i'),
  /\b(?:in|by|during|from|till|until)\s+Q[2-4]\b/i,
  /\brevisit(?:ing)?\b/i,
];

/** "the later date", "the later one": a pick between dates, not a move to a later phase. */
const LATER_PICK_RE = /^\s+(?:one|date|dates|option|choice|deadline|launch)\b/i;

export function findLaterCue(s: string): LaterCue | null {
  const cues = findCues(s).cues.filter((c) => c.side === 'later' && !(/^later$/i.test(s.slice(c.start, c.end)) && LATER_PICK_RE.test(s.slice(c.end))));
  // A wish-word like "wishlist" or "nice to have" yields to a plain later cue beside it ("Wishlist agle saal").
  const c = cues.find((x) => !x.timing && !x.conditional) ?? cues.find((x) => !x.timing);
  if (c) return { start: c.start, end: c.end, text: s.slice(c.start, c.end), conditional: Boolean(c.conditional), timing: false };
  for (const re of EXTRA_LATER) {
    const m = re.exec(s);
    if (m) return { start: m.index, end: m.index + m[0].length, text: m[0], conditional: false, timing: false };
  }
  const t = cues[0];
  if (!t) {
    // "Stage 2: reviews", "Release 3 - blog": a numbered label in front of the item is a later phase, whatever the project calls its phases.
    const label = LATER_LABEL_RE.exec(s);
    return label ? { start: 0, end: label[0].length, text: label[0].trim(), conditional: false, timing: false } : null;
  }
  return { start: t.start, end: t.end, text: s.slice(t.start, t.end), conditional: Boolean(t.conditional), timing: Boolean(t.timing) };
}

/** "Not in the first version", "not for now", "for now no X": out of the launch scope, not a later phase. */
export const LAUNCH_QUALIFIER_RE = /\b(?:for\s+now|at\s+the\s+moment|right\s+now|first\s+(?:version|release|launch|phase)|initial\s+(?:version|release|launch)|at\s+launch|this\s+time|to\s+start\s+with|for\s+the\s+moment|v1|mvp)\b/i;

/* ----------------------------------------------------------------------------------------- exclusion */

const EXCL_LEAD_RE = /^(?:(?:oh|and|also|so|well|ok|okay|actually|btw|please|pls|yes|haan|but|however|then|plus|maybe|perhaps|probably|possibly)\b[\s,]*)*(?:(?:we|i)\s+)?(?:(?:don'?t|do\s+not|dont)\s+(?:need|want|require)|no\s+need\s+(?:for|of|to\s+(?:add|have|include|build|make))|(?:skip|drop|remove|exclude|avoid|cancel|ignore|scrap|without|leave\s+out|forget(?:\s+about)?)|(?:not|no|nahi)(?!\s+(?:later|more|less|sure|decided|yet|idea|clue|rush|hurry|problem|worries|issue|doubt|matter|thanks|wait|actually|sorry|hold\s+on)\b)(?:\s+(?:to|for|about)(?!\s+(?:now|the\s+(?:moment|time\s+being|first|initial)|first|initial|this\s+time|launch|start(?:ers)?|v1|mvp)\b))?)(?![\p{L}\p{N}'’])[\s,:-]*/iu;
const EXCL_TRAIL_RE = /\s+(?:(?:is|are|will\s+be|should\s+be|can\s+be|would\s+be)\s+)?(?:not\s+(?:needed|ned+ed|required|reqd|necessary|ness?ess?ary|wanted|included|in\s+(?:the\s+)?(?:first|initial)\s+(?:version|release|launch|phase)|for\s+now|at\s+launch|this\s+time|in\s+scope)|(?:isn|aren)'?t\s+(?:needed|ned+ed|required|necessary)|skipped|dropped|out\s+of\s+scope|mat\s+\w+|(?:nahi|nahin|nai|nhi)(?:\s+(?:chahiye|chaiye|chahie|rakhna|rakho|karna|karo|lagana|dalna|daalna|banao|hona))?(?=[\s,.!?;]*$))\b/i;
const NOT_EXCL_BEFORE_NAHI_RE = /\b(?:pata|confirm|pakka|final|tay|sure|ready|zyada|jyada|jada|zada|upar|oopar|se|tak|abhi|hua|hui|hue|hai|ho|payega|paega|chalega|zaroori|jaruri)$/i;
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
    if (/^(?:nahi|nahin|nai|nhi)$/i.test(trail[0].trim()) && NOT_EXCL_BEFORE_NAHI_RE.test(s.slice(0, trail.index).trim())) return null;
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
const MONEY_ITEM_RE = /(?:(₹|\brs\.?|\binr|\$|\b(?:usd|eur|gbp)|€|£)\s?)?(\d{1,3}(?:\.\d{3})+,\d{1,2}|\d{1,3}(?:\.\d{3}){2,}|\d(?:[\d,]*\d)?(?:\.\d+)?)(?:\s?(crores?|cr|lakhs?|lacs?|lac|thousand|million|mn|k|l|m)(?![\p{L}\p{N}]))?(?:\s?(?:rupees?|rs\.?|inr|bucks|usd|eur|gbp|dollars?|euros?|pounds?)(?![\p{L}]))?/giu;
const NOT_MONEY_AFTER_RE = /^\s*(?:visitors?|users?|customers?|orders?|products?|photos?|pictures?|people|members?|views?|items?|skus?|followers?|subscribers?|downloads?|requests?|sessions?|pages?|rows?|students?|riders?|employees?|staff|days?|weeks?|months?|years?|hours?|minutes?|mins?|secs?|seconds?|px|kb|mb|gb|km|kg|%|sq|x\b)/i;
const GST_QUALIFIER_RE = /^(?:\s*\+\s*(?:\d+(?:\.\d+)?%\s*)?gst|\s+(?:plus|excl(?:uding|\.)?|incl(?:usive|\.)?(?:\s+of)?)\s+(?:\d+(?:\.\d+)?%\s*)?gst)\b/i;

function normalizeMoneyDigits(digits: string): string {
  if (/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(digits)) return digits.replace(/\./g, '').replace(',', '.');
  if (/^\d{1,3}(?:,\d{3})+\.\d{1,2}$/.test(digits)) return digits.replace(/,/g, '');
  if (/^\d+,\d{1,2}$/.test(digits)) return digits.replace(',', '.');
  if (/^\d{1,3}(?:\.\d{3}){2,}$/.test(digits)) return digits.replace(/\./g, '');
  return digits.replace(/,/g, '');
}

/** Amounts in a clause: "40k", "1.5L", "2.5 lakh", "₹60,000", "Rs. 50,000", "60000 rupees". */
export function findMoney(s: string): MoneyHit[] {
  const out: MoneyHit[] = [];
  for (const m of s.matchAll(MONEY_ITEM_RE)) {
    const cur = m[1];
    const digits = m[2]!;
    const unit = m[3]?.toLowerCase();
    const hasRupeeWord = /(?:rupees?|rs\.?|inr|bucks|usd|eur|gbp|dollars?|euros?|pounds?)\s*$/i.test(m[0]);
    const plain = normalizeMoneyDigits(digits);
    const big = /^\d{5,7}$/.test(plain) || (/,/.test(digits) && /^\d{1,3}(?:,\d{2,3})+$/.test(digits)) || /^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(digits);
    if (!cur && !unit && !hasRupeeWord && !big) continue;
    if (!cur && unit === 'm' && !hasRupeeWord) continue;
    const before = s.slice(0, m.index);
    const after = s.slice(m.index + m[0].length);
    if (/\d[:/.-]\s*$/.test(before) || /^[:/]\d/.test(after) || /\b(?:version|v|room|flat|no\.?|phone|call|whatsapp|\+91)\s*$/i.test(before)) continue;
    if (!cur && !hasRupeeWord && NOT_MONEY_AFTER_RE.test(after)) continue;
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
    const baseText = s.slice(m.index, end);
    const trailing = /^\s?(?:upfront|in\s+advance|advance|deposit)\b/i.test(s.slice(end));
    const role = trailing ? 'installment' : classifyMonetaryRole(s, baseText, s.slice(end));
    const gstMatch = (role === 'project_price' || role === 'unknown') && !isRange ? GST_QUALIFIER_RE.exec(s.slice(end)) : null;
    if (gstMatch) end += gstMatch[0].length;
    const text = s.slice(m.index, end);
    out.push({ start: m.index, end, text, amount: value, role, hasCurrency: Boolean(cur) || hasRupeeWord, isRange });
  }
  for (const w of findWordMoney(s)) if (!out.some((o) => w.start < o.end && o.start < w.end)) out.push(w);
  return out.sort((a, b) => a.start - b.start);
}

const WORD_NUM: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14,
  fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const WORD_UNIT = 'one|two|three|four|five|six|seven|eight|nine';
const WORD_NUM_RE = `(?:half\\s+an?|dedh|dhai|(?:${WORD_UNIT}|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[\\s-]+(?:${WORD_UNIT}))?)`;
const WORD_MONEY_RE = new RegExp(`\\b(${WORD_NUM_RE})(\\s+and\\s+(?:a\\s+)?half)?\\s+(thousand|hazaar|lakhs?|lacs?|crores?)(?:\\s?(?:rupees?|rs\\.?|inr)(?![\\p{L}]))?`, 'giu');
const WORD_MULT: Record<string, number> = { thousand: 1e3, hazaar: 1e3, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, crore: 1e7, crores: 1e7 };

/** "thirty thousand rupees", "twenty five thousand", "two and a half lakh", "dedh lakh". */
function findWordMoney(s: string): MoneyHit[] {
  const out: MoneyHit[] = [];
  for (const m of s.matchAll(WORD_MONEY_RE)) {
    const words = m[1]!.toLowerCase().split(/[\s-]+/);
    let n = 0;
    if (words[0] === 'dedh') n = 1.5;
    else if (words[0] === 'dhai') n = 2.5;
    else if (words[0] === 'half') n = 0.5;
    else for (const w of words) n += WORD_NUM[w] ?? 0;
    if (m[2]) n += 0.5;
    const value = n * (WORD_MULT[m[3]!.toLowerCase()] ?? 1);
    if (!(value > 0)) continue;
    let end = m.index + m[0].length;
    const after = s.slice(end);
    const hasRupeeWord = /(?:rupees?|rs\.?|inr)\s*$/i.test(m[0]);
    if (!hasRupeeWord && NOT_MONEY_AFTER_RE.test(after)) continue;
    const trailing = /^\s?(?:upfront|in\s+advance|advance|deposit)\b/i.test(after);
    const role = trailing ? 'installment' : classifyMonetaryRole(s, m[0], after);
    const gstMatch = role === 'project_price' || role === 'unknown' ? GST_QUALIFIER_RE.exec(after) : null;
    if (gstMatch) end += gstMatch[0].length;
    const text = s.slice(m.index, end);
    out.push({ start: m.index, end, text, amount: value, role, hasCurrency: hasRupeeWord, isRange: false });
  }
  return out;
}

/** "25k, no wait, actually 30k": when the client corrects themselves between two amounts, the last one stands. */
const CORRECTION_RE = /\b(?:no\s*,?\s*wait|wait\s*,?\s*no|actually|sorry|i\s+meant?|make\s+(?:it|that)|scratch\s+that|correction|oops|my\s+bad|no\s+no|rather|change\s+(?:it\s+)?to|final(?:\s+final)?)\b/i;
export function lastCorrectedMoney(s: string, hits: MoneyHit[]): MoneyHit | undefined {
  let chosen: MoneyHit | undefined;
  for (let i = 1; i < hits.length; i++) if (CORRECTION_RE.test(s.slice(hits[i - 1]!.end, hits[i]!.start))) chosen = hits[i];
  return chosen;
}
export function lastCorrectedDate(s: string, hits: DateHit[]): DateHit | undefined {
  let chosen: DateHit | undefined;
  for (let i = 1; i < hits.length; i++) if (CORRECTION_RE.test(s.slice(hits[i - 1]!.end, hits[i]!.start))) chosen = hits[i];
  return chosen;
}
/** A clause that opens by taking back what came before ("Actually make it 45k", "no wait, 30k", "budget final final 75,000 rs"). */
export const CORRECTION_LEAD_RE = /^\W*(?:(?:but|and)\s+)?(?:(?:budget|deadline|launch(?:\s+date)?|price)\s+final(?:\s+final)?\b|final(?:\s+final)?\s*[:\-–—]|no\s*,?\s*(?:wait|actually|sorry|make|it'?s|i\s+meant?)|actually|wait|sorry|i\s+meant?|make\s+(?:it|that)|scratch\s+that|correction|oops|my\s+bad|rather)\b/i;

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
    if (/^(?:(?:in|within|after|for|under|over|every)\s+)?(?:\d+(?:\.\d+)?|an?|one|two|three)\s*(?:minutes?|mins?|hours?|hrs?|seconds?|secs?|ms)\b/i.test(raw)) continue;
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

/* ------------------------------------------------------------------------------------- speed, options, many answers */

const SPEED_VERB_RE = /\b(?:open|opens|opening|load|loads|loading|loaded|khul\w*|render\w*|respond\w*|responsive|fast|quick\w*|slow)\b/i;
const SPEED_UNIT_RE = /\b\d+(?:\.\d+)?\s*(?:s|sec|secs|second|seconds|ms|milliseconds?)\b/i;
const SPEED_NET_RE = /\b(?:[2-5]g|slow\s+(?:internet|network|connection)|low[- ]end\s+(?:phones?|devices?)|cheap\s+phones?)\b/i;

/** "must open in 3 seconds on 4G", "3 second mein khulni chahiye": a performance requirement in the client's own words. */
export function isSpeedRequirement(s: string): boolean {
  return SPEED_VERB_RE.test(s) && (SPEED_UNIT_RE.test(s) || SPEED_NET_RE.test(s));
}

export interface PickOption {
  value: string;
  /** ISO day, for date options. */
  iso?: string;
}

const OPT_LEAD_VERB = /\b(?:use|using|prefer|want|like|pick|choose|select|go\s+with|going\s+with|need|have|add|include|take|between|launch\s+on|on|from|for|with|be|is|are|do|does|did|should|shall|can|will|would)\s+/gi;

/** The alternatives a sent question offers ("Razorpay or PayU?", "on 3 March or 17 March?"), in the order it gives them; [] unless there are two or more. */
export function questionOptions(question: string, now: Date): PickOption[] {
  const text = question.replace(/\([^)]*\)/g, ' ').replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!/\bor\b|\//i.test(text)) return [];
  const dates = findDates(text, now).filter((d) => d.certainDay && !d.isRange && !d.isRelativeOffset);
  if (dates.length >= 2) return dates.map((d) => ({ value: `${d.text} (${d.iso})`, iso: d.iso }));
  // The part after the last colon holds the list when there is one: "Which gateway: Razorpay, PayU or Stripe?"
  let list = text.replace(/[?!.]+$/, '');
  const colon = list.lastIndexOf(':');
  if (colon >= 0 && /\bor\b|\//i.test(list.slice(colon + 1))) list = list.slice(colon + 1);
  const sepAt = list.search(/\s*,\s*|\s+or\s+|\s*\/\s*/i);
  if (sepAt < 0) return [];
  let head = list.slice(0, sepAt);
  const rest = list.slice(sepAt);
  let cut = 0;
  for (const m of head.matchAll(OPT_LEAD_VERB)) cut = m.index + m[0].length;
  head = head.slice(cut).trim();
  if (cut === 0 && head.split(/\s+/).length > 3) head = head.split(/\s+/).slice(-2).join(' ');
  const parts = [head, ...rest.split(/\s*,\s*|\s+or\s+|\s*\/\s*/i)];
  const out: PickOption[] = [];
  for (const raw of parts) {
    const v = raw.replace(/^(?:and|or|either|whether|between)\s+/i, '').replace(/^(?:a|an|the|our|your)\s+/i, '').split(/\s+(?:for|in|on|at|as|to|with)\s+/i)[0]!.replace(/[\s,.;:!?-]+$/g, '').trim();
    if (!v || !/[\p{L}\p{N}]/u.test(v) || v.split(/\s+/).length > 4) continue;
    out.push({ value: `${v[0]!.toUpperCase()}${v.slice(1)}` });
  }
  return out.length >= 2 ? out : [];
}

const MULTI_AFFIRM = '(?:yes|yeah|yep|yup|ya|haan|han|ok|okay|sure|done|confirmed|locked|agreed|approved|fine|final|finalised|finalized|correct|good|sorted|go\\s+ahead|theek\\s+hai|thik\\s+hai|ho\\s+gaya|great|perfect)';
const MULTI_DENY = '(?:no|nope|nah|nahi|nahin|skip|drop|not\\s+needed|not\\s+ned+ed|not\\s+required|cancel)';
const MULTI_FILL = '(?:to|for|on|and|aur|both|all|the|these|those|are|is|was|were|please|pls|thanks|thank\\s+you|then|so|questions?|ques|que|q|no|number|numbers|nos?|point|points)';

/**
 * "#2 and #3 yes, locked", "2 & 3 done", "Yes to 1 and 3", "Q2, Q3 confirmed": one line that gives the same answer to
 * several numbered questions. Returns the question numbers and whether the answer is no; null for anything else
 * (a line with any other word or amount in it, or a mix of yes and no, is read the ordinary way).
 */
export function readManyAnswers(line: string): { numbers: number[]; no: boolean } | null {
  const t = line.trim();
  if (!t) return null;
  const numbers: number[] = [];
  let rest = t.replace(/(?:\b(?:q|que|ques|question|no\.?|number)\s*\.?\s*|#\s*)?(?<![\d.])(\d{1,2})(?![\d.]*\d|[\p{L}%])/giu, (_m, n: string) => { numbers.push(Number(n)); return ' '; });
  if (!numbers.length) return null;
  const yes = new RegExp(`\\b${MULTI_AFFIRM}(?![\\p{L}])`, 'giu');
  const deny = new RegExp(`\\b${MULTI_DENY}(?![\\p{L}])`, 'giu');
  const hasYes = new RegExp(`\\b${MULTI_AFFIRM}(?![\\p{L}])`, 'iu').test(rest) || /(?:👍|✅|✔️)/u.test(rest);
  const hasNo = new RegExp(`\\b${MULTI_DENY}(?![\\p{L}])`, 'iu').test(rest.replace(new RegExp(`\\b(?:no\\.|number)\\s*$`, 'i'), ''));
  if (hasYes === hasNo) return null;
  rest = rest.replace(yes, ' ').replace(deny, ' ').replace(new RegExp(`\\b${MULTI_FILL}(?![\\p{L}])`, 'giu'), ' ').replace(/[\p{Extended_Pictographic}\uFE0F\u200D&+,;:.\-–—/#!()\s]+/gu, '');
  if (rest) return null;
  const uniq = [...new Set(numbers)];
  if (uniq.length < 1 || (uniq.length < 2 && !/^(?:yes|yeah|yep|ok|okay|sure|no|nope)\s+(?:to|for)\b/i.test(t))) return null;
  return { numbers: uniq, no: hasNo };
}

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

const LEAD_FILLER_RE = /^(?:(?:oh|and|also|so|well|ok|okay|actually|btw|yes|yeah|yep|yup|ya|haan|sure|please|pls|(?:do\s+)?you\s+(?:want|need)|would\s+you\s+like|(?:should|shall|do)\s+we\s+(?:add|have|include|need)|can\s+you|could\s+you|would\s+you|will\s+you|we\s+(?:want|need|would\s+like|also\s+need|also\s+want)|i\s+(?:want|need|would\s+like)|let'?s|add|include|have|go\s+with|going\s+with|with|just|only|one\s+more\s+thing|forgot\s+to\s+(?:say|mention)|forgot|by\s+the\s+way|another\s+thing|also\s+add|and\s+also)\b[\s,:.-]*)+/i;
const TRAIL_FILLER_RE = /(?:\s*[,.;!?]+|\s+(?:(?:is|are|will\s+be|would\s+be)\s+(?:fine|ok|okay|good|great|needed|required|necessary|enough|sufficient|perfect|alright|all\s+right)|works?\s+(?:for\s+(?:us|me|both\s+of\s+us)|fine|well|perfectly)|suits?\s+(?:us|me)(?:\s+(?:fine|well))?|sounds?\s+(?:good|great|fine|perfect)|(?:is|are)\s+good\s+(?:for|with)\s+(?:us|me)|for\s+now|at\s+launch|please|pls|thanks|thank\s+you|too|also|as\s+well|both|only\s+for\s+now|we\s+forgot\s+to\s+mention\s+it|right\s+now|as\s+of\s+now|in\s+the\s+first\s+(?:version|release|launch)|to\s+start\s+with|initially))+\s*$/i;

/** True when nothing but agreement wording is left ("works for us.", "is fine", "sounds good"). */
export function onlyFiller(s: string): boolean {
  let t = s.trim();
  for (let i = 0; i < 4; i++) {
    const before = t;
    t = t.replace(LEAD_FILLER_RE, '').trim();
    // The trailing patterns start at a space ("15 March| works for us"), so put one back after the trim.
    t = ` ${t}`.replace(TRAIL_FILLER_RE, '').trim();
    if (t === before) break;
  }
  return !/[\p{L}\p{N}]/u.test(t);
}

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
  const connectors = /\b(?:is|are|will\s+be|can\s+be|should\s+be|would\s+be|to\s+be|also|can|could|will|should|let'?s|we'?ll|put|move|keep|do|have|leave|push|park|hold|wait|for|till|until|and|only|just|but|so|the|a|an|our|my|that|this|it|we|i|you|they|shall|may|might|would)\b/gi;
  const hedgeWords = /\b(?:maybe|perhaps|probably|possibly|shayad|hopefully|ideally|i\s+(?:think|guess|suppose)|not\s+sure)\b/gi;
  const verbTail = /\s+(?:(?:we|i|you)\s+)?(?:can|will|shall|could|may|might|would|should|'ll)\s+(?:also\s+)?(?:look\s+at|do|add|include|build|think\s+(?:about|of)|consider|revisit|discuss|take\s+up|plan|see|check|review|make|put|handle)\s*$/i;
  const verbLead = /^\s*(?:let'?s\s+)?(?:revisit|look\s+at|think\s+about|discuss|consider|take\s+up|review)\s+/i;
  const strip = (x: string) => x.replace(connectors, ' ').replace(hedgeWords, ' ').replace(/[\s,;:.\-–—]+/g, ' ').trim();
  const dangling = /\s+(?:in|for|by|till|until|from|during|on|at|to|after)\s*$/i;
  const left = strip(s.slice(0, cue.start).replace(dangling, '').replace(verbTail, '').replace(verbLead, ' '));
  if (left && /[\p{L}\p{N}]/u.test(left)) return left;
  const right = strip(s.slice(cue.end).replace(/^[\s:,-]+(?:for\s+)?/i, '').replace(verbLead, ' '));
  return right;
}
