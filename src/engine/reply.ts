/**
 * Round 3 · Improvement 1 — merging a client's reply into the brief (contract frozen 10 Dec 2026).
 *
 *   analyzeReply  reads a pasted reply line by line and clause by clause and proposes changes, each quoting the
 *                 reply exactly. Nothing is applied and nothing is guessed: a clause that matches no question or
 *                 decision is listed as unmatched, never dropped.
 *   applyReply    applies only the accepted changes. It is pure and deterministic (no clock, no random, inputs never
 *                 mutated), so the UI can keep the previous triple for Undo and replay saved merges on reload.
 *
 * The AI never creates a Confirmed value here: every finding comes from a rule reading the client's own words.
 */
import { buildReview, hasInvalidConfirmedRelation } from './build';
import { rebaseDraft } from './draft';
import { ADOPTED_RE, ATTRIBUTED_RE, META, THIRD_PARTY_RE } from './lexicon';
import {
  type Fragment, type Range, type ReplyLine, capitalise, cleanPhrase, engineItems, findDates, findHedge, findLaterCue, findMoney,
  inferDecision, isApproximateMoney, isBareNo, isBareYes, isGreeting, isHandoffClause, itemAroundCue, leadingAffirm, overlapCount,
  parseLines, readExclusion, readPolarObject, splitFragments, tokens, DELEGATE_RE, LAUNCH_WORDS_RE,
} from './reply-read';
import type {
  ChangeKind, Conversation, DecisionKey, DocText, Draft, EditChoice, Finding, FindingRelation, Label, ReplyAnalysis, ReplyChange,
  ReplyDoc, Review, SourceSpan,
} from './types';

export interface ReplyOptions {
  /** Reference date for day-first dates without a year. Defaults to the current time. */
  now?: Date;
}

/** The span document id for reply number `index` (1-based). */
export function replyDocId(index: number): `reply-${number}` {
  return `reply-${index}`;
}

/** Text compared for a repeated paste: case, surrounding space and runs of whitespace are ignored. */
function normalise(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

/** True when two replies are the same text apart from case and whitespace. */
export function sameReplyText(a: string, b: string): boolean {
  const na = normalise(a);
  return na.length > 0 && na === normalise(b);
}

/** Every message's text keyed by span document id, for grounding quotes from any message. */
export function docTexts(conv: Conversation): DocText {
  const out: DocText = { request: conv.request };
  for (const r of conv.replies) out[replyDocId(r.index)] = r.text;
  return out;
}

/** Ids of the questions as last sent; falls back to the included questions in draft order. */
export function sentQuestionIds(draft: Draft): string[] {
  return draft.sentQuestionIds ?? draft.questions.filter((q) => q.included && q.text.trim()).map((q) => q.id);
}

/* ------------------------------------------------------------------------------------------ reading */

const SINGLE_VALUED: DecisionKey[] = ['deadline', 'budget'];

interface SentQ {
  id: string;
  text: string;
  decision: DecisionKey | null;
  open: boolean;
}

type Role = 'value' | 'add' | 'remove' | 'defer' | 'unclear';

interface Cand {
  decision: DecisionKey;
  role: Role;
  value: string;
  range: Range;
  relation: FindingRelation;
  reason: string;
  qid?: string;
  /** Words that identify the item, for relating it to findings of the request. */
  item: string;
  forLaunchOnly?: boolean;
  /** Numeric or ISO form of a single value, for spotting "same as before". */
  scalar?: string;
}

interface Ctx {
  text: string;
  now: Date;
  qs: SentQ[];
  review: Review;
}

function sentQuestions(draft: Draft): SentQ[] {
  const out: SentQ[] = [];
  for (const id of sentQuestionIds(draft)) {
    const q = draft.questions.find((x) => x.id === id) ?? draft.reserve?.find((x) => x.id === id);
    if (q) out.push({ id, text: q.text, decision: q.decision, open: draft.questions.includes(q) && q.included });
    else {
      const m = /^q-([a-z]+)$/.exec(id);
      const key = m && (m[1]! in META) ? (m[1] as DecisionKey) : null;
      out.push({ id, text: '', decision: key, open: false });
    }
  }
  return out;
}

function questionDecision(q: SentQ, prefer: 'stored' | 'text'): DecisionKey | undefined {
  const inferred = q.text ? inferDecision(q.text) : undefined;
  return prefer === 'stored' ? (q.decision ?? inferred) : (inferred ?? q.decision ?? undefined);
}

/** The sent question whose words the clause shares most, when exactly one stands out. */
function lexicalQuestion(clause: string, qs: SentQ[], min = 2): SentQ | undefined {
  const ct = tokens(clause);
  let best: SentQ | undefined;
  let bestN = 0;
  let tie = false;
  for (const q of qs) {
    const n = overlapCount(ct, tokens(q.text));
    if (n > bestN) { best = q; bestN = n; tie = false; }
    else if (n === bestN && n > 0) tie = true;
  }
  return bestN >= min && !tie ? best : undefined;
}

const PROJECT_PRICE: FindingRelation = { polarity: 'include', phase: 'current', monetaryRole: 'project_price' };
const LAUNCH_DATE: FindingRelation = { polarity: 'include', phase: 'current', milestoneRole: 'launch' };
const INCLUDE: FindingRelation = { polarity: 'include', phase: 'current' };

const REQUEST_VERB_LEAD = /^(?:(?:and|also|oh|plus|one\s+more\s+thing|btw)\b[\s,:-]*)*(?:(?:can|could|would|will)\s+you\s+(?:please\s+)?(?:also\s+)?)?(?:(?:please|pls)\s+)?(?:add|include|build|make|create|put|need|needs|want|wants|would\s+like|also\s+need|also\s+want|should\s+(?:also\s+)?(?:get|have)|must\s+have|forgot|let'?s\s+add)\b/i;
const REQUEST_VERB_ANY = /\b(?:(?:also|please|pls)\s+(?:add|include|need|want)|can\s+you\s+(?:please\s+)?(?:also\s+)?add|(?:we|i)\s+(?:also\s+)?(?:need|want)|(?:should|must|needs?\s+to)\s+(?:also\s+)?(?:get|have|see|be\s+able)|(?:we|i)\s+forgot|add(?:ing)?\s+(?:a|an|the|some)\b|(?:and|also)\s+(?:a|an)\b)/i;
const SUBJECT_LEAD = /^(?:(?:the\s+)?(?:[\w-]+\s+){0,3}?(?:should|must|can|will|need(?:s)?\s+to|want(?:s)?\s+to)\s+(?:also\s+)?(?:get|have|see|be\s+able\s+to|include|show)\s+)/i;
const SELF_LEAD = /^(?:(?:we|i)\s+(?:will|'ll|shall|can|would)\s+)/i;

/** "Phase 1:", "Stage one -", "V1:", "Launch:" in front of an item: a launch label, not part of the item's name. */
const LAUNCH_LABEL_RE = /^(?:(?:phase|stage|release|milestone|version)\s*(?:#|no\.?\s*)?(?:1|one|i|a)|v1|mvp|launch|first\s+(?:phase|version|release|launch)|initial\s+(?:version|release|launch))\s*(?:[:\-–—)]+|\.(?=\s))\s*/i;

function valueFrom(fr: Fragment): string {
  let t = cleanPhrase(fr.text).replace(LAUNCH_LABEL_RE, '').replace(SUBJECT_LEAD, '').replace(SELF_LEAD, '');
  t = t.replace(/^(?:(?:a|an|the|some)\s+)/i, '').replace(/[.!?]+$/g, '').trim();
  return capitalise(t || fr.text.trim());
}

/* ------------------------------------------------------------------------- picking a date by reference */

interface DateOption { text: string; iso: string; start: number; segment: string }

/** The calendar dates the review holds as open alternatives for the deadline, in the order the request gives them. */
function dateOptions(review: Review, now: Date): DateOption[] {
  const found: { text: string; iso: string; start: number; end: number }[] = [];
  const seen = new Set<string>();
  for (const f of liveFindings(review, 'deadline')) {
    if (f.kind !== 'conflict' && f.kind !== 'alternative') continue;
    for (const sp of f.spans) {
      if (sp.doc !== 'request') continue;
      const hit = findDates(sp.text, now).find((d) => d.certainDay && !d.isRange && !d.isRelativeOffset);
      if (!hit || seen.has(hit.iso)) continue;
      seen.add(hit.iso);
      found.push({ text: hit.text, iso: hit.iso, start: sp.start, end: sp.end });
    }
  }
  found.sort((a, b) => a.start - b.start);
  // The words that belong to a date run from the end of the one before it (or the clause start) to the next date.
  return found.map((o, i) => {
    let a = o.start;
    while (a > 0 && a > (found[i - 1]?.end ?? 0) && !/[,;.!?\n]/.test(review.request[a - 1]!)) a--;
    let b = o.end;
    while (b < review.request.length && b < (found[i + 1]?.start ?? review.request.length) && !/[,;.!?\n]/.test(review.request[b]!)) b++;
    return { text: o.text, iso: o.iso, start: o.start, segment: review.request.slice(a, b) };
  });
}

type DateRef =
  | { by: 'other' }
  | { by: 'time'; which: 'earlier' | 'later' }
  | { by: 'order'; which: 'first' | 'second' | 'third' | 'last' }
  | { by: 'words'; words: string[] };

const REF_NOUN = '(?:one|date|dates|option|deadline|launch\\s+date)';
const ORDER_WORDS: Record<string, 'first' | 'second' | 'third' | 'last'> = { first: 'first', '1st': 'first', former: 'first', second: 'second', '2nd': 'second', third: 'third', '3rd': 'third', last: 'last', latter: 'last' };
const REF_GENERIC = new Set(['date', 'dates', 'one', 'deadline', 'real', 'right', 'correct', 'actual', 'final', 'proper', 'official', 'new', 'old', 'original', 'exact', 'main', 'real', 'true', 'earlier', 'later']);
const REF_VERB = '(?:go(?:ing)?\\s+with|use|take|pick|choose|select|stick\\s+(?:to|with)|keep|let\'?s\\s+(?:go\\s+with|use|do|take)|we\\s+(?:will|\'ll)\\s+(?:go\\s+with|use)|going\\s+for|go\\s+for)';

/** "the later date", "the second one", "the event date", "go with the Diwali one": which of the open dates the clause points at. */
function readDateReference(s: string): DateRef | null {
  const t = s.toLowerCase().replace(/[’‘]/g, "'");
  if (new RegExp(`\\b(?:the\\s+)?other\\s+${REF_NOUN}\\b`).test(t)) return { by: 'other' };
  const time = new RegExp(`\\b(?:the\\s+)?(earlier|earliest|sooner|soonest|later|latest)\\s+${REF_NOUN}\\b|\\b${REF_VERB}\\s+(?:the\\s+)?(earlier|earliest|sooner|soonest|later|latest)\\s*[.!]*$`).exec(t);
  if (time) return { by: 'time', which: /^(?:earlier|earliest|sooner|soonest)$/.test((time[1] ?? time[2])!) ? 'earlier' : 'later' };
  const order = new RegExp(`\\b(?:the\\s+)?(first|second|third|1st|2nd|3rd|last)\\s+${REF_NOUN}\\b|\\b(?:the\\s+)?(former|latter)\\b`).exec(t);
  if (order) return { by: 'order', which: ORDER_WORDS[(order[1] ?? order[2])!]! };
  const named = new RegExp(`\\b(?:the|that|this|your|our|my)\\s+((?:[\\p{L}\\p{N}'-]+\\s+){0,3}?)${REF_NOUN}\\b`, 'u').exec(t)
    ?? new RegExp(`\\b${REF_VERB}\\s+(?:the|that|this|your|our|my)\\s+([\\p{L}\\p{N}'-]+(?:\\s+[\\p{L}\\p{N}'-]+)?)\\s*[.!]*$`, 'u').exec(t);
  if (named) {
    const words = tokens(named[1] ?? '').filter((w) => !REF_GENERIC.has(w));
    return { by: 'words', words };
  }
  return null;
}

/** The open date the reference picks, 'ambiguous' when it names none or several, null when it is not about these dates. */
function pickDate(ref: DateRef, options: DateOption[]): DateOption | 'ambiguous' | null {
  if (ref.by === 'other') return 'ambiguous';
  if (ref.by === 'time') {
    const sorted = [...options].sort((a, b) => (a.iso < b.iso ? -1 : a.iso > b.iso ? 1 : 0));
    return ref.which === 'earlier' ? sorted[0]! : sorted[sorted.length - 1]!;
  }
  if (ref.by === 'order') {
    const i = ref.which === 'last' ? options.length - 1 : ref.which === 'first' ? 0 : ref.which === 'second' ? 1 : 2;
    return options[i] ?? 'ambiguous';
  }
  if (!ref.words.length) return 'ambiguous';
  const hits = options.filter((o) => overlapCount(ref.words, tokens(o.segment)) > 0);
  if (hits.length === 1) return hits[0]!;
  return hits.length > 1 ? 'ambiguous' : null;
}

/** A clause that only doubts the rest of its sentence ("not final", "I guess"): it carries no answer of its own. */
const PURE_DOUBT_RE = /^(?:(?:but|and|though)\s+)?(?:not\s+(?:yet\s+)?(?:final(?:i[sz]ed)?|sure|decided|confirmed|fixed)(?:\s+yet)?|tbd|tbc|i\s+(?:think|guess|suppose)|maybe|probably|perhaps|not\s+100%(?:\s+sure)?)[\s.!]*$/i;
/** "Can you add a blog?" asks for something; "Can we do 15 January?" only proposes it. */
const REPLY_REQUEST_Q_RE = /^\W*(?:\d+[.)]\s*)?(?:(?:also|and|so|plus|ok(?:ay)?|hi|hey|one\s+more\s+thing)[,\s]+)*(?:can|could|would|will)\s+(?:you|u)\s+(?:please\s+)?(?:also\s+)?(?:add|include|make|build|create|put|set\s+up|design|do|give)\b/i;
const CONDITION_RE = /\b(?:if|unless|provided\s+that|as\s+long\s+as|only\s+if|in\s+case)\b(?!\s+(?:you|u)\s+(?:can|could|want|like|think|prefer|need|have)\b)(?!\s+any)/i;
const COULD_RE = /\bcould\s+(?:be|do|go|work|try|consider|have|maybe)\b/i;
const CHOICE_RE = /\b(?:whichever|either)\b/i;
const REVISE_NEXT_RE = /^\W*(?:actually|on\s+second\s+thought|wait|hmm+|no\s+wait|scratch\s+that)\b/i;

/** Sentences of one reply line, as ranges in the reply. */
function sentenceRanges(text: string, from: number, to: number): Range[] {
  const out: Range[] = [];
  let at = from;
  // "Rs. 50,000", "approx. 2 weeks", "Dr. Rao" do not end a sentence.
  for (const m of text.slice(from, to).matchAll(/(?<!\b(?:[Rr]s|INR|inr|[Nn]o|[Dd]r|[Mm]rs?|[Mm]s|[Ss]t|approx|[Vv]s|etc|[Ee]\.g|[Ii]\.e))[.!?]+(?=\s|$)/g)) {
    const end = from + m.index + m[0].length;
    if (text.slice(at, end).trim()) out.push({ start: at, end });
    at = end;
  }
  if (text.slice(at, to).trim()) out.push({ start: at, end: to });
  return out;
}

/** Why a reply sentence only proposes, doubts or attributes its answer; null when it states it. */
function sentenceDoubt(text: string, sentences: Range[], i: number, c: Cand): string | null {
  const sent = text.slice(sentences[i]!.start, sentences[i]!.end).trim();
  // A doubt elsewhere in the sentence about when ("phase 2, maybe next year") does not undo a deferral.
  const hedge = c.role === 'defer' ? null : findHedge(sent);
  if (hedge) return `Tentative wording ("${hedge.text}"), so it is shown but not applied.`;
  if (/\?$/.test(sent) && !REPLY_REQUEST_Q_RE.test(sent)) return 'Asked as a question, so it is shown but not applied.';
  const cond = CONDITION_RE.exec(sent);
  if (cond) return `Depends on a condition ("${sent.slice(cond.index, cond.index + 40).split(/[,.;]/)[0]}"), so it is shown but not applied.`;
  if (COULD_RE.test(sent)) return 'Only a possibility ("could"), so it is shown but not applied.';
  const scalarCount = c.decision === 'budget' ? findMoney(sent).length : c.decision === 'deadline' ? (sent.match(/\b\d{1,2}(?:st|nd|rd|th)?\s+[A-Z][a-z]{2,}|\b[A-Z][a-z]{2,}\s+\d{1,2}\b/g) ?? []).length : 0;
  if (CHOICE_RE.test(sent) || (scalarCount >= 2 && /\bor\b/i.test(sent))) return 'Two options are given, so it is shown but not applied.';
  if ((ATTRIBUTED_RE.test(sent) || THIRD_PARTY_RE.test(sent)) && !ADOPTED_RE.test(sent)) return "Someone else's idea, not yet the client's decision, so it is shown but not applied.";
  const next = sentences[i + 1] ? text.slice(sentences[i + 1]!.start, sentences[i + 1]!.end).trim() : '';
  if (next && REVISE_NEXT_RE.test(next) && (findHedge(next) || /\bkeep\s+(?:it|them|that|this)\b/i.test(next))) {
    return 'The next sentence takes this back, so it is shown but not applied.';
  }
  return null;
}

/** Reads one clause into candidates (usually zero or one). `numbered` is the question its line number points at. */
function readFragment(fr: Fragment, line: ReplyLine, numbered: SentQ | undefined, ctx: Ctx): Cand[] {
  const s = fr.text;
  if (!/[\p{L}\p{N}]/u.test(s) || isGreeting(s) || PURE_DOUBT_RE.test(s.trim())) return [];
  const range: Range = { start: fr.start, end: fr.end };
  const hedge = findHedge(s);
  const solo = ctx.qs.filter((q) => q.open);
  let bound: SentQ | undefined = numbered;
  let how: 'numbered' | 'lexical' | 'sole' | undefined = numbered ? 'numbered' : undefined;
  const bareYes = isBareYes(s);
  const delegating = DELEGATE_RE.test(s);
  if (/^(?:(?:oh|and|so)\s+)?(?:we|i)\s+forgot\b/i.test(s)) return [];
  if (!bound && !bareYes) {
    const lex = lexicalQuestion(cleanPhrase(s), ctx.qs);
    if (lex) { bound = lex; how = 'lexical'; }
  }
  if (!bound && solo.length === 1) { bound = solo[0]; how = 'sole'; }
  const qDecision = bound ? questionDecision(bound, how === 'lexical' ? 'text' : 'stored') : undefined;
  const want = line.labelDecision ?? qDecision;
  const weak = bound ? undefined : lexicalQuestion(cleanPhrase(s), ctx.qs, 1);
  const qidFor = (d: DecisionKey, lenient: boolean): string | undefined => {
    if (!bound) return lenient ? weak?.id : undefined;
    if (how === 'numbered' || (qDecision === d) || (lenient && how === 'lexical')) return bound.id;
    return undefined;
  };
  const tentative = (c: Cand): Cand => (hedge && c.role !== 'remove' ? { ...c, role: 'unclear', reason: `Tentative wording ("${hedge.text}"), so it is shown but not applied.` } : c);

  // A yes or no with no subject of its own takes it from the question it answers.
  if (bareYes || isBareNo(s) || (leadingAffirm(s) && delegating)) {
    if (!bound || how === 'sole' && ctx.qs.length > 1 || delegating) return [];
    if (how === 'lexical') return [];
    const d = qDecision;
    const subject = bound.text ? engineItems(bound.text, ctx.now).find((i) => i.kind !== 'exclusion') : undefined;
    if (!d || !subject) return [];
    const no = isBareNo(s);
    const value = capitalise(cleanPhrase(subject.text));
    return [{
      decision: no ? 'exclusions' : subject.decision, role: no ? 'remove' : 'value', value, range, item: value,
      relation: no ? { polarity: 'exclude', phase: 'current' } : INCLUDE, qid: bound.id,
      reason: `${no ? 'No' : 'Yes'} to "${bound.text}".`, forLaunchOnly: false,
    }];
  }
  if (delegating && !/\d/.test(s)) return [];

  // A pick by reference ("go with the event date", "the later date", "the second one") among dates the request left open.
  if (!findDates(s, ctx.now).length && !findMoney(s).length && (want === undefined || want === 'deadline')) {
    const ref = readDateReference(s);
    const options = ref ? dateOptions(ctx.review, ctx.now) : [];
    const picked = ref && options.length >= 2 ? pickDate(ref, options) : null;
    if (picked) {
      const cleaned = capitalise(cleanPhrase(s).replace(/[.!?]+$/g, ''));
      if (picked === 'ambiguous') {
        return [{
          decision: 'deadline', role: 'unclear', value: cleaned, range, item: 'deadline', relation: LAUNCH_DATE, qid: qidFor('deadline', false),
          reason: `"${cleaned}" points at one of the ${options.length} dates in the request, but not clearly which.`,
        }];
      }
      return [tentative({
        decision: 'deadline', role: 'value', value: `${picked.text} (${picked.iso})`, range, item: 'deadline', relation: LAUNCH_DATE, scalar: picked.iso,
        reason: `The client picks ${picked.text} by reference ("${cleaned}").`, qid: qidFor('deadline', false),
      })];
    }
  }

  // Money
  const money = findMoney(s).find((m) => m.role === 'project_price' || want === 'budget' || /^\s*$/.test(s.replace(m.text, '').replace(/[\s.,!:-]|(?:total|only|approx|about|around|budget|is|of|rs|inr)\b/gi, '')));
  if (money && !(money.role === 'turnover' || money.role === 'installment' || money.role === 'operating_cost')) {
    const approx = isApproximateMoney(s) || money.isRange;
    const c: Cand = {
      decision: 'budget', role: approx ? 'unclear' : 'value', value: money.text, range, item: 'budget', relation: PROJECT_PRICE,
      reason: approx ? `"${money.text}" is a cap or a range, not a fixed budget.` : `The client states ${money.text} as the budget.`,
      qid: qidFor('budget', false), scalar: String(money.amount),
    };
    return [tentative(c)];
  }

  // Dates
  const date = findDates(s, ctx.now)[0];
  if (date) {
    if (isHandoffClause(s) || /\b(?:photos?|images?|logos?|copy|content|text|footage|videos?)\b/i.test(s) && !LAUNCH_WORDS_RE.test(s)) {
      const d: DecisionKey = /\b(?:photos?|images?|logos?|footage|videos?|brand)\b/i.test(s) ? 'assets' : 'content';
      return [tentative({ decision: d, role: 'value', value: valueFrom(fr), range, item: tokens(s).join(' '), relation: INCLUDE, reason: 'The client says when they will hand this over.', qid: qidFor(d, true) })];
    }
    if (want === 'deadline' || LAUNCH_WORDS_RE.test(s) || tokens(s.replace(date.text, '')).length <= 1) {
      const firm = date.certainDay && !date.isRange && !date.isRelativeOffset;
      const c: Cand = {
        decision: 'deadline', role: firm ? 'value' : 'unclear', value: firm ? `${date.text} (${date.iso})` : date.text, range, item: 'deadline', relation: LAUNCH_DATE,
        reason: firm ? `The client gives ${date.text} as the launch date.` : `"${date.text}" is not one exact date.`, qid: qidFor('deadline', false), scalar: date.iso,
      };
      return [tentative(c)];
    }
  }

  // "Yes to reviews", "yes for the blog": the client agrees to a named item, so the item is the value, not the preposition.
  const polarObj = delegating ? null : readPolarObject(s);
  if (polarObj) {
    const target = numbered ?? lexicalQuestion(polarObj, ctx.qs, 1) ?? (solo.length === 1 ? solo[0] : undefined);
    const ei = engineItems(polarObj, ctx.now).find((i) => i.kind !== 'exclusion' && i.decision !== 'exclusions');
    const asked = target ? questionDecision(target, 'text') : undefined;
    const d: DecisionKey | undefined = ei?.decision ?? (asked && asked !== 'deadline' && asked !== 'budget' && asked !== 'exclusions' ? asked : undefined);
    const value = capitalise(cleanPhrase(polarObj));
    if (d && d !== 'deadline' && d !== 'budget' && tokens(value).length > 0) {
      return [tentative({
        decision: d, role: 'value', value, range, item: tokens(value).join(' '), relation: INCLUDE, forLaunchOnly: false,
        reason: target?.text ? `Yes to "${target.text}".` : `The client says yes to "${value}".`, qid: target?.id,
      })];
    }
  }

  // Exclusions
  const ex = readExclusion(s);
  const exObj = ex && ex.object.text.trim();
  if (ex && exObj && !/^(?:now|yet|sure|really|exactly|today|that|this|it|so|much|problem|worries?)$/i.test(exObj) && !/^(?:we|i|it|there|they|you|that|this)\b/i.test(exObj) && tokens(exObj).length > 0) {
    const value = capitalise(exObj);
    return [{
      decision: 'exclusions', role: 'remove', value, range, item: exObj, relation: { polarity: 'exclude', phase: 'current' },
      reason: ex.forLaunchOnly ? `The client leaves "${value}" out of the first version.` : `The client does not want "${value}".`, qid: qidFor('exclusions', true), forLaunchOnly: ex.forLaunchOnly,
    }];
  }

  // Later
  const later = findLaterCue(s);
  if (later && !later.conditional && !later.timing) {
    const around = itemAroundCue(s, later);
    const items = engineItems(around || s, ctx.now).filter((i) => i.kind !== 'exclusion');
    const eng = items[0];
    const item = capitalise(cleanPhrase(eng && around ? around : around || (bound?.text ? (engineItems(bound.text, ctx.now)[0]?.text ?? '') : '')));
    if (item && /[\p{L}]/u.test(item)) {
      const d: DecisionKey = eng && ['deliverable', 'pages', 'features', 'integrations'].includes(eng.decision) ? eng.decision
        : qDecision && ['deliverable', 'pages', 'features', 'integrations'].includes(qDecision) ? qDecision : 'features';
      const c: Cand = {
        decision: d, role: 'defer', value: item, range, item, relation: { polarity: 'include', phase: 'later' },
        reason: `The client moves "${item}" to a later phase.`, qid: qidFor(d, true),
      };
      return [tentative(c)];
    }
  }

  // Generic: an item the client names, from the engine's own vocabulary
  const addCue = REQUEST_VERB_LEAD.test(s) || REQUEST_VERB_ANY.test(s);
  const items = engineItems(s, ctx.now).filter((i) => i.kind !== 'exclusion' && i.decision !== 'exclusions');
  if (addCue && !(bound && how === 'numbered')) {
    const pieces = splitList(fr);
    const out: Cand[] = [];
    for (const p of pieces) {
      const ei = engineItems(p.text, ctx.now)[0];
      const d: DecisionKey = ei && ei.decision !== 'exclusions' ? ei.decision : 'features';
      const value = valueFrom(p);
      if (!/[\p{L}]/u.test(value) || tokens(value).length === 0) continue;
      out.push(tentative({ decision: d, role: 'add', value, range: { start: p.start, end: p.end }, item: tokens(value).join(' '), relation: INCLUDE, reason: `The client asks for "${value}", which the request did not mention.` }));
    }
    if (out.length) return out;
  }
  const d: DecisionKey | undefined = line.labelDecision ?? (bound ? qDecision : undefined) ?? items[0]?.decision;
  const useD = how === 'numbered' && qDecision && items[0] && items[0].decision !== qDecision && coversMost(items[0], s) ? items[0].decision : d;
  if (!useD || useD === 'deadline' || useD === 'budget') return [];
  if (!bound && !items.length && !line.labelDecision) return [];
  const value = valueFrom(fr);
  if (tokens(value).length === 0) return [];
  return [tentative({
    decision: useD, role: 'value', value, range, item: tokens(value).join(' '), relation: INCLUDE, reason: bound ? `The client answers "${bound.text || META[useD].title}".` : `The client states ${META[useD].title.toLowerCase()}.`,
    qid: bound && (how === 'numbered' || how === 'sole' || qDecision === useD || how === 'lexical') ? bound.id : undefined,
  })];
}

function coversMost(item: { start: number; end: number }, s: string): boolean {
  return (item.end - item.start) >= 0.5 * cleanPhrase(s).length;
}

function splitList(fr: Fragment): Fragment[] {
  const out: Fragment[] = [];
  const re = /\s+and\s+(?=(?:a|an|the|some|more)\s)|\s*,\s*(?:and\s+)?(?=(?:a|an|the|some|more)\s)/gi;
  let from = 0;
  for (const m of fr.text.matchAll(re)) {
    const piece = fr.text.slice(from, m.index);
    if (piece.trim()) out.push({ start: fr.start + from, end: fr.start + from + piece.trimEnd().length, text: piece.trimEnd() });
    from = m.index + m[0].length;
  }
  const last = fr.text.slice(from);
  if (last.trim()) out.push({ start: fr.start + from, end: fr.start + from + last.trimEnd().length, text: last.trimEnd() });
  return out.length ? out : [fr];
}

/* ------------------------------------------------------------------------------------- relating */

function findingTokens(f: Finding): string[] {
  return tokens(`${f.value} ${f.spans.map((s) => s.text).join(' ')}`);
}

function liveFindings(review: Review, decision?: DecisionKey): Finding[] {
  return review.findings.filter((f) => f.kind !== 'missing' && !f.dismissed && !f.supersededBy && (!decision || f.decision === decision));
}

/** Words too generic to name an item on their own ("online", "form", "section"). */
const WEAK_HEADS = new Set(['online', 'form', 'button', 'link', 'section', 'option', 'feature', 'system', 'service', 'list', 'new', 'simple', 'basic', 'full']);
const ITEM_TAIL_RE = /\s+(?:of|for|with|on|in|from|to|by|at|via|through|showing|that|which)\s+/i;

/**
 * A reply item names a finding when its head word is the finding's: "remove the gallery" → "Photo gallery". One shared
 * side word is not enough: "skip the photo contest" is not "Photo gallery", "remove the online chat" is not "Online
 * store", "we don't need the contact page" is not "Contact form" (critic review, 11 Dec).
 */
function related(c: Cand, f: Finding): boolean {
  const coreText = c.item.split(ITEM_TAIL_RE)[0] ?? c.item;
  const core = tokens(coreText);
  const ct = core.length ? core : tokens(c.item);
  if (!ct.length) return false;
  const ft = findingTokens(f);
  const head = ct[ct.length - 1]!;
  if (!ft.includes(head)) return false;
  const rawHead = coreText.trim().split(/\s+/).pop()?.toLowerCase() ?? '';
  if (/^(?:pages?|sections?|tabs?)$/.test(rawHead) && f.decision !== 'pages' && !/\b(?:pages?|sections?|tabs?)\b/i.test(f.value)) return false;
  if (!WEAK_HEADS.has(head)) return true;
  return ct.length === 1 || overlapCount(ct.filter((t) => t !== head), ft) >= 1;
}

function isConfirmedFinding(f: Finding): boolean {
  return f.userConfirmed === true || (f.label === 'confirmed' && !hasInvalidConfirmedRelation(f));
}

function decisionLabel(review: Review, d: DecisionKey): Label {
  return review.decisions.find((x) => x.key === d)?.label ?? 'missing';
}

function sameScalar(f: Finding, c: Cand): boolean {
  if (!c.scalar) return false;
  if (c.decision === 'deadline') return f.value.includes(`(${c.scalar})`) || f.value.includes(c.scalar);
  const digits = (v: string) => findMoney(v)[0]?.amount;
  return digits(f.value) !== undefined && digits(f.value) === Number(c.scalar);
}

interface Resolved { kind: ChangeKind; supersedes: string[] }

function resolveKind(c: Cand, review: Review): Resolved {
  const mine = liveFindings(review, c.decision);
  const ids = (fs: Finding[]) => fs.map((f) => f.id);
  if (c.role === 'unclear') return { kind: 'unclear', supersedes: [] };
  if (c.role === 'remove') {
    const hit = liveFindings(review).filter((f) => f.decision !== 'exclusions' && !f.isExclusion && f.kind !== 'exclusion' && related(c, f)
      && !(c.forLaunchOnly && f.relation?.phase === 'later'));
    return { kind: 'removes', supersedes: ids(hit) };
  }
  if (c.role === 'defer') {
    const hit = liveFindings(review, c.decision).filter((f) => f.relation?.phase !== 'later' && related(c, f));
    return { kind: 'defers', supersedes: ids(hit) };
  }
  if (SINGLE_VALUED.includes(c.decision)) {
    if (!mine.length) return { kind: 'answers', supersedes: [] };
    if (mine.some((f) => f.kind === 'conflict' || f.kind === 'alternative' || f.kind === 'tension' || f.kind === 'hedge' || f.kind === 'vague' || f.label === 'unclear')) {
      return { kind: 'resolves', supersedes: ids(mine) };
    }
    if (mine.some((f) => isConfirmedFinding(f) && sameScalar(f, c))) return { kind: 'restates', supersedes: [] };
    return { kind: 'changes', supersedes: ids(mine) };
  }
  const rel = mine.filter((f) => related(c, f));
  const unclearRel = rel.filter((f) => !isConfirmedFinding(f));
  if (unclearRel.length) return { kind: 'answers', supersedes: ids(unclearRel) };
  const ct = tokens(c.item);
  const confirmedRel = rel.filter(isConfirmedFinding);
  if (!c.qid && c.role !== 'add' || c.role === 'add') {
    const all = liveFindings(review).filter((f) => isConfirmedFinding(f) && related(c, f));
    const union = new Set(all.flatMap(findingTokens));
    if (all.length && ct.length > 0 && ct.every((t) => union.has(t))) return { kind: 'restates', supersedes: [] };
  }
  if (confirmedRel.some((f) => { const ft = findingTokens(f); return ct.length > 0 && ct.every((t) => ft.includes(t)); })) return { kind: 'restates', supersedes: [] };
  if (c.role === 'add') return confirmedRel.length ? { kind: 'changes', supersedes: ids(confirmedRel) } : { kind: 'adds', supersedes: [] };
  if (c.qid) return confirmedRel.length ? { kind: 'changes', supersedes: ids(confirmedRel) } : { kind: 'answers', supersedes: [] };
  if (decisionLabel(review, c.decision) === 'missing') return { kind: 'answers', supersedes: [] };
  return confirmedRel.length ? { kind: 'changes', supersedes: ids(confirmedRel) } : { kind: 'adds', supersedes: [] };
}

function toFinding(doc: SourceSpan['doc'], ch: ReplyChange, relation: FindingRelation): Finding {
  const start = ch.quotes[0]?.start ?? 0;
  const unclear = ch.kind === 'unclear';
  const exclusion = ch.kind === 'removes';
  return {
    id: `${doc}-${ch.decision}-${exclusion ? 'exclusion' : unclear ? 'hedge' : 'item'}-${start}`,
    decision: ch.decision,
    kind: exclusion ? 'exclusion' : unclear ? 'hedge' : 'item',
    label: unclear ? 'unclear' : 'confirmed',
    value: ch.after.value ?? '',
    spans: ch.quotes,
    reason: ch.reason,
    source: 'rules',
    ...(exclusion ? { isExclusion: true } : {}),
    relation,
  };
}

/* ---------------------------------------------------------------------------------------- analyze */

function spanOf(doc: SourceSpan['doc'], text: string, r: Range): SourceSpan {
  return { doc, start: r.start, end: r.end, text: text.slice(r.start, r.end) };
}

/** Findings' quotes that back what the brief says about a decision now (request or earlier replies). */
function beforeOf(review: Review, draft: Draft, d: DecisionKey): ReplyChange['before'] {
  const field = draft.fields.find((f) => f.key === d);
  const status = review.decisions.find((x) => x.key === d);
  const fs = liveFindings(review, d);
  return {
    value: field?.value ?? null,
    label: status?.label ?? 'missing',
    findingIds: fs.map((f) => f.id),
    quotes: fs.flatMap((f) => f.spans).slice(0, 4),
  };
}

/**
 * Reads a reply against the current conversation, review and draft, and proposes changes.
 * Nothing is applied here.
 */
export function analyzeReply(conv: Conversation, review: Review, draft: Draft, replyText: string, opts: ReplyOptions = {}): ReplyAnalysis {
  const duplicate = conv.replies.find((r) => sameReplyText(r.text, replyText));
  if (duplicate) {
    return { replyIndex: duplicate.index, text: replyText, changes: [], unmatched: [], duplicateOf: duplicate.index, stillOpenQuestionIds: [] };
  }
  const replyIndex = conv.replies.length + 1;
  const doc = replyDocId(replyIndex);
  const now = opts.now ?? new Date();
  const qs = sentQuestions(draft);
  const ctx: Ctx = { text: replyText, now, qs, review };
  const changes: ReplyChange[] = [];
  const unmatched: SourceSpan[] = [];
  const usedIds = new Set<string>();

  for (const line of parseLines(replyText)) {
    const numbered = line.number !== undefined ? qs[line.number - 1] : undefined;
    const frags = line.bodyStart < line.end ? splitFragments(replyText, line.bodyStart, line.end) : [];
    if (!frags.length) {
      unmatched.push(spanOf(doc, replyText, { start: line.start, end: line.end }));
      continue;
    }
    const lineCands: { cand: Cand; frag: Fragment }[] = [];
    let pending: Fragment | null = null;
    for (const fr of frags) {
      const cands = readFragment(fr, line, numbered, ctx);
      if (cands.length) { for (const cand of cands) lineCands.push({ cand, frag: fr }); pending = null; continue; }
      pending = fr;
      unmatched.push(spanOf(doc, replyText, fr));
    }
    void pending;
    // Doubt is read per sentence, not per clause: "1. 15 January, I guess", "Budget could be 50k", "Add a blog if
    // time permits", "My brother says budget is 80k", "Don't want the gallery. Actually maybe keep it." (critic review).
    const sentences = sentenceRanges(replyText, line.bodyStart, line.end);
    for (const lc of lineCands) {
      if (lc.cand.role === 'unclear') continue;
      const si = sentences.findIndex((r) => lc.frag.start >= r.start && lc.frag.start < r.end);
      const why = si >= 0 ? sentenceDoubt(replyText, sentences, si, lc.cand) : null;
      if (why) lc.cand = { ...lc.cand, role: 'unclear', reason: why };
    }
    // One change per decision and quote; two readings of the same decision on one line merge into the first.
    for (const { cand } of lineCands) {
      if (!cand.qid && cand.role === 'value') {
        const same = qs.filter((x) => x.open && (x.text ? inferDecision(x.text) : undefined) === cand.decision || x.open && x.decision === cand.decision);
        if (same.length === 1) cand.qid = same[0]!.id;
      }
      const { kind, supersedes } = resolveKind(cand, review);
      const relation = relationFor({ decision: cand.decision, kind: cand.role === 'remove' ? 'removes' : cand.role === 'defer' ? 'defers' : 'answers', after: { value: cand.value } } as ReplyChange);
      const quote = spanOf(doc, replyText, cand.range);
      let id = `${doc}:${cand.decision}:${cand.range.start}-${cand.range.end}`;
      for (let n = 2; usedIds.has(id); n++) id = `${doc}:${cand.decision}:${cand.range.start}-${cand.range.end}#${n}`;
      usedIds.add(id);
      const field = draft.fields.find((f) => f.key === cand.decision);
      const touches = Boolean(field && (field.edited || field.answeredInReview || field.decidedByAi));
      const unclear = kind === 'unclear';
      const after: ReplyChange['after'] = {
        value: cand.value,
        label: unclear ? 'unclear' : 'confirmed',
        ...(kind === 'defers' ? { phase: 'later' as const } : {}),
      };
      let change: ReplyChange = {
        id, decision: cand.decision, kind, before: beforeOf(review, draft, cand.decision), after, quotes: [quote],
        ...(cand.qid ? { answersQuestionId: cand.qid } : {}), reason: cand.reason, touchesEditedField: touches,
        defaultAccept: !unclear && kind !== 'restates', ...(supersedes.length ? { supersedes } : {}),
      };
      // A confirmed change the engine would refuse (wrong role, missing payment evidence) is shown, not applied.
      if (!unclear && kind !== 'restates' && hasInvalidConfirmedRelation(toFinding(doc, change, relation))) {
        change = { ...change, kind: 'unclear', after: { ...after, label: 'unclear' }, defaultAccept: false, supersedes: undefined, reason: `${cand.reason} The role of this value is not clear enough to confirm.` };
        delete change.supersedes;
      }
      if (cand.qid && !change.answersQuestionId) change.answersQuestionId = cand.qid;
      changes.push(change);
    }
  }
  const answered = new Set(changes.filter((c) => c.kind !== 'unclear' && c.answersQuestionId).map((c) => c.answersQuestionId!));
  const stillOpenQuestionIds = qs.filter((q) => q.open && !answered.has(q.id)).map((q) => q.id);
  return { replyIndex, text: replyText, changes, unmatched, stillOpenQuestionIds };
}

/** The relation a change's finding carries, derived from the change alone so a saved merge replays identically. */
function relationFor(ch: ReplyChange): FindingRelation {
  if (ch.decision === 'deadline') return LAUNCH_DATE;
  if (ch.decision === 'budget') return PROJECT_PRICE;
  if (ch.kind === 'removes') return { polarity: 'exclude', phase: 'current' };
  const evidence = /\b(?:payments?|checkout|gateway|upi|cards?)\b/i.test(ch.after.value ?? '') && ch.decision === 'features' ? { userPaymentEvidence: true } : {};
  if (ch.kind === 'defers') return { polarity: 'include', phase: 'later', ...evidence };
  return { ...INCLUDE, ...evidence };
}

/* ----------------------------------------------------------------------------------------- apply */

/**
 * Applies the accepted changes (by id) and returns the new conversation, review and draft.
 * A duplicate reply changes nothing. Changes that touch a field the person edited follow `choices`
 * (default 'keep-mine'). The caller keeps the previous triple for Undo. Pure: nothing passed in is mutated.
 */
export function applyReply(
  conv: Conversation,
  review: Review,
  draft: Draft,
  analysis: ReplyAnalysis,
  accepted: string[],
  choices: Record<string, EditChoice> = {},
): { conversation: Conversation; review: Review; draft: Draft } {
  if (analysis.duplicateOf !== undefined || !analysis.text.trim()) return { conversation: conv, review, draft };
  if (conv.replies.some((r) => r.index === analysis.replyIndex || sameReplyText(r.text, analysis.text))) return { conversation: conv, review, draft };
  const doc = replyDocId(analysis.replyIndex);
  const reply: ReplyDoc = { index: analysis.replyIndex, text: analysis.text };
  const conversation: Conversation = { ...conv, replies: [...conv.replies, reply] };
  const wanted = new Set(accepted);
  const taken = analysis.changes.filter((c) => wanted.has(c.id) && c.quotes.length > 0
    && c.quotes.every((q) => q.doc === doc && analysis.text.slice(q.start, q.end) === q.text));

  const created: Finding[] = [];
  const supersede = new Map<string, string>();
  const applied: { change: ReplyChange; finding: Finding | null }[] = [];
  for (const ch of taken) {
    if (ch.kind === 'restates') { applied.push({ change: ch, finding: null }); continue; }
    const finding = toFinding(doc, ch, relationFor(ch));
    if (created.some((f) => f.id === finding.id)) continue;
    created.push(finding);
    applied.push({ change: ch, finding });
    if (ch.kind !== 'unclear') for (const id of ch.supersedes ?? []) if (!supersede.has(id)) supersede.set(id, finding.id);
  }
  const base = review.findings.filter((f) => f.kind !== 'missing').map((f) => (supersede.has(f.id) && !f.supersededBy ? { ...f, supersededBy: supersede.get(f.id)! } : f));
  const merged = buildReview(review.request, [...base, ...created], review.speakers, review.clauses, review.clauseContexts, conversation.replies);
  let next = rebaseDraft(draft, merged);

  // Edited fields keep the person's wording unless they chose the client's.
  const fields = next.fields.map((f) => {
    let out = f;
    for (const { change, finding } of applied) {
      if (change.decision !== f.key || !finding || change.kind === 'unclear') continue;
      const old = draft.fields.find((x) => x.key === f.key);
      const touched = Boolean(old && (old.edited || old.answeredInReview || old.decidedByAi));
      if (touched && (choices[change.id] ?? 'keep-mine') === 'use-client') {
        const brief = merged.brief.find((b) => b.key === f.key)?.value ?? change.after.value;
        out = { key: f.key, title: f.title, value: brief, original: f.original, edited: false };
      }
    }
    return out;
  });
  // Questions the reply answered leave the message; a person-written one is switched off, not deleted.
  const answeredIds = new Set(applied.filter((a) => a.change.kind !== 'unclear' && a.change.answersQuestionId).map((a) => a.change.answersQuestionId!));
  const questions = next.questions.map((q) => (answeredIds.has(q.id) && q.added ? { ...q, included: false } : q));
  next = { ...next, fields, questions };
  return { conversation, review: merged, draft: next };
}
