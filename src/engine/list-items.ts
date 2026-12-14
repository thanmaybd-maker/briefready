/**
 * Requirements the client lists that no lexicon entry knows ("must have: donate button, 80G receipt email",
 * "Want a sales dashboard: revenue by region, top 10 customers, CSV download"). Round 3 found these were the largest
 * group of silently dropped launch requirements (dev set L: 16 of 77 labelled phrases quoted by nothing).
 *
 * Only an explicit list after a firm introducer is read ("must have:", "Launch needs:", "For the first version:",
 * "we need …,", "Phase 2:"). Each element becomes an ordinary item candidate, so hedges, negation, roles and phases
 * apply to it exactly as to a lexicon item; this module never sets a label.
 */
import type { DecisionKey } from './types';
import { ITEM_PATTERNS, PAGE_NAMES } from './lexicon';
import { overlapsAny, type Range, type Structure } from './segment';
import type { Candidate } from './interpret';

/** Introducers of a requirement list. Colon forms may list with "and" alone; the "we need" form needs a comma list. */
const INTRO_RE = new RegExp(
  [
    String.raw`\bmust[- ]haves?\s*:`,
    String.raw`\b(?:launch|v1|version\s+(?:1|one)|phase\s*(?:1|one|i)|first\s+(?:version|release)|mvp)\s+(?:needs?|must\s+have|should\s+have|includes?|will\s+have|has)\b\s*:?`,
    String.raw`\b(?:for|in)\s+(?:the\s+)?(?:first\s+(?:version|release)|launch|v1|phase\s*(?:1|one)|mvp|now)\s*[:,]`,
    // "Phase 2 after we raise funds:": a short qualifier may sit between the phase and the colon (critic audit C4).
    // "Version 2 (later):": a short bracket may sit between the label and the colon (blind set L3).
    String.raw`\b(?:phase[\s-]*(?:2|two|ii)\b|v2|version\s*(?:2|two)\b|later|after\s+launch|future)(?:\s+[\w'-]+){0,5}(?:\s*\([^)\n]{1,40}\))?\s*[:—–]`,
    // "Abhi ke liye hume chahiye: a, b aur c" is the Hinglish "we need: a, b and c" (blind set L3).
    String.raw`\b(?:features?|pages?|requirements?|scope|must\s+include|should\s+include|it\s+should\s+have|it\s+needs|needs?|wants?|chahiye|chahie|chaiye)\s*:`,
    String.raw`\b(?:we|i)\s+(?:really\s+|also\s+|definitely\s+|just\s+|only\s+|must\s+)?(?:need|want|require|include)\b(?:\s+the\s+following)?\s*:?`,
    String.raw`\b(?:banana|banwana|banwani)\s+(?:hai|hain)\b\s*[:,]?`,
    String.raw`\b(?:hume|humein|hamein|humhe|humko|hamko|mujhe|muje)\s+(?:bas\s+|sirf\s+|abhi\s+)?(?:(?:ye|yeh)\s+(?:sab\s+)?)?(?:chahiye|chahie|chaiye)\b\s*:?`,
    String.raw`\b(?:for\s+now|to\s+start(?:\s+with)?|initially|right\s+now|abhi|at\s+launch|for\s+(?:v1|launch|the\s+launch))\s*,?\s*(?:(?:we|i)\s+)?(?:just|only|bas)?\s*(?:put|add|build|make|include|show|give|need|want|create|ship)\b(?:\s+(?:us|me))?`,
    // "Version 1:", "Version 1 (launch):", "Phase-1 (MVP):", "MVP for our pet clinic app:" (blind set L3 / SYN-L02).
    String.raw`\b(?:launch|v1|mvp|phase[\s-]*(?:1|one|i)\b|version\s*(?:1|one)\b|first\s+(?:version|release))(?:\s+[\w'-]+){0,5}(?:\s*\([^)\n]{1,40}\))?\s*[:=]`,
    // "Want a simple sales dashboard on the web: a, b, c": the longer form first, or the bare "Want" would win (dev L-25).
    String.raw`\b(?:want|need)\s+(?:a|an)\s+[^:,.;\n]{3,60}?:`,
    String.raw`^\W*(?:need|want|required?|requirements?)\b`,
  ].join('|'),
  'gi',
);

const FINITE_VERB_RE = /\b(?:is|are|was|were|be|been|will|would|can|could|should|shall|may|might|must|do|does|did|have|has|had|let|please|pls|send|call|need|want|like|think|hope|know|see|decide|tell|confirm|discuss|wants|needs)\b/i;
const LEAD_SKIP_RE = /^(?:no|not|nothing|none|never|without|except|by|before|after|within|under|in|on|at|for|from|to|with|via|it|this|that|these|those|they|we|i|you|he|she|etc|someone|somebody|anyone|everyone|people|person|developers?|designers?|team|budget|deadline|timeline)\b/i;
/** Look and feel ("blue, white", "serif fonts") is not a feature list. */
const DESIGN_RE = /\b(?:blue|white|black|red|green|yellow|orange|purple|violet|pink|grey|gray|gold(?:en)?|silver|maroon|navy|teal|beige|pastel|cream|brown|colou?rs?|fonts?|themes?|look|feel|vibe|style)\b/i;
/** "someone to build it": an infinitive makes it a clause, not a thing. */
const INFINITIVE_RE = /\bto\s+(?!(?:the|our|my|your|a|an|each|every|all)\b)[a-z]+/i;
/** A list whose introducer is itself negated ("we don't want: …") is left to the lexicon and the exclusion rules. */
const NEGATED_INTRO_RE = /\b(?:no|not|never|without|don'?t|doesn'?t|won'?t|nahi|nahin|nobody|nothing)\b[^.;:\n]{0,30}$/i;
/** "go live by 20 January", "live before 1 Feb", "ready by Diwali": a launch phrase, never a buildable thing (critic audit C3). */
const LAUNCH_PHRASE_RE = /^(?:(?:and|or|also|plus|&)\s+)*(?:(?:go(?:es|ing)?|be|is|are|should\s+be|must\s+be|get(?:ting)?)\s+)?(?:live|launch(?:ed|es|ing)?|ready|delivered|up\s+and\s+running|completed?|finished|done)(?:\s+(?:by|before|on|in|until|till|within|from|after|around|latest|asap|soon|next|this|end)\b|\s*$)/i;
const LEAD_DROP_RE = /^(?:(?:and|or|also|plus|&|then|after\s+that|followed\s+by)\s+)*(?:(?:a|an|the|some|our|my)\s+)?/i;
/** "online report download (next year)", "measurement form later": the phase words are a cue for scope.ts, not part of the name. */
const TRAIL_CUE_RE = /(?:\s*\([^()]*\b(?:later|next\s+(?:year|month|quarter|phase|version)|phase[\s-]*\w+|v[2-9]|version\s*[2-9]|after\s+launch|eventually|future|maybe|optional|if\s+(?:budget|time|possible)|nice[\s-]to[\s-]have|for\s+now|at\s+launch|first)\b[^()]*\)?|\s+(?:later(?:\s+on)?|eventually|afterwards|right\s+away|first|too|as\s+well|dikhana\s+hai|dikhane\s+hain|rakhna\s+hai))+$/i;
const PP_RE = /\s+(?:with|via|through|using|for|from|on|in|of|by|to|showing|that|which)\s+/i;
const ADJ_ONLY_RE = /^(?:fast|quick|cheap|good|simple|clean|modern|nice|beautiful|responsive|easy|minimal|professional|elegant|colou?rful|attractive|premium|affordable|secure|safe|mobile[- ]friendly|seo[- ]friendly|bright|dark|light|big|small|basic|proper|neat|fresh|cool|classy)$/i;
/** One-word elements are kept only when they name a buildable thing. */
const HEAD_NOUN_RE = /^(?:[A-Z0-9]{2,}|blog|faq|faqs|gallery|catalogue|catalog|calendar|chat|map|search|filters?|login|cart|checkout|booking|bookings|reviews?|testimonials?|newsletter|portfolio|events?|offers?|menu|pricing|careers|team|downloads?|notices?|results?|courses?|products?|services?)$/i;
const PAGE_HEAD_RE = /\b(?:pages?|sections?|tabs?|listings?|information|info|details)$/i;

const MAX_ELEMENTS = 15;
const nonGlobal = (re: RegExp) => new RegExp(re.source, re.flags.replace('g', ''));
const KNOWN = [...ITEM_PATTERNS, ...PAGE_NAMES].map((p) => ({ re: nonGlobal(p.re), value: p.value }));

const APPOS_BUSINESS_RE =
  /^(?:(?:a|an|the)\s+)?(?:[\w'’-]+\s+){0,3}(?:studio|bakery|caf[eé]|restaurant|clinic|salon|gym|school|agency|firm|company|brand|shop|store|boutique|hotel|resort|practice|consultancy|charity|foundation|nonprofit|ngo|startup|business|team|collective|academy|institute|cent(?:re|er)|hospital|pharmacy|dentist|photographer|instructor|coach|consultant|therapist|architect|designer|lawyer|accountant|venue|museum|theat(?:re|er)|club|church|temple|mosque|parish|organi[sz]ation)(?:\s+(?:based\s+)?(?:in|from|at|near)\s+[\w\s'’-]{1,40})?$/i;
const EXPLICIT_LOCATION_FEATURE_RE =
  /\b(?:maps?|locator|finder|directions?|pin|embed|widget|pages?|portal|app|form|booking|gallery|directory|menu|calendar|search|filter|listing|listings)\b/i;

interface Piece { start: number; end: number }

function trimPiece(text: string, p: Piece): Piece | null {
  let { start, end } = p;
  while (start < end && /[\s"'“”‘’(*•·\-–—]/.test(text[start]!)) start++;
  while (end > start && /[\s"'“”‘’)*.!,;:]/.test(text[end - 1]!)) end--;
  const lead = LEAD_DROP_RE.exec(text.slice(start, end));
  if (lead) start += lead[0].length;
  const cue = TRAIL_CUE_RE.exec(text.slice(start, end));
  if (cue && cue.index > 0) {
    end = start + cue.index;
    while (end > start && /[\s"'“”‘’)*.!,;:]/.test(text[end - 1]!)) end--;
  }
  return end > start ? { start, end } : null;
}

/** Splits the list body into elements; returns null when the body is not a list. */
function splitList(text: string, body: Piece, colon: boolean): Piece[] | null {
  const raw = text.slice(body.start, body.end);
  const parts: Piece[] = [];
  let at = 0;
  for (const m of raw.matchAll(/\s*[,;]\s*/g)) {
    // "1,000 products" is a number, not two elements.
    if (/\d$/.test(raw.slice(0, m.index)) && /^\d/.test(raw.slice(m.index + m[0].length))) continue;
    // "for Clay Room, a pottery studio in Pune": an explanatory business apposition is context, not a feature list item.
    const beforeComma = raw.slice(at, m.index);
    const nextChunk = raw.slice(m.index + m[0].length).split(/[,;]/)[0]!.trim();
    if (m[0].includes(',') && /\bfor\s+(?:(?:my|our|a|an|the)\s+)?[A-Z0-9][\w'’&-]{1,30}(?:\s+[A-Z0-9][\w'’&-]{1,30}){0,4}$/.test(beforeComma)
      && APPOS_BUSINESS_RE.test(nextChunk) && !EXPLICIT_LOCATION_FEATURE_RE.test(nextChunk)) {
      continue;
    }
    parts.push({ start: body.start + at, end: body.start + m.index });
    at = m.index + m[0].length;
  }
  parts.push({ start: body.start + at, end: body.end });
  // The last element may hold "X and a Y": split it only when both sides look like separate things.
  const last = parts.pop()!;
  const lastText = text.slice(last.start, last.end);
  const masked = lastText.replace(/^\s*(?:and|&)\s+/i, (s) => ' '.repeat(s.length));
  let and = /\s+(?:and|&)\s+(?=(?:a|an|the|our|my|some)\s)/i.exec(masked);
  // "an enquiry form and studio timings", "fee details aur toppers page": the list's own last "and" (blind set L3).
  // Kept whole when one side is a lone word that names nothing ("terms and conditions page", "cakes and pastries").
  if (!and && (parts.length > 0 || colon)) {
    const m = /\s+(?:and|&|aur)\s+/i.exec(masked);
    if (m && m.index > 0) {
      const side = (x: string) => x.trim().replace(/^(?:a|an|the|our|my|some)\s+/i, '').replace(/[.!,;:]+$/, '');
      const left = side(masked.slice(0, m.index));
      const right = side(masked.slice(m.index + m[0].length));
      const n = (x: string) => x.split(/\s+/).filter(Boolean).length;
      const named = (x: string) => n(x) === 1 && HEAD_NOUN_RE.test(x);
      if ((n(left) >= 2 && (n(right) >= 2 || named(right))) || (n(right) >= 2 && named(left))) and = m;
    }
  }
  if (and && and.index > 0) {
    parts.push({ start: last.start, end: last.start + and.index }, { start: last.start + and.index + and[0].length, end: last.end });
  } else {
    parts.push(last);
  }
  // "build a neat website with a gallery, a form and a button": the thing being built comes first, the list after "with".
  const first = parts[0];
  if (first) {
    const w = /\s+(?:with|featuring|including|containing|that\s+has|which\s+has)\s+/i.exec(text.slice(first.start, first.end));
    if (w) parts.splice(0, 1, { start: first.start, end: first.start + w.index }, { start: first.start + w.index + w[0].length, end: first.end });
  }
  const elements = parts.map((p) => trimPiece(text, p)).filter((p): p is Piece => p !== null);
  if (elements.length < 2 && !colon) return null;
  return elements.length ? elements : null;
}

/** A lexicon item inside the element that is already matched within this sentence ("search bar" beside "search"). */
function knownInside(s: string, taken: Candidate[], sent: Range): boolean {
  return KNOWN.some((k) => k.re.test(s) && taken.some((c) => c.value === k.value && c.start >= sent.start && c.end <= sent.end));
}

function decisionFor(head: string): DecisionKey {
  return PAGE_HEAD_RE.test(head) ? 'pages' : 'features';
}

/** Validates one element (or its core before a trailing phrase); null when it is not a buildable thing. */
function acceptElement(text: string, el: Piece, taken: Candidate[], speakers: Range[], sent: Range): Piece | null {
  const s = text.slice(el.start, el.end);
  const words = s.split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  if (words.length > 8) {
    // "a free trial milk request form that emails our manager": past eight words the element is still one thing when
    // the words before its trailing phrase are eight or fewer (spent set g1-L, KF-47). Past fourteen it is prose.
    const pp = PP_RE.exec(s);
    const core = pp && pp.index > 0 ? s.slice(0, pp.index).split(/\s+/).filter(Boolean).length : words.length;
    if (core > 8 || words.length > 14) return null;
  }
  if (LEAD_SKIP_RE.test(s) || FINITE_VERB_RE.test(s) || /[?:]/.test(s) || DESIGN_RE.test(s) || INFINITIVE_RE.test(s)) return null;
  if (LAUNCH_PHRASE_RE.test(s)) return null;
  if (APPOS_BUSINESS_RE.test(s) && !EXPLICIT_LOCATION_FEATURE_RE.test(s)) return null;
  if (words.length === 1 && (ADJ_ONLY_RE.test(s) || !HEAD_NOUN_RE.test(s))) return null;
  if (/^\d+(?:[.,]\d+)?$/.test(s) || /^(?:₹|rs\.?|inr|\$)/i.test(s)) return null;
  if (overlapsAny(speakers, el.start, el.end)) return null;
  const overlaps = taken.some((c) => c.start < el.end && c.end > el.start);
  if (!overlaps && !knownInside(s, taken, sent)) return el;
  // "donate button with Razorpay": the thing before a trailing phrase can stand alone when only the phrase was known.
  const pp = PP_RE.exec(s);
  if (pp && pp.index > 0) {
    const core = trimPiece(text, { start: el.start, end: el.start + pp.index });
    if (core) {
      const coreText = text.slice(core.start, core.end);
      if (!taken.some((c) => c.start < core.end && c.end > core.start) && !knownInside(coreText, taken, sent)) {
        if (coreText.split(/\s+/).length > 1 || HEAD_NOUN_RE.test(coreText)) return core;
      }
    }
  }
  return null;
}

/** Item candidates for listed requirements that no other candidate covers. */
export function listItemCandidates(text: string, st: Structure, taken: Candidate[]): Candidate[] {
  const out: Candidate[] = [];
  for (const s of st.sentences) {
    const sentence = text.slice(s.start, s.end);
    const intros = [...sentence.matchAll(INTRO_RE)];
    if (!intros.length) continue;
    const m = intros[intros.length - 1]!;
    if (NEGATED_INTRO_RE.test(sentence.slice(0, m.index + m[0].length))) continue;
    const bodyStart = s.start + m.index + m[0].length;
    if (bodyStart >= s.end) continue;
    const colon = /[:—–]\s*$/.test(m[0]);
    const elements = splitList(text, { start: bodyStart, end: s.end }, colon);
    // A pasted table or data dump is not a requirement list.
    if (!elements || elements.length > MAX_ELEMENTS) continue;
    for (const el of elements) {
      const piece = acceptElement(text, el, [...taken, ...out], st.speakers, s);
      if (!piece) {
        // A clause inside the list ("…, and we will send photos") ends it.
        if (FINITE_VERB_RE.test(text.slice(el.start, el.end))) break;
        continue;
      }
      out.push(toCandidate(text, piece));
    }
  }
  lineListCandidates(text, st, taken, out);
  singleObjectCandidates(text, st, taken, out);
  return out;
}

function toCandidate(text: string, piece: Piece): Candidate {
  const value = text.slice(piece.start, piece.end).replace(/\s+/g, ' ');
  return {
    decision: decisionFor(value.split(PP_RE)[0] ?? value),
    value: value.charAt(0).toUpperCase() + value.slice(1),
    start: piece.start,
    end: piece.end,
    kind: 'item',
  };
}

/* ------------------------------------------------------------- line-led lists */

/** A heading line that leads a bulleted or numbered list ("Requirements:", "**Must have**", "Phase 2", "Won't have"). */
const LIST_HEADING_RE = /^[\s*_#>]*(?:must[\s-]*haves?|should[\s-]*haves?|could[\s-]*haves?|nice[\s-]*to[\s-]*haves?|won['’]?t[\s-]*haves?|out\s+of\s+scope|not\s+needed|exclusions?|launch(?:\s+(?:scope|list|features|requirements))?|phase[\s-]*(?:\d|one|two|three|i{1,3})|v\d|version\s*\d|mvp(?:\s+scope)?|later|future(?:\s+\w+)?|features?|pages?|requirements?|scope|wish[\s-]?list|extras|core\s+features|key\s+features|deliverables)(?:\s*\([^)\n]{1,40}\))?[\s*_]*:?[\s*_]*$/i;
const LINE_BULLET_RE = /^[ \t]*(?:[-*•–·]|\d{1,2}[.)]|[a-z][.)](?=\s))[ \t]+/;
const INTRO_ONE = nonGlobal(INTRO_RE);

/**
 * "Requirements:\n1. Home page\n2. Portfolio grid" — the heading sits on its own line and every bullet below it is one
 * element. Elements pass the same checks as a comma list, so a bullet that is a sentence ("We will send photos") is skipped.
 */
function lineListCandidates(text: string, st: Structure, taken: Candidate[], out: Candidate[]): void {
  const lines: Piece[] = [];
  let pos = 0;
  for (const raw of text.split('\n')) {
    lines.push({ start: pos, end: pos + raw.replace(/\r$/, '').length });
    pos += raw.length + 1;
  }
  for (let i = 0; i < lines.length - 1; i++) {
    const head = text.slice(lines[i]!.start, lines[i]!.end);
    if (LINE_BULLET_RE.test(head) && !/^\s*(?:\*\*|__)/.test(head)) continue;
    const intro = INTRO_ONE.exec(head);
    const introLine = intro && /:[\s*_]*$/.test(head) && !head.slice(intro.index + intro[0].length).replace(/[\s*_:]/g, '')
      && !NEGATED_INTRO_RE.test(head.replace(/[\s*_:]+$/, ''));
    if (!introLine && !LIST_HEADING_RE.test(head)) continue;
    for (let j = i + 1; j < lines.length; j++) {
      const ln = lines[j]!;
      const body = text.slice(ln.start, ln.end);
      const bullet = LINE_BULLET_RE.exec(body);
      if (!bullet) break;
      const piece = trimPiece(text, { start: ln.start + bullet[0].length, end: ln.end });
      if (!piece) continue;
      const ok = acceptElement(text, piece, [...taken, ...out], st.speakers, ln);
      if (ok && !ABSTRACT_OBJECT_RE.test(text.slice(ok.start, ok.end))) out.push(toCandidate(text, ok));
    }
  }
}

/* ------------------------------------------------------------ single objects */

/** Wanting something that is not a buildable feature: an outcome, a person, a price or an answer. */
const ABSTRACT_OBJECT_RE = /^(?:(?:more|better|some|good|lots\s+of|a\s+lot\s+of|new|real|full|complete|total)\s+)?(?:sales|customers?|clients?|traffic|visibility|leads|growth|money|profits?|revenue|help|time|exposure|reach|followers|engagement|presence|trust|awareness|results|attention|advice|clarity|control|quotes?|estimates?|updates?|replies|reply|responses?|answers?|ideas?|feedback|discounts?|budget|deadline|support|someone|people|everything|anything|something|changes?|work|options?|suggestions?|recommendations?|price|cost|invoice|photos?|images?|pictures?|videos?|logos?|content|text|copy|domain|hosting|access|approval|permission|details|information|confirmation)$/i;
/** "We need online delivery.", "Site needs product pages and an FAQ.", "Please add ticket sales." */
const SINGLE_NEED_RE = /\b(?:(?:we|i)\s+(?:really\s+|also\s+|definitely\s+|just\s+|only\s+|still\s+)?(?:need|want|require|(?:plan|hope|intend)\s+to\s+(?:add|introduce|include|build)|(?:'d|would)\s+like\s+to\s+(?:add|introduce|include|build))|(?:the\s+)?(?:site|website|app|store|shop|portal)\s+(?:needs|must\s+have|should\s+have|will\s+need)|please\s+add|(?:launch|go\s+live|open)(?:\s+(?:on|by|in)\s+[^.;,\n]{1,30}?)?\s+with|(?<=^\W{0,12}|\b(?:we|it|site|website|app)\s{1,4})must\s+have)\s+(?!(?:to|it|this|that|them|you|us|me|him|her|someone|somebody|more\s+than|less\s+than)\b)/gi;
const OBJECT_END_RE = /[.;!?\n]|\s(?:but|because|so|as|since|before|by|until|till|within|asap|which|who|where|when|if)\s/i;
/** "online delivery baad mein karenge": a Hinglish line that names the thing first and its timing after. */
const HINGLISH_LATER_RE = /(?:^|:\s+|\b(?:abhi|aur|bhi|and|also|phir)\s+)((?:[a-z][\w-]*\s+){0,3}[a-z][\w-]*)\s+(?:baad\s*(?:me|mein|mai)|agle\s+phase\s+(?:me|mein))\s+(?:karenge|karte\s+hain|denge|add\s+karenge|lagayenge|banayenge|dalenge|karna\s+hai|chahiye)\b/gim;

/** A lone word after "we need" is a feature only when it names one ("we just need photos" asks for material, not a build). */
const SINGLE_WORD_FEATURE_RE = /^(?:blog|faqs?|gallery|catalogue|catalog|calendar|chat|map|search|filters?|login|cart|checkout|bookings?|reviews|testimonials|newsletter|portfolio|events|offers|menu|pricing|careers|downloads|notices|courses|forum|wishlist|chatbot|dashboard|subscriptions?|memberships?|donations?)$/i;

function singleObjectCandidates(text: string, st: Structure, taken: Candidate[], out: Candidate[]): void {
  const accept = (p: Piece | null, sent: Piece) => {
    if (!p) return;
    const ok = acceptElement(text, p, [...taken, ...out], st.speakers, sent);
    if (!ok) return;
    const s = text.slice(ok.start, ok.end);
    const head = (s.split(PP_RE)[0] ?? s).trim();
    if (ABSTRACT_OBJECT_RE.test(s) || ABSTRACT_OBJECT_RE.test(head)) return;
    if (!/\s/.test(s) && !/^[A-Z0-9]{2,}$/.test(s) && !SINGLE_WORD_FEATURE_RE.test(s)) return;
    out.push(toCandidate(text, ok));
  };
  for (const s of st.sentences) {
    const sentence = text.slice(s.start, s.end);
    for (const m of sentence.matchAll(SINGLE_NEED_RE)) {
      const from = s.start + m.index + m[0].length;
      const rest = text.slice(from, s.end);
      // A comma list after the verb is read by the list reader; here only one object, or "X and Y".
      const endAt = OBJECT_END_RE.exec(rest);
      const body = rest.slice(0, endAt ? endAt.index : rest.length);
      if (!body.trim() || body.includes(',') || body.split(/\s+/).length > 12) continue;
      let at = from;
      for (const part of body.split(/(\s+(?:and|aur|&|plus)\s+)/i)) {
        if (!/^\s+(?:and|aur|&|plus)\s+$/i.test(part)) accept(trimPiece(text, { start: at, end: at + part.length }), s);
        at += part.length;
      }
    }
  }
  for (const m of text.matchAll(HINGLISH_LATER_RE)) {
    const start = m.index + m[0].indexOf(m[1]!);
    const sent = st.sentences.find((x) => x.start <= start && start < x.end) ?? { start, end: start + m[1]!.length };
    accept(trimPiece(text, { start, end: start + m[1]!.length }), sent);
  }
}
