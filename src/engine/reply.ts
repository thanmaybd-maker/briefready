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
import { checkReplyDependencies } from './reply-dependencies';
import { currencyOf, isRejectedScalar, REJECT_VALUE_RE } from './scalar';
import { blankChatNotices, blankQuotedEmail, scanLineBounds } from './chat-notices';
import { buildReview, hasInvalidConfirmedRelation } from './build';
import { buildSentSnapshot, NON_COMMITTING_ANSWER_RE, pushFieldHistory, rebaseDraft, sentQuestionRows, syncTitle } from './draft';
import { ADOPTED_RE, ATTRIBUTED_RE, META, THIRD_PARTY_RE } from './lexicon';
import {
  type Fragment, type Range, type ReplyLine, capitalise, cleanPhrase, engineItems, FESTIVAL_NAMES, findDates, findHedge, findLaterCue, findMoney,
  inferDecision, isApproximateMoney, isBareNo, isBareYes, isGreeting, isHandoffClause, isSpeedRequirement, itemAroundCue, lastCorrectedDate, lastCorrectedMoney,
  PENDING_RE, CONSIDER_LATER_RE, HANDOVER_RE, STRICT_LAUNCH_RE,
  leadingAffirm, overlapCount, parseLines, questionOptions, readExclusion, readManyAnswers, readPolarObject, splitFragments, SUGGESTED_ACCEPT_RE, tokens,
  CORRECTION_LEAD_RE, DELEGATE_RE, isRetractionComment, LAUNCH_WORDS_RE, onlyFiller as onlyAgreementWords,
} from './reply-read';
import { isItemQuestion, presetReplies, replyMeaning, sameReply } from './options';
import type {
  ChangeKind, Conversation, DecisionKey, DocText, Draft, DraftField, EditChoice, Finding, FindingRelation, Label, ReplyAnalysis, ReplyChange,
  ReplyDoc, Review, SourceSpan,
} from './types';

export interface ReplyOptions {
  /** Reference date for day-first dates without a year. Defaults to the current time. */
  now?: Date;
  /** Optional target scope snapshot ID when disambiguating an unmarked reply across previous sends. */
  scopeId?: string;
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
  /** What the clause was before a doubt turned it unclear (an unclear clause that names its own item still answers for itself). */
  origRole?: Role;
  /** The item is moved to a later phase, whether or not the client is sure. */
  phaseLater?: boolean;
  /** The clause names an item, amount or date of its own, not only a pronoun for the clause beside it. */
  own?: boolean;
  /** Additional verbatim ranges when duplicate candidates merge into one change. */
  extraRanges?: Range[];
}

interface Ctx {
  text: string;
  now: Date;
  qs: SentQ[];
  review: Review;
  draft: Draft;
  hintDecision?: DecisionKey;
  prevFragDecision?: DecisionKey;
}

function snapshotOf(draft: Draft, scopeId?: string): { sentScopeId?: string; sentQuestionIds?: string[]; sentOptions?: Record<string, string[]>; sentQuestions?: { id: string; text: string; answered: boolean }[] } {
  if (scopeId && draft.sentScopeId !== scopeId) {
    const prev = draft.previousSends?.find((s) => s.sentScopeId === scopeId);
    if (prev) return prev;
  }
  return draft;
}

function sentQuestions(draft: Draft, scopeId?: string): SentQ[] {
  const snap = snapshotOf(draft, scopeId);
  const out: SentQ[] = [];
  const wording = new Map(sentQuestionRows({ ...draft, ...snap }).map(row => [row.id, row.text]));
  const ids = snap.sentQuestionIds ?? draft.questions.filter((q) => q.included && q.text.trim()).map((q) => q.id);
  for (const id of ids) {
    const q = draft.questions.find((x) => x.id === id) ?? draft.reserve?.find((x) => x.id === id);
    const answeredInSnap = Boolean(snap.sentQuestions?.find((sq) => sq.id === id)?.answered);
    if (q) out.push({ id, text: wording.get(id) ?? q.text, decision: q.decision, open: draft.questions.includes(q) && q.included && !answeredInSnap });
    else {
      const m = /^q-([a-z]+)$/.exec(id);
      const key = m && (m[1]! in META) ? (m[1] as DecisionKey) : null;
      out.push({ id, text: wording.get(id) ?? '', decision: key, open: false });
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

/** Decisions that hold a list of items: a numbered line naming any such item can answer a question about another one. */
const LIST_DECISIONS = new Set<DecisionKey>(['deliverable', 'pages', 'features', 'integrations', 'exclusions']);
/** A line's reading can answer the question its number points at (critic audit C6), keeping pages/integrations distinct. */
function fitsQuestion(qDecision: DecisionKey | undefined, d: DecisionKey): boolean {
  if (!qDecision || qDecision === d) return true;
  if (qDecision === 'pages' || d === 'pages') return qDecision === 'exclusions' || d === 'exclusions';
  if (qDecision === 'integrations') return d === 'features' || d === 'exclusions';
  if (qDecision === 'deliverable') return d === 'features' || d === 'exclusions';
  return LIST_DECISIONS.has(qDecision) && LIST_DECISIONS.has(d);
}
/** Words that only agree ("Sab theek hai, go ahead", "all good, proceed") without saying what. */
const VAGUE_WORDS = new Set(['sab', 'sabkuch', 'kuch', 'theek', 'thik', 'sahi', 'badhiya', 'accha', 'achha', 'acha', 'hai', 'h', 'hain', 'ji', 'haan', 'han', 'bilkul', 'chalega', 'chalo', 'go', 'ahead', 'proceed', 'carry', 'on', 'continue', 'ok', 'okay', 'fine', 'good', 'great', 'perfect', 'cool', 'nice', 'all', 'everything', 'looks', 'look', 'sounds', 'sound', 'is', 'its', "it's", 'thats', "that's", 'yes', 'yeah', 'yep', 'yup', 'sure', 'done', 'please', 'pls', 'kar', 'karo', 'kardo', 'do', 'aage', 'badho', 'then', 'so']);
const VAGUE_CORE = new Set(['theek', 'thik', 'sahi', 'badhiya', 'accha', 'achha', 'acha', 'chalega', 'ahead', 'proceed', 'ok', 'okay', 'fine', 'good', 'great', 'perfect', 'cool', 'nice', 'yes', 'yeah', 'yep', 'yup', 'sure', 'done', 'haan', 'ji', 'bilkul']);
function isVagueAgreement(s: string): boolean {
  const words = s.toLowerCase().replace(/’/g, "'").match(/[\p{L}']+/gu) ?? [];
  return words.length > 0 && words.length <= 8 && words.every((w) => VAGUE_WORDS.has(w)) && words.some((w) => VAGUE_CORE.has(w));
}

const REQUEST_VERB_LEAD = /^(?:(?:and|also|oh|plus|one\s+more\s+thing|btw|maybe|perhaps|probably|possibly|hmm+|ok(?:ay)?|so|then)\b[\s,:-]*)*(?:(?:can|could|would|will)\s+you\s+(?:please\s+)?(?:also\s+)?)?(?:(?:please|pls)\s+)?(?:add|include|build|make|create|put|pull|show|display|embed|place|need|needs|want|wants|would\s+like|also\s+need|also\s+want|should\s+(?:also\s+)?(?:get|have)|must\s+have|forgot|let'?s\s+add)\b/i;
const REQUEST_VERB_ANY = /\b(?:(?:also|please|pls)\s+(?:add|include|need|want)|can\s+you\s+(?:please\s+)?(?:also\s+)?add|(?:we|i)\s+(?:also\s+)?(?:need|want)|(?:should|must|needs?\s+to)\s+(?:also\s+)?(?:get|have|see|be\s+able)|(?:we|i)\s+forgot|add(?:ing)?\s+(?:a|an|the|some)\b|(?:and|also)\s+(?:a|an)\b|(?:we|you|u)\s+(?:should|can|could|must)\s+(?:also\s+)?(?:add|include|put|pull|show|display|embed|place)\b|(?:suggest\w*|says?|said)\s+(?:that\s+)?(?:we\s+)?(?:should\s+)?(?:add|include|put|pull|show|display|embed|place)\b)/i;
const SUBJECT_LEAD = /^(?:(?:the\s+)?(?:[\w-]+\s+){0,3}?(?:should|must|can|will|need(?:s)?\s+to|want(?:s)?\s+to)\s+(?:also\s+)?(?:get|have|see|be\s+able\s+to|include|show)\s+)/i;
const SELF_LEAD = /^(?:(?:we|i)\s+(?:will|'ll|shall|can|would)\s+)/i;

/** "Phase 1:", "Stage one -", "V1:", "Launch:" in front of an item: a launch label, not part of the item's name. */
const LAUNCH_LABEL_RE = /^(?:(?:phase|stage|release|milestone|version)\s*(?:#|no\.?\s*)?(?:1|one|i|a)|v1|mvp|launch|first\s+(?:phase|version|release|launch)|initial\s+(?:version|release|launch))\s*(?:[:\-–—)]+|\.(?=\s))\s*/i;

/** "put", "pull", "show" … in front of the thing asked for, with any "my cousin says" or "we can" before it. */
const ADD_LEAD_RE = /^(?:.{0,40}?\b(?:says?|said|suggests?|suggested|thinks?|feels?|told\s+me)\s+(?:that\s+)?)?(?:(?:we|you|u|i)\s+(?:should|can|could|must|will|shall|'ll|would\s+like\s+to|want\s+to|need\s+to)\s+(?:also\s+)?)?(?:(?:also|please|pls|and|then)\s+)*(add|include|put|pull|show|display|embed|place)\s+/i;
/** What a request is not asking the site for: "show me", "put it live", "add me to the group", "place the order". */
const NOT_A_FEATURE_RE = /^(?:me|us|you|him|her|them|it|this|that|these|those|everything|all|both|more\s+details|my\s+(?:number|email|name)|ourselves)\b|\bon\s+hold\b|\bin\s+touch\b|^orders?\b(?!\s+(?:form|button|page|tracking|status|history|confirmation|summary|email))/i;
const NOT_A_FEATURE_SHOW_RE = /^(?:mock-?ups?|prototypes?|samples?|demo|previews?|drafts?|proposal|quote|estimate|progress|updates?)\b/i;
const DETERMINER_RE = /^(?:(?:a|an|the|some|our|my|your|their|his|her)\s+)/i;

/** The thing an explicit request asks for ("put a sticky bar at the bottom" -> "sticky bar at the bottom"), null when the verb is not a request for it. */
function addObject(phrase: string): string | null {
  const m = ADD_LEAD_RE.exec(phrase);
  const verb = m?.[1]?.toLowerCase();
  const rest = m ? phrase.slice(m[0].length) : phrase;
  if (verb && /^(?:pull|place)$/.test(verb) && !DETERMINER_RE.test(rest)) return null;
  const obj = rest.replace(DETERMINER_RE, '').replace(DETERMINER_RE, '').trim();
  if (NOT_A_FEATURE_RE.test(obj) || ((verb === 'show' || verb === 'display') && NOT_A_FEATURE_SHOW_RE.test(obj))) return null;
  return obj;
}

function valueFrom(fr: Fragment, maxWords = 0): string {
  let t = cleanPhrase(fr.text).replace(LAUNCH_LABEL_RE, '').replace(SUBJECT_LEAD, '').replace(SELF_LEAD, '');
  const lead = ADD_LEAD_RE.exec(t);
  if (lead) t = t.slice(lead[0].length);
  t = t.replace(DETERMINER_RE, '').replace(/[.!?]+$/g, '').trim();
  if (maxWords > 0) {
    t = t.split(/,\s+|\s+(?:so\s+that|because|since)\s+/i)[0]!.trim();
    const w = t.split(/\s+/);
    if (w.length > maxWords) t = w.slice(0, maxWords).join(' ');
  }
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
  | { by: 'order'; index: number }
  | { by: 'words'; words: string[] };

const REF_NOUN = '(?:one|date|dates|option|choice|deadline|launch\\s+date)';
const ORD_INDEX: Record<string, number> = {
  first: 0, '1st': 0, former: 0, pehla: 0, pehli: 0, pahla: 0, pahli: 0, pehle: 0, pahle: 0,
  second: 1, '2nd': 1, dusra: 1, doosra: 1, dusri: 1, doosri: 1, dusre: 1, doosre: 1,
  third: 2, '3rd': 2, teesra: 2, teesri: 2, tisra: 2, fourth: 3, '4th': 3, chautha: 3,
  last: -1, latter: -1, aakhri: -1, akhri: -1,
};
const ORD = Object.keys(ORD_INDEX).join('|');
const REF_GENERIC = new Set(['date', 'dates', 'one', 'deadline', 'real', 'right', 'correct', 'actual', 'final', 'proper', 'official', 'new', 'old', 'original', 'exact', 'main', 'real', 'true', 'earlier', 'later']);
const REF_VERB = '(?:go(?:ing)?\\s+with|use|take|pick|choose|select|stick\\s+(?:to|with)|keep|let\'?s\\s+(?:go\\s+with|use|do|take)|we\\s+(?:will|\'ll)\\s+(?:go\\s+with|use)|going\\s+for|go\\s+for)';

/** "the later date", "the second one", "pehla wala", "option 2", "the event date", "go with the Diwali one": which of the alternatives the clause points at. */
function readDateReference(s: string): DateRef | null {
  const t = s.toLowerCase().replace(/[’‘]/g, "'");
  if (new RegExp(`\\b(?:the\\s+)?other\\s+${REF_NOUN}\\b`).test(t)) return { by: 'other' };
  const time = new RegExp(`\\b(?:the\\s+)?(earlier|earliest|sooner|soonest|later|latest)\\s+${REF_NOUN}\\b|\\b${REF_VERB}\\s+(?:the\\s+)?(earlier|earliest|sooner|soonest|later|latest)\\s*[.!]*$`).exec(t);
  if (time) return { by: 'time', which: /^(?:earlier|earliest|sooner|soonest)$/.test((time[1] ?? time[2])!) ? 'earlier' : 'later' };
  const order = new RegExp(`\\b(?:the\\s+)?(${ORD})\\s+(?:(?:wala|waala|wali|vala)\\b|${REF_NOUN}\\b)|\\b${REF_VERB}\\s+(?:the\\s+)?(${ORD})\\s*[.!]*$|\\b(?:the\\s+)?(former|latter)\\b`).exec(t);
  if (order) return { by: 'order', index: ORD_INDEX[(order[1] ?? order[2] ?? order[3])!]! };
  const num = /\b(?:option|choice|number|no\.?|#)\s*(\d)\b(?!\s*(?:[:.]\s*)?\d)/.exec(t);
  if (num) return { by: 'order', index: Number(num[1]) - 1 };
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
  if (ref.by === 'order') return options[ref.index < 0 ? options.length - 1 : ref.index] ?? 'ambiguous';
  if (!ref.words.length) return 'ambiguous';
  const hits = options.filter((o) => overlapCount(ref.words, tokens(o.segment)) > 0);
  if (hits.length === 1) return hits[0]!;
  return hits.length > 1 ? 'ambiguous' : null;
}

/** The index of the option a reference picks among the question's own options; 'ambiguous' when it names none or several. */
function pickOption(ref: DateRef, opts: { value: string; iso?: string }[]): number | 'ambiguous' | null {
  if (ref.by === 'other') return 'ambiguous';
  if (ref.by === 'time') {
    if (opts.some((o) => !o.iso)) return 'ambiguous';
    let at = 0;
    opts.forEach((o, i) => { const better = ref.which === 'earlier' ? o.iso! < opts[at]!.iso! : o.iso! > opts[at]!.iso!; if (better) at = i; });
    return at;
  }
  if (ref.by === 'order') {
    const i = ref.index < 0 ? opts.length - 1 : ref.index;
    return i >= 0 && i < opts.length ? i : 'ambiguous';
  }
  if (!ref.words.length) return null;
  const hits = opts.map((o, i) => [i, overlapCount(ref.words, tokens(o.value))] as const).filter(([, n]) => n > 0);
  return hits.length === 1 ? hits[0]![0] : hits.length > 1 ? 'ambiguous' : null;
}

/** A clause that only doubts the rest of its sentence ("not final", "I guess"): it carries no answer of its own. */
const PURE_DOUBT_RE = /^(?:(?:but|and|though)\s+)?(?:not\s+(?:yet\s+)?(?:final(?:i[sz]ed)?|sure|decided|confirmed|fixed)(?:\s+yet)?|tbd|tbc|i\s+(?:think|guess|suppose)|maybe|probably|perhaps|not\s+100%(?:\s+sure)?)[\s.!]*$/i;
/** "Can you add a blog?" asks for something; "Can we do 15 January?" only proposes it. */
const REPLY_REQUEST_Q_RE = /^\W*(?:\d+[.)]\s*)?(?:(?:also|and|so|plus|ok(?:ay)?|hi|hey|one\s+more\s+thing)[,\s]+)*(?:can|could|would|will)\s+(?:you|u)\s+(?:please\s+)?(?:also\s+)?(?:add|include|make|build|create|put|pull|show|display|embed|place|set\s+up|design|do|give)\b/i;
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
function sentenceDoubt(text: string, sentences: Range[], i: number, c: Cand, hedge: string | null): string | null {
  const sent = text.slice(sentences[i]!.start, sentences[i]!.end).trim();
  if (hedge) return `Tentative wording ("${hedge}"), so it is shown but not applied.`;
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

/** A yes or no to a sent question, valued with the item the question names; null when the question names none. */
function answerToQuestion(bound: SentQ, no: boolean, range: Range, ctx: Ctx): Cand | null {
  const d = questionDecision(bound, 'stored') ?? (bound.text ? inferDecision(bound.text) : undefined);
  // "Can we move the launch to 15 March?" — "Yes." agrees to the one firm date the question proposes. A "No" keeps
  // the request's date, so nothing changes.
  if (!no && bound.text) {
    const ask = (/[^.?!]*\?\s*$/.exec(bound.text)?.[0] ?? '').trim();
    const dates = findDates(ask, ctx.now);
    const date = dates.length === 1 ? dates[0]! : null;
    if (date && date.certainDay && !date.isRange && !date.isRelativeOffset
      && /^(?:can|could|shall|should|may|would|will|is|are|does|do|how\s+about|what\s+about)\b/i.test(ask)
      && (d === 'deadline' || LAUNCH_WORDS_RE.test(ask) || /\b(?:deadline|date|due|deliver(?:y|ed)?|launch|go[\s-]?live|live|ready)\b/i.test(ask))) {
      return {
        decision: 'deadline', role: 'value', value: `${date.text} (${date.iso})`, range, item: 'deadline', relation: LAUNCH_DATE,
        qid: bound.id, scalar: date.iso, reason: `Yes to "${bound.text}".`, own: true,
      };
    }
  }
  const items = bound.text ? engineItems(bound.text, ctx.now).filter((i) => i.kind !== 'exclusion') : [];
  // The thing asked about, not the site it goes on: "Should the site include a blog?" is about the blog.
  const subject = items.find((i) => i.decision === d && i.decision !== 'deliverable') ?? items.find((i) => i.decision !== 'deliverable') ?? items[0];
  if (!d || !subject) return null;
  // "Which pages do you need (for example Home, About, Services, Contact)?", "... such as payments, WhatsApp, maps or a
  // booking tool?": a bare yes or no does not say which of the examples, so nothing is applied and the question stays
  // open. Only a question about one item ("Should the site include a blog?") is answered by yes or no.
  const ask = (/[^.?!]*\?\s*$/.exec(bound.text ?? '')?.[0] ?? bound.text ?? '').trim();
  const examples = new Set(items.filter((i) => i.decision === subject.decision).map((i) => cleanPhrase(i.text).toLowerCase()));
  if (examples.size >= 2 || /^(?:which|what|who|whom|how|when|where)\b/i.test(ask)) {
    return {
      decision: d, role: 'unclear', value: no ? 'No' : 'Yes', range, item: '', relation: INCLUDE,
      reason: `"${no ? 'No' : 'Yes'}" does not say which of the examples in "${bound.text}", so nothing is applied and the question stays open.`,
    };
  }
  const value = capitalise(cleanPhrase(subject.text));
  return {
    decision: no ? 'exclusions' : subject.decision, role: no ? 'remove' : 'value', value, range, item: value,
    relation: no ? { polarity: 'exclude', phase: 'current' } : INCLUDE, qid: bound.id,
    reason: `${no ? 'No' : 'Yes'} to "${bound.text}".`, forLaunchOnly: false, own: true,
  };
}

/** "No fixed date yet", "no hard deadline", "no fixed budget": the date or amount is still open; nothing is ruled out. */
const NO_FIXED_RE = /\b(?:no|not\s+an?y?|without\s+(?:a|any))\s+(?:(?:fixed|hard|firm|strict|set|exact|specific|particular|final|definite|real)\s+)?(date|deadline|time\s*line|time\s*frame|launch\s+date|due\s+date|budget|amount|figure|rush|hurry)\b/i;
/** "Quote first please", "send me a quote first": the client wants the freelancer's price first. A quote form is a feature. */
const QUOTE_FIRST_RE = /\b(?:quote|quotation|estimate)\b(?!\s*(?:request|form|button|page|feature|calculator|tool|section))[^.?!\n]{0,20}?\bfirst\b|\bfirst\b[^.?!\n]{0,25}?\b(?:quote|quotation|estimate)\b(?!\s*(?:request|form|button|page|feature|calculator|tool|section))|\b(?:send|share|give|tell)\s+(?:me|us)\s+(?:a|an|your|the)?\s*(?:quote|quotation|estimate)\b(?!\s*(?:request|form|button|page|feature|calculator|tool|section))/i;
/** "Needed at launch for sure", "yes we need it": yes to the item the question names. */
const NEED_YES_RE = /^(?:(?:yes|yeah|yep|ya|haan|ok(?:ay)?|sure)[\s,!.-]+)?(?:(?:we|i)\s+)?(?:(?:definitely|really|surely|do|will)\s+)?(?:need(?:ed)?|want(?:ed)?|required|must(?:\s+have)?|keep|include)(?:\s+(?:it|that|this|them|one))?(?:\s+(?:at|for|from|in|by)\s+(?:the\s+)?(?:launch|start|day\s+one|first\s+version|v1|mvp))?(?:[\s,]+(?:for\s+sure|definitely|please|pls|too|also|as\s+well|surely))*[\s.!]*$/i;
/** "We don't need it", "no need", "skip it": no to the item the question names. */
const NEED_NO_RE = /^(?:(?:no|nope|nah)[\s,!.-]+)?(?:(?:we|i)\s+)?(?:(?:don['’]?t|do\s+not|doesn['’]?t|won['’]?t|will\s+not)\s+(?:really\s+)?(?:need|want)(?:\s+(?:it|that|this|them|one))?|not\s+(?:needed|ned+ed|required|reqd|necessary|ness?ess?ary)|no\s+need(?:\s+for\s+(?:it|that|this))?|skip\s+(?:it|that|this)|drop\s+(?:it|that|this)|leave\s+(?:it|that|this)\s+out)(?:[\s,]+(?:at\s+all|please|pls|thanks?|thank\s+you))*[\s.!]*$/i;
/** Words that name no item: "after launch please" defers the item the question names, not "Please". */
const FILLER_ITEM_RE = /^(?:(?:please|pls|plz|kindly|thanks?|thank\s+you|ok(?:ay)?|sure|also|too|then|now|soon|later|yes|yeah|no|it|that|this|them)\b[\s,.!]*)+$/i;

/** A yes or no to a question about one item ("Is this needed at launch, later, or not at all?"), valued with that item. */
function itemAnswer(q: SentQ, no: boolean, range: Range, ctx: Ctx): Cand | null {
  const it = askedItemOf(q, ctx);
  if (!it) return answerToQuestion(q, no, range, ctx);
  return no
    ? { decision: 'exclusions', role: 'remove', value: it.value, range, item: it.value, relation: { polarity: 'exclude', phase: 'current' }, qid: q.id, reason: `No to "${q.text}".`, forLaunchOnly: false, own: true }
    : { decision: it.decision, role: 'value', value: it.value, range, item: it.value, relation: INCLUDE, qid: q.id, reason: `Yes to "${q.text}".`, forLaunchOnly: false, own: true };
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
  const acceptingSuggested = SUGGESTED_ACCEPT_RE.test(s) && !hedge &&
    !/\b(?:no|not|never|don['’]?t|except|unless|if|but|reject|disagree)\b|\?/i.test(ctx.text);
  if (/^(?:(?:oh|and|so)\s+)?(?:we|i)\s+forgot\b/i.test(s)) return [];
  if (isRetractionComment(s) && !findDates(s, ctx.now).length && !findMoney(s).length) return [];
  // "For the domain question", "Regarding your second point": a lead-in that names the question, not an answer.
  if (/^\W*(?:(?:and|so|also|now|ok(?:ay)?)\s+)?(?:for|regarding|re|about|on|as\s+for|coming\s+to|with\s+regard\s+to)\s+(?:the\s+|your\s+|that\s+)?(?:[\w-]+\s+){0,3}?(?:question|point|query|part|bit)s?\W*$/i.test(s)) return [];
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
    if ((how === 'numbered' && fitsQuestion(qDecision, d)) || (qDecision === d) || (lenient && how === 'lexical')) return bound.id;
    return undefined;
  };
  const tentative = (c: Cand): Cand => (hedge && c.role !== 'remove' ? { ...c, origRole: c.role, role: 'unclear', reason: `Tentative wording ("${hedge.text}"), so it is shown but not applied.` } : c);

  // "5) skip that" on a non-item question: intentionally leave the question open without polluting its field.
  if (how === 'numbered' && bound && !isItemQuestion(bound.text)
    && /^(?:skip(?:\s+(?:it|that|this|one|for\s+now|please|pls))?|pass(?:\s+for\s+now)?|next|no\s+comment|leave\s+(?:it|that|this)(?:\s+open|\s+for\s+now)?|tbd|tbc|n\/a)[\s.!]*$/i.test(s.trim())) {
    if (!qDecision) return [];
    return [{
      decision: qDecision, role: 'unclear', value: 'Skipped (stays open)', range, item: '', relation: INCLUDE,
      qid: bound.id, own: true, reason: `The client skipped question ${line.number}, so it stays open.`,
    }];
  }

  // "Go with whatever you suggested": accept AI/suggested defaults cleanly instead of rejecting to unmatched.
  if (acceptingSuggested && !findDates(s, ctx.now).length && !findMoney(s).length) {
    if (bound && (how === 'numbered' || how === 'sole') && qDecision) {
      const bf = ctx.draft.fields.find((f) => f.key === qDecision);
      if (bf?.decidedByAi && bf.value?.trim() && !NON_COMMITTING_ANSWER_RE.test(bf.value.trim())) {
        const v = bf.value.trim();
        return [{
          decision: bf.key, role: bf.key === 'exclusions' ? 'remove' : 'value', value: v, range, item: v,
          relation: bf.key === 'deadline' ? LAUNCH_DATE : bf.key === 'budget' ? PROJECT_PRICE : INCLUDE,
          qid: bound.id, own: true, reason: 'The client accepts the suggested default.',
        }];
      }
      return [{
        decision: qDecision, role: 'unclear', value: capitalise(cleanPhrase(s)), range, item: '', relation: INCLUDE,
        qid: bound.id, own: true, reason: 'The client accepts your suggested default.',
      }];
    }
    const aiFields = ctx.draft.fields.filter((f) => f.decidedByAi && f.value?.trim() && !NON_COMMITTING_ANSWER_RE.test(f.value.trim()));
    if (aiFields.length > 0) {
      return aiFields.map((f) => {
        const v = f.value!.trim();
        const matchQ = ctx.qs.find((q) => q.open && questionDecision(q, 'stored') === f.key);
        return {
          decision: f.key, role: f.key === 'exclusions' ? 'remove' : 'value', value: v, range, item: v,
          relation: f.key === 'deadline' ? LAUNCH_DATE : f.key === 'budget' ? PROJECT_PRICE : INCLUDE,
          ...(matchQ ? { qid: matchQ.id } : {}), own: true, reason: 'The client accepts the suggested default.',
        };
      });
    }
    const targetQ = ctx.qs.find((q) => q.open && questionDecision(q, 'stored')) ?? ctx.qs.find((q) => questionDecision(q, 'stored'));
    const targetDec = targetQ ? questionDecision(targetQ, 'stored') : undefined;
    if (targetQ && targetDec) {
      return [{
        decision: targetDec, role: 'unclear', value: capitalise(cleanPhrase(s)), range, item: '', relation: INCLUDE,
        qid: targetQ.id, own: true, reason: 'The client accepts your suggested default; confirm the option to apply.',
      }];
    }
  }

  // A yes or no with no subject of its own takes it from the question it answers.
  if (bareYes || isBareNo(s) || (leadingAffirm(s) && delegating)) {
    if (!bound || how === 'sole' && ctx.qs.length > 1 || delegating) return [];
    if (how === 'lexical') return [];
    const one = isItemQuestion(bound.text) ? itemAnswer(bound, isBareNo(s), range, ctx) : answerToQuestion(bound, isBareNo(s), range, ctx);
    return one ? [one] : [];
  }
  if (delegating && !findDates(s, ctx.now).length && !findMoney(s).length) return [];

  // A recognized preset option echoed directly under its question settles cleanly when its meaning is 'answer'.
  if (bound && (how === 'numbered' || how === 'sole') && qDecision) {
    const cleanOwn = s.trim().replace(POLITE_END_RE, '').replace(/^\(?[a-h]\)\s+/i, '');
    const matchedPreset = presetReplies({ decision: bound.decision, text: bound.text }).find((p) => sameReply(p, cleanOwn));
    if (matchedPreset && replyMeaning(matchedPreset) === 'answer') {
      return [tentative({
        decision: qDecision, role: 'value', value: matchedPreset, range, item: tokens(matchedPreset).join(' '),
        relation: qDecision === 'deadline' ? LAUNCH_DATE : qDecision === 'budget' ? PROJECT_PRICE : INCLUDE,
        qid: bound.id, own: true, reason: `The client answers "${bound.text || META[qDecision].title}".`,
      })];
    }
  }
  // "2. Sab theek hai, go ahead": it agrees but does not say what, so nothing is applied and the question stays open.
  if (bound && isVagueAgreement(s)) {
    if (!qDecision || qDecision === 'deadline' || qDecision === 'budget') return [];
    return [{
      decision: qDecision, role: 'unclear', value: capitalise(cleanPhrase(s)), range, item: tokens(s).join(' '), relation: INCLUDE,
      reason: `"${s.trim()}" agrees but does not say what, so nothing is applied and the question stays open.`,
    }];
  }
  // "No fixed date yet", "no hard deadline": nothing is ruled out; the date or amount stays open.
  const noFixed = NO_FIXED_RE.exec(s);
  if (noFixed && !findDates(s, ctx.now).length && !findMoney(s).length) {
    const d: DecisionKey = /budget|amount|figure/i.test(noFixed[1]!) ? 'budget' : 'deadline';
    return [{
      decision: d, role: 'unclear', value: capitalise(cleanPhrase(s)), range, item: tokens(s).join(' '), relation: d === 'budget' ? PROJECT_PRICE : LAUNCH_DATE,
      reason: d === 'budget' ? 'No fixed amount yet, so the budget stays open.' : 'No fixed date yet, so the deadline stays open.', qid: qidFor(d, true), own: true,
    }];
  }
  // "Quote first please": the client wants your price before naming theirs; the budget stays open.
  if (QUOTE_FIRST_RE.test(s) && !findMoney(s).length) {
    return [{
      decision: 'budget', role: 'unclear', value: capitalise(cleanPhrase(s)), range, item: tokens(s).join(' '), relation: PROJECT_PRICE,
      reason: 'The client wants your quote first, so the budget stays open.', qid: qidFor('budget', true), own: true,
    }];
  }
  // "We don't need it", "needed at launch for sure": a yes or no about the item an item question names.
  if (bound && how !== 'lexical' && !(how === 'sole' && ctx.qs.length > 1) && isItemQuestion(bound.text)) {
    const t = s.trim();
    const no = NEED_NO_RE.test(t);
    if (no || NEED_YES_RE.test(t)) {
      const one = itemAnswer(bound, no, range, ctx);
      if (one) return [tentative(one)];
    }
  }

  // A pick by position among the options the sent question offered ("the second date", "pehla wala", "option 2").
  if (!findDates(s, ctx.now).length && !findMoney(s).length) {
    const ref = readDateReference(s);
    const withOpts = ref ? ctx.qs.map((q) => ({ q, opts: q.text ? questionOptions(q.text, ctx.now) : [] })).filter((x) => x.opts.length >= 2) : [];
    const src = withOpts.find((x) => x.q.id === bound?.id) ?? (how !== 'numbered' && withOpts.length === 1 ? withOpts[0] : undefined);
    const decisionOf = (x: { q: SentQ; opts: { iso?: string }[] }): DecisionKey => (x.opts.every((o) => o.iso) ? 'deadline' : (questionDecision(x.q, 'text') ?? 'features'));
    if (ref && !src && withOpts.length > 1 && how !== 'numbered' && (ref.by === 'order' || ref.by === 'time') && dateOptions(ctx.review, ctx.now).length < 2) {
      const cleaned = capitalise(cleanPhrase(s).replace(/[.!?]+$/g, ''));
      return [{
        decision: decisionOf(withOpts[0]!), role: 'unclear', value: cleaned, range, item: tokens(cleaned).join(' '), relation: INCLUDE, own: true,
        reason: `"${cleaned}" could point at the options of more than one question, so it is shown but not applied.`,
      }];
    }
    if (ref && src) {
      const dated = src.opts.every((o) => o.iso);
      const decision = decisionOf(src);
      const at = pickOption(ref, src.opts);
      const cleaned = capitalise(cleanPhrase(s).replace(/[.!?]+$/g, ''));
      if (!line.labelDecision || line.labelDecision === decision) {
        if (typeof at !== 'number' || decision === 'budget' || decision === 'exclusions' || (decision === 'deadline' && !dated)) {
          if (at !== null || ref.by !== 'words') {
            return [{
              decision, role: 'unclear', value: cleaned, range, item: decision === 'deadline' ? 'deadline' : tokens(cleaned).join(' '), relation: dated ? LAUNCH_DATE : INCLUDE,
              qid: src.q.id, reason: `"${cleaned}" points at one of the ${src.opts.length} options in "${src.q.text}", but not clearly which.`, own: true,
            }];
          }
        } else {
          const opt = src.opts[at]!;
          return [tentative({
            decision, role: 'value', value: opt.value, range, item: dated ? 'deadline' : tokens(opt.value).join(' '), relation: dated ? LAUNCH_DATE : INCLUDE,
            ...(opt.iso ? { scalar: opt.iso } : {}), qid: src.q.id, own: true,
            reason: `The client picks "${opt.value}" by position ("${cleaned}") among the options in "${src.q.text}".`,
          })];
        }
      }
    }
  }

  // A reply about speed in its own words is acceptance, whatever else is open.
  if (isSpeedRequirement(s) && (want === undefined || want === 'acceptance')) {
    const value = capitalise(cleanPhrase(s).replace(/[.!?]+$/g, ''));
    return [tentative({ decision: 'acceptance', role: 'value', value, range, item: tokens(value).join(' '), relation: INCLUDE, reason: 'The client states how fast the site must be.', qid: qidFor('acceptance', true), own: true })];
  }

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
  const hits = findMoney(s);
  const moneyHits = hits.filter((m) => !isRejectedScalar(s, m.start));
  if (hits.length && !moneyHits.length) return [];
  const bareMoneyCue = /[\s.,!:-]|(?:total|only|approx|about|around|budget|is|of|rs|inr|actually|make|it|it's|it’s|that's|that’s|now|then)\b/gi;
  const correctedMoney = lastCorrectedMoney(s, moneyHits);
  const candidateMoney = moneyHits.filter((m) => m.role === 'project_price' || m.role === 'unknown');
  const distinctMoney = new Set(candidateMoney.map((m) => moneyKey(m)));
  if (!correctedMoney && distinctMoney.size >= 2) {
    let rest = s;
    for (const mh of candidateMoney) rest = rest.replace(mh.text, ' ');
    const bareAlt = /^\s*$/.test(rest.replace(/\b(?:or|and|maybe|either)\b/gi, ' ').replace(bareMoneyCue, ''));
    const budgetContext = want === 'budget' || ctx.hintDecision === 'budget' || candidateMoney.some((m) => m.role === 'project_price');
    if (budgetContext || bareAlt) {
      return candidateMoney.map((m) => ({
        decision: 'budget' as const,
        role: 'unclear' as const,
        value: m.text,
        range,
        item: 'budget',
        relation: PROJECT_PRICE,
        reason: 'The reply gives conflicting values; ask the client which one is final.',
        qid: qidFor('budget', false),
        scalar: moneyKey(m),
      }));
    }
  }
  const money = correctedMoney ?? moneyHits.find((m) => m.role === 'project_price' || want === 'budget' || ctx.hintDecision === 'budget' || /^\s*$/.test(s.replace(m.text, '').replace(bareMoneyCue, '')));
  if (money && (money.role === 'project_price' || money.role === 'unknown')) {
    const rejected = moneyHits.length === 1 && REJECT_VALUE_RE.test(s);
    const hinglishCeiling = /\bse\s+(?:zyada|jyada|jada|zada|upar|oopar)\s+(?:nahi|nahin|nai|nhi|mat)\b/i.test(s);
    const approx = isApproximateMoney(s) || money.isRange;
    const budgetValue = hinglishCeiling
      ? `up to ${money.hasCurrency && currencyOf(money.text) !== 'INR' ? money.text : `₹${Math.round(money.amount).toLocaleString('en-IN')}`}`
      : money.text;
    const c: Cand = {
      decision: 'budget', role: rejected || approx ? 'unclear' : 'value', value: budgetValue, range, item: 'budget', relation: PROJECT_PRICE,
      reason: rejected
        ? `The client rejected or questioned ${money.text}, so it is shown as open.`
        : approx
          ? `"${budgetValue}" is a cap or a range, not a fixed budget.`
          : `The client states ${budgetValue} as the budget.`,
      qid: qidFor('budget', false), scalar: moneyKey({ amount: money.amount, text: budgetValue }),
    };
    return [tentative(c)];
  }

  // Dates
  const dates = findDates(s, ctx.now);
  const dateHits = dates.filter(hit => !isRejectedScalar(s, hit.start));
  if (dates.length && !dateHits.length) return [];
  const date = lastCorrectedDate(s, dateHits) ?? dateHits[0];
  if (date) {
    if (isHandoffClause(s) || (HANDOVER_RE.test(s) && !STRICT_LAUNCH_RE.test(s)) || /\b(?:photos?|images?|logos?|copy|content|text|footage|videos?)\b/i.test(s) && !LAUNCH_WORDS_RE.test(s)) {
      const photo = /\b(?:photos?|images?|pics?|pictures?|shots?|logos?|footage|videos?|brand|banners?)\b/i;
      const sent = sentenceRanges(ctx.text, line.bodyStart, line.end).find((x) => fr.start >= x.start && fr.start < x.end);
      const d: DecisionKey = qDecision === 'assets' || qDecision === 'content' ? qDecision
        : photo.test(s) || (sent ? photo.test(ctx.text.slice(sent.start, sent.end)) : false) ? 'assets' : 'content';
      return [tentative({ decision: d, role: 'value', value: valueFrom(fr), range, item: tokens(s).join(' '), relation: INCLUDE, reason: 'The client says when they will hand this over.', qid: qidFor(d, true) })];
    }
    if (want === 'deadline' || LAUNCH_WORDS_RE.test(s) || (ctx.hintDecision === 'deadline' && (CORRECTION_LEAD_RE.test(s) || tokens(s.replace(date.text, '')).length <= 3)) || tokens(s.replace(date.text, '')).length <= 1 || onlyAgreementWords(s.replace(date.text, ''))) {
      const rejected = findDates(s, ctx.now).length === 1 && REJECT_VALUE_RE.test(s);
      const firm = !rejected && date.certainDay && !date.isRange && !date.isRelativeOffset;
      const c: Cand = {
        decision: 'deadline', role: firm ? 'value' : 'unclear', value: firm ? `${date.text} (${date.iso})` : date.text, range, item: 'deadline', relation: LAUNCH_DATE,
        reason: rejected ? `The client rejected or questioned ${date.text}, so no deadline is confirmed.` : firm ? `The client gives ${date.text} as the launch date.` : `"${date.text}" is not one exact date.`, qid: qidFor('deadline', false), scalar: date.iso,
      };
      return [tentative(c)];
    }
  }
  const festivalDeadlineRe = new RegExp(`\\b(?<f1>${FESTIVAL_NAMES})\\s+(?<h>se\\s+(?:pehle|pahle|tak)|ke\\s+(?:pehle|pahle|aaspas))|\\b(?<e>before|by|ahead\\s+of|till|until)\\s+(?:the\\s+)?(?<f2>${FESTIVAL_NAMES})\\b`, 'i');
  const fest = !findLaterCue(s) ? festivalDeadlineRe.exec(s) : null;
  if (fest && (want === 'deadline' || LAUNCH_WORDS_RE.test(s) || /\b(?:se\s+(?:pehle|pahle|tak)|launch\s+karo|launch\s+karna|live\s+karo)\b/i.test(s))) {
    const rawName = (fest.groups!.f1 ?? fest.groups!.f2 ?? '').replace(/\s+/g, ' ').trim();
    const isBy = /\b(?:by|tak|till|until)\b/i.test(fest.groups!.h ?? fest.groups!.e ?? '');
    const val = `${isBy ? 'By' : 'Before'} ${capitalise(rawName)}`;
    return [{
      decision: 'deadline', role: 'unclear', value: val, range, item: 'deadline', relation: LAUNCH_DATE,
      reason: `"${val}" is tied to a named occasion, not one exact date.`, qid: qidFor('deadline', false), own: true,
    }];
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
  if (ex && exObj && !/^(?:now|yet|sure|really|exactly|today|that|this|it|so|much|problem|worries?|ned+ed|enuf|reqd|ness?ess?ary|enough|ok(?:ay)?|fine)$/i.test(exObj) && !/^(?:we|i|it|there|they|you|that|this)\b/i.test(exObj) && tokens(exObj).length > 0) {
    const value = capitalise(exObj);
    return [{
      decision: 'exclusions', role: 'remove', value, range, item: exObj, relation: { polarity: 'exclude', phase: 'current' },
      reason: ex.forLaunchOnly ? `The client leaves "${value}" out of the first version.` : `The client does not want "${value}".`, qid: qidFor('exclusions', true), forLaunchOnly: ex.forLaunchOnly,
    }];
  }

  // Later
  const later = findLaterCue(s);
  // "A recipe blog we could consider next year": a time word next to a feature is when the feature comes, not the launch.
  const itemLater = Boolean(later && later.timing && !later.conditional && !STRICT_LAUNCH_RE.test(s)
    && engineItems(s, ctx.now).some((i) => i.kind !== 'exclusion' && ['features', 'pages', 'integrations'].includes(i.decision)));
  if (later && !later.conditional && (!later.timing || itemLater)) {
    const around = itemAroundCue(s, later);
    const items = engineItems(around || s, ctx.now).filter((i) => i.kind !== 'exclusion');
    const eng = items[0];
    // "4. Not now" to "Do you want a wishlist?": the deferred thing is the item the question names, not the question.
    const asked = bound?.text ? engineItems(bound.text, ctx.now).filter((i) => i.kind !== 'exclusion') : [];
    const askedItem = asked.find((i) => ['features', 'pages', 'integrations'].includes(i.decision)) ?? asked[0];
    const aroundItem = around && !FILLER_ITEM_RE.test(cleanPhrase(around)) ? around : '';
    const item = capitalise(cleanPhrase(eng && aroundItem ? aroundItem : aroundItem || (askedItem ? askedItem.value : '')).replace(/^(?:a|an|the)\s+(?=\S)/i, ''));
    if (item && /[\p{L}]/u.test(item)) {
      const itemWords = item.toLowerCase().match(/[a-z]{3,}/g) ?? [];
      const existingOpen = liveFindings(ctx.review).find((f) => LIST_DECISIONS.has(f.decision) && f.kind !== 'exclusion'
        && (related({ item: tokens(item).join(' ') } as Cand, f)
          || (eng && eng.value.toLowerCase() === f.value.toLowerCase())
          || (itemWords.length > 0 && itemWords.every((w) => f.value.toLowerCase().includes(w)))));
      const d: DecisionKey = existingOpen?.decision
        ?? (eng && ['deliverable', 'pages', 'features', 'integrations'].includes(eng.decision) ? eng.decision : undefined)
        ?? (qDecision && ['deliverable', 'pages', 'features', 'integrations'].includes(qDecision) ? qDecision : 'features');
      const matchedQ = ctx.qs.find((q) => q.open && (q.decision === d || (!q.decision && q.text && inferDecision(q.text) === d))
        && (tokens(item).some((t) => q.text.toLowerCase().includes(t))
          || itemWords.some((t) => q.text.toLowerCase().includes(t))));
      const c: Cand = {
        decision: d, role: 'defer', value: item, range, item, relation: { polarity: 'include', phase: 'later' },
        reason: `The client moves "${item}" to a later phase.`, qid: qidFor(d, true) ?? matchedQ?.id, phaseLater: true, own: true,
      };
      return [tentative(c)];
    }
  }

  // A correction inside one answer can name the same service on both sides of the negation.
  const reversal = /[,–—]\s*(?:(?:actually|but|wait|sorry)\s*,?\s*)?(?:no|skip|remove|exclude|drop)\s+(.+)/i.exec(s);
  if (reversal && qDecision && overlapCount(tokens(s.slice(0, reversal.index)), tokens(reversal[1]!)) > 0) {
    return [{
      decision: qDecision, role: 'unclear', value: cleanPhrase(s), range, item: reversal[1]!, relation: INCLUDE,
      reason: 'The reply both names and rules out the same item. Ask the client which wording to keep.',
    }];
  }

  // Hinglish or English page counts ("pages 5 chahiye", "5 pages chahiye")
  if ((want === undefined || want === 'pages') && !/\d+\s*[-–—]\s*\d+|\d+\s+(?:or|ya)\s+\d+/i.test(s)) {
    const pm = /^(?:(?:[\p{L}]+\s+){0,3}?\b(?:pages?|screens?|sections?)\s*[:=-]?\s*(\d{1,2})\b|\b(\d{1,2})\s*(?:pages?|screens?|sections?)\b)(?:\s+(?:chahiye|chaiye|chahie|karo|kar\s+do|kardo|bana\s+do|banao|rakhna|rakho|hona|please|pls|only|hi|theek\s+hai|thik\s+hai|fine|ok|okay))*[\s.!]*$/iu.exec(s.trim());
    const n = pm ? Number(pm[1] ?? pm[2]) : 0;
    if (n >= 1 && n <= 99) {
      const val = `${n} ${n === 1 ? 'page' : 'pages'}`;
      return [tentative({
        decision: 'pages', role: 'value', value: val, range, item: val, relation: INCLUDE, own: true,
        reason: 'The client states the number of pages.', qid: qidFor('pages', true),
      })];
    }
  }

  // Generic: an item the client names, from the engine's own vocabulary
  const addCue = REQUEST_VERB_LEAD.test(s) || REQUEST_VERB_ANY.test(s);
  const items = engineItems(s, ctx.now).filter((i) => i.kind !== 'exclusion' && i.decision !== 'exclusions');
  if (ctx.prevFragDecision && !LIST_DECISIONS.has(ctx.prevFragDecision) && !items.length && /\b(?:it|that|this|they|them|one)\b/i.test(s)
    && /\b(?:already|pay|paid|have|use|own|know|prefer|like|because|since)\b/i.test(s)) {
    return [];
  }
  const hasHinglishWrapper = /\b(?:bhai|yaar|bro|sir|madam|chahiye|chaiye|chahie|lagao|laga\s+do|daal\s+do|dal\s+do|add\s+karo|kar\s+do|bana\s+do|zaroori|jaruri|hona|rakhna|bhej)\b/i.test(s);
  if (hasHinglishWrapper && items.length) {
    const out: Cand[] = [];
    const seenCanon = new Set<string>();
    for (const it of items) {
      if (it.decision === 'deadline' || it.decision === 'budget') continue;
      const ck = `${it.decision}|${it.value.toLowerCase()}`;
      if (seenCanon.has(ck)) continue;
      seenCanon.add(ck);
      out.push(tentative({
        decision: it.decision,
        role: 'value',
        value: it.value,
        range,
        item: it.value,
        relation: INCLUDE,
        own: true,
        reason: `The client asks for "${it.value}".`,
      }));
    }
    if (out.length) return out;
  }
  if (addCue && !(bound && how === 'numbered' && (!qDecision || LIST_DECISIONS.has(qDecision)))) {
    const pieces = splitList(fr);
    const out: Cand[] = [];
    for (const p of pieces) {
      const ei = engineItems(p.text, ctx.now)[0];
      const d: DecisionKey = ei && ei.decision !== 'exclusions' ? ei.decision : 'features';
      if (addObject(cleanPhrase(p.text)) === null) continue;
      const value = valueFrom(p, 9);
      if (!/[\p{L}]/u.test(value) || tokens(value).length === 0) continue;
      out.push(tentative({ decision: d, role: 'add', value, range: { start: p.start, end: p.end }, item: value, relation: INCLUDE, own: true, reason: `The client asks for "${value}", which the request did not mention.` }));
    }
    if (out.length) return out;
  }
  const d: DecisionKey | undefined = line.labelDecision ?? (bound ? qDecision : undefined) ?? items[0]?.decision;
  const itemTextOnly = items[0] ? tokens(s.slice(0, items[0].start) + ' ' + s.slice(items[0].end)).every((t) => VAGUE_WORDS.has(t) || t === 'only' || t === 'just' || t === 'strictly') : false;
  const useD = how === 'numbered' && qDecision && items[0] && items[0].decision !== qDecision && (coversMost(items[0], s) || itemTextOnly) ? items[0].decision : d;
  if (!useD || useD === 'deadline' || useD === 'budget') return [];
  if (!bound && !items.length && !line.labelDecision) return [];
  let value = valueFrom(fr);
  if (useD === 'platform' && items.length === 1 && items[0]!.decision === 'platform') {
    const aroundPlatform = `${s.slice(0, items[0]!.start)} ${s.slice(items[0]!.end)}`.trim();
    if (!aroundPlatform || !engineItems(aroundPlatform, ctx.now).length) {
      value = items[0]!.value;
    }
  }
  if (tokens(value).length === 0 && !items.length) return [];
  if (how === 'numbered' && bound && !fitsQuestion(qDecision, useD)) {
    // "1. WordPress" under "Do you have a domain?" while question 2 asks for the platform: a line that answers exactly
    // one other open question of its kind is filed there, and the card says which number it was written under.
    const others = ctx.qs.filter((x) => x !== bound && x.open && (x.decision === useD || (!x.decision && x.text && inferDecision(x.text) === useD)));
    if (others.length === 1) {
      const target = others[0]!;
      return [tentative({
        decision: useD, role: 'value', value, range, item: tokens(value).join(' '), relation: INCLUDE, qid: target.id,
        reason: `Written as answer ${line.number}, but it answers question ${ctx.qs.indexOf(target) + 1} ("${target.text}").`,
      })];
    }
    const alreadyConfirmed = items[0] && liveFindings(ctx.review, useD).some((f) => isConfirmedFinding(f) && related({ item: items[0]!.value } as Cand, f));
    if (alreadyConfirmed) {
      return [tentative({
        decision: useD, role: 'value', value, range, item: tokens(value).join(' '), relation: INCLUDE,
        reason: `The client restates ${META[useD].title.toLowerCase()}.`,
      })];
    }
    return [{
      decision: useD, role: 'unclear', origRole: 'add', value, range, item: tokens(value).join(' '), relation: INCLUDE, own: true,
      reason: `Answer ${line.number} names "${value}", which does not answer question ${line.number}. It is shown but not applied, and the question stays open.`,
    }];
  }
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

const GST_TAIL_RE = /(?:\s*\+\s*(?:\d+(?:\.\d+)?%\s*)?gst|\s+(?:plus|excl(?:uding|\.)?|incl(?:usive|\.)?(?:\s+of)?)\s+(?:\d+(?:\.\d+)?%\s*)?gst)$/i;

function moneyKey(hit: { amount: number; text: string }): string {
  const gstTail = GST_TAIL_RE.exec(hit.text.trim());
  const gstTag = !gstTail ? '' : /\bincl/i.test(gstTail[0]) ? ':incl-gst' : ':plus-gst';
  return `${currencyOf(hit.text)}:${hit.amount}${gstTag}`;
}

function sameScalar(f: Finding, c: Cand): boolean {
  if (!c.scalar) return false;
  if (c.decision === 'deadline') return f.value.includes(`(${c.scalar})`) || f.value.includes(c.scalar);
  const old = findMoney(f.value)[0];
  return Boolean(old && moneyKey(old) === c.scalar);
}

interface Resolved { kind: ChangeKind; supersedes: string[] }

const REMOVED_KIND_TO_DECISION: Partial<Record<import('./types').ChecklistKind, DecisionKey>> = {
  deliverable: 'deliverable',
  page: 'pages',
  feature: 'features',
  integration: 'integrations',
  exclusion: 'exclusions',
};

function isRemovedInDraft(f: Finding, draft?: Draft): boolean {
  if (!draft?.removedChecklist?.length) return false;
  const fNorm = f.value.replace(/^Not included:\s*/i, '').trim().toLowerCase();
  return draft.removedChecklist.some((r) => {
    if (REMOVED_KIND_TO_DECISION[r.kind] !== f.decision) return false;
    const tNorm = r.text.replace(/^Not included:\s*/i, '').trim().toLowerCase();
    const oNorm = r.original.replace(/^Not included:\s*/i, '').trim().toLowerCase();
    return tNorm === fNorm || oNorm === fNorm;
  });
}

function isZeroChange(c: Cand, field: DraftField | undefined, review: Review): boolean {
  if (!field || isAiOnlyGuess(field) || c.role === 'unclear' || c.role === 'defer') return false;
  const current = field.value?.trim();
  if (!current) return false;
  const settled = isHumanEdited(field) || decisionLabel(review, c.decision) === 'confirmed';
  if (!settled) return false;
  if (c.decision === 'budget') {
    const oldMoney = findMoney(current)[0];
    const newMoney = findMoney(c.value)[0];
    if (oldMoney && newMoney && moneyKey(oldMoney) === moneyKey(newMoney)) return true;
  }
  if (c.decision === 'deadline') {
    const oldIso = /\((\d{4}-\d{2}-\d{2})\)$/.exec(current)?.[1] ?? findDates(current, new Date())[0]?.iso;
    const newIso = c.scalar ?? /\((\d{4}-\d{2}-\d{2})\)$/.exec(c.value)?.[1];
    if (oldIso && newIso && oldIso === newIso) return true;
  }
  const normVal = (v: string) => v.replace(/[\s]+/g, ' ').replace(/[.!?]+$/g, '').trim().toLowerCase();
  if (normVal(current) === normVal(c.value)) return true;
  if (LIST_DECISIONS.has(c.decision)) {
    const parts = (v: string) => v.split(/;\s*/).map((p) => normVal(p)).filter(Boolean);
    const curParts = parts(current);
    const nextParts = parts(c.value);
    if (curParts.length > 0 && curParts.length === nextParts.length && nextParts.every((p) => curParts.includes(p))) return true;
  }
  return false;
}

function resolveKind(c: Cand, review: Review, draft?: Draft): Resolved {
  const mine = liveFindings(review, c.decision);
  const ids = (fs: Finding[]) => fs.map((f) => f.id);
  if (c.role === 'unclear') return { kind: 'unclear', supersedes: [] };
  if (c.role === 'remove') {
    const hit = liveFindings(review).filter((f) => f.decision !== 'exclusions' && !f.isExclusion && f.kind !== 'exclusion' && related(c, f)
      && !(c.forLaunchOnly && f.relation?.phase === 'later'));
    return { kind: 'removes', supersedes: ids(hit) };
  }
  if (c.role === 'defer') {
    const hit = liveFindings(review).filter((f) => LIST_DECISIONS.has(f.decision) && f.relation?.phase !== 'later' && related(c, f));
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
  const qText = c.qid ? (draft?.questions.find((q) => q.id === c.qid) ?? draft?.reserve?.find((q) => q.id === c.qid))?.text : undefined;
  const qQuotes = qText ? [...qText.matchAll(/["\u201c]([^"\u201d\n]{1,80})["\u201d]/g)].map((m) => m[1]!.trim().toLowerCase()) : [];
  const targetId = c.qid ? c.qid.replace(/^q-/, '') : '';
  const cToks = tokens(c.item);
  const unclearMatch = mine.filter((f) => {
    if (isConfirmedFinding(f)) return false;
    if (related(c, f)) return true;
    if (c.qid && f.id === targetId) return true;
    if (qQuotes.length && f.spans.some((sp) => qQuotes.includes(sp.text.trim().toLowerCase()))) return true;
    if (cToks.length > 0 && cToks.every((t) => findingTokens(f).includes(t))) return true;
    return false;
  });
  if (unclearMatch.length) return { kind: 'answers', supersedes: ids(unclearMatch) };
  const ct = tokens(c.item);
  const confirmedRel = rel.filter((f) => isConfirmedFinding(f) && !isRemovedInDraft(f, draft));
  // "No blog" in the request, "Actually add a blog too" in the reply: the client now wants what they ruled out, which is
  // a change of their earlier decision, never a restatement of it (critic audit C6).
  const reversed = liveFindings(review).filter((f) => isConfirmedFinding(f) && (f.isExclusion || f.kind === 'exclusion' || f.decision === 'exclusions') && related(c, f));
  if (reversed.length && c.relation.polarity !== 'exclude') return { kind: 'changes', supersedes: ids([...reversed, ...confirmedRel]) };
  if (!c.qid && c.role !== 'add' || c.role === 'add') {
    const all = liveFindings(review).filter((f) => isConfirmedFinding(f) && !isRemovedInDraft(f, draft) && related(c, f));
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
  const suffix = /#(\d+)$/.exec(ch.id)?.[1];
  const unclear = ch.kind === 'unclear';
  const exclusion = ch.kind === 'removes';
  return {
    id: `${doc}-${ch.decision}-${exclusion ? 'exclusion' : unclear ? 'hedge' : 'item'}-${start}${suffix ? `-${suffix}` : ''}`,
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
/* ------------------------------------------------------------------------------------------ letter picks */

/**
 * A letter the client picked under a sent question ("2B", "3) a", "Q1: C"), or the option text itself copied after
 * the question number ("2. Later, after launch"). Read against the replies the message actually showed
 * (draft.sentOptions). Older drafts can lack the standard option snapshot.
 */
interface Pick {
  q: SentQ;
  /** Question number in the sent message. */
  n: number;
  /** Option index; A is 0. */
  idx: number;
  option: string;
  start: number;
  end: number;
  /** The client wrote the option's words rather than its letter. */
  copied?: boolean;
  /** A letter without a number, read in the order the questions were sent ("A, C, B"). */
  inOrder?: boolean;
}

/** "... please", "... thanks", "... ji": a polite ending after an answer. */
const POLITE_END_RE = /[\s,.!]+(?:please|pls|plz|thanks?|thank\s+you|thx|ty|ji|sir|madam)[\s.!]*$/i;
/** "Yes to all", "yes for everything", "haan sab": yes to every question about one item. */
const YES_TO_ALL_RE = /^(?:(?:ok(?:ay)?|sure|haan|ji)[\s,!.]+)?(?:(?:yes|yeah|yep|haan|ok(?:ay)?)\s+(?:to|for)\s+(?:all|everything|all\s+of\s+(?:them|these|those)|every\s+(?:one|question))|all\s+yes|sab(?:\s+ke\s+liye)?\s+haan|haan\s+sab(?:\s+ke\s+liye)?(?:\s+(?:mein|me))?)[\s.!]*$/i;
/** "1A", "1 a", "1-A", "1) A", "1: A", "1(a)", "Q1 A", "#1 A". Not "10am" or "2 a.m.": a letter that runs into a word is no pick. */
const PICK_TOKEN_RE = /(?<![\p{L}\p{N}])(?:(?:q(?:uestion)?|no\.?|#)\s*)?(\d{1,2})(\s*[-–—.:)]?\s*)\(?([a-h])\)?(?![\p{L}\p{N}])(?!\.?\s?m\b)/giu;
/** Words that may sit around a list of picks without saying anything: "Answers: 1A 2C. Thanks!" */
const PICK_FILLER_RE = /\b(?:and|then|also|ok(?:ay)?|sure|yes|thanks?|thank\s+you|thx|ty|regards|cheers|done|here|you|go|answers?|options?|picks?|choices?|my|are|is|for|the|questions?|pls|please|hi|hello|hey|sir|madam|bhaiya|ji)\b/giu;
const PICK_SEPARATOR_RE = /[\s,;/&|.!?:()[\]\-–—+*]|\p{Extended_Pictographic}|️|‍/gu;

const onlyFiller = (s: string): boolean => s.replace(PICK_FILLER_RE, ' ').replace(PICK_SEPARATOR_RE, '') === '';

function pickOf(qs: SentQ[], sent: Record<string, string[]>, n: number, letter: string, start: number, end: number): Pick | null {
  const q = qs[n - 1];
  const opts = q ? sent[q.id] : undefined;
  const idx = letter.toUpperCase().charCodeAt(0) - 65;
  if (!q || !opts || idx < 0 || idx >= opts.length) return null;
  return { q, n, idx, option: opts[idx]!, start, end };
}

/**
 * The picks on one line. A line that holds only picks (and filler such as "Answers:" or "Thanks!") yields every pick
 * on it; any other line yields at most the pick it opens with, and a spaced pick there ("1. A website") counts only
 * when a separator follows the letter, so a reply that starts with the article "A" is read as words.
 */
const NEXT_NUMBER_MARKER_RE = /^(?:(?:q(?:uestion)?|no\.?|#)\s*)?(\d{1,2})(?:\s*[.):]|\s+[-–—](?=\s|$))/i;

const isAiOnlyGuess = (old: DraftField | undefined): boolean =>
  Boolean(old && old.decidedByAi && !old.manualAnswer && !old.customWording);

const isHumanEdited = (old: DraftField | undefined): boolean =>
  Boolean(old && !isAiOnlyGuess(old) && (old.edited || old.answeredInReview || old.manualAnswer || old.customWording));

const CORR_LETTER_FILLER_RE = /\b(?:actually|rather|instead|of|than|not|no|wait|sorry|oops|correction|make|it|that|i|mean|meant|option|choice|pick|use|go|with|for|please|pls|thanks?|ok(?:ay)?|sure|hmm+|well|and|but)\b|->|[().,;:!?\-–—]/gi;
const CORR_NEG_BEFORE_RE = /(?:not|no|rather\s+than|instead\s+of|scratch|drop|skip)\s+(?:option\s+)?$/i;

function readPicks(text: string, line: ReplyLine, qs: SentQ[], sent: Record<string, string[]>): { picks: Pick[]; pure: boolean; from: number } | null {
  // "Q1: B  Q2: C" parses "Q1:" as a chat name; a name that is only a question label is part of the picks.
  const prefix = text.slice(line.start, line.contentStart);
  const from = /^(?:q(?:uestion)?|no\.?|#)?\s*\d{1,2}\s*[:.)\-–—]?\s*$/i.test(prefix) ? line.start : line.contentStart;
  const to = line.end;
  const body = text.slice(from, to);
  const found = [...body.matchAll(PICK_TOKEN_RE)].map((m) => ({
    n: Number(m[1]), letter: m[3]!, glued: m[2] === '', start: from + m.index!, end: from + m.index! + m[0].length,
  }));
  if (found.length) {
    let rest = body;
    for (const t of [...found].reverse()) rest = `${rest.slice(0, t.start - from)} ${rest.slice(t.end - from)}`;
    if (onlyFiller(rest)) {
      const picks = found.map((t) => pickOf(qs, sent, t.n, t.letter, t.start, t.end)).filter((p): p is Pick => p !== null);
      return picks.length ? { picks, pure: true, from } : null;
    }
    if (found.length === 1) {
      const t = found[0]!;
      const p = pickOf(qs, sent, t.n, t.letter, t.start, t.end);
      const leadOk = t.start === from || onlyFiller(text.slice(from, t.start));
      const tailClean = text.slice(t.end, to).replace(/^[\s\-–—:.)]+/, '').replace(POLITE_END_RE, '').trim();
      if (p && leadOk && tailClean && sameReply(p.option, tailClean)) {
        return { picks: [{ ...p, end: to }], pure: true, from };
      }
    }
    const lead = text.slice(from, found[0]!.start);
    if (found[0]!.start === from || onlyFiller(lead)) {
      const collected: Pick[] = [];
      let prevEnd = from;
      for (const t of found) {
        if (collected.length > 0 && !onlyFiller(text.slice(prevEnd, t.start))) break;
        const okBoundary = t.glued || /^\s*(?:$|[,;/&|.!?:\-–—])/.test(text.slice(t.end, to));
        if (!okBoundary) break;
        const p = pickOf(qs, sent, t.n, t.letter, t.start, t.end);
        if (!p) break;
        collected.push(p);
        prevEnd = t.end;
      }
      if (collected.length) return { picks: collected, pure: false, from };
    }
  }
  // Self-corrected letter under a numbered question: "2) actually C not B", "2) not B, C", "2) B, actually C".
  if (line.number !== undefined) {
    const q = qs[line.number - 1];
    const opts = q ? sent[q.id] : undefined;
    if (q && opts) {
      const bodyAfterNum = text.slice(line.bodyStart, to).trim();
      const letters = [...bodyAfterNum.matchAll(/(?<![\p{L}\p{N}])\(?([a-h])\)?(?![\p{L}\p{N}'’])/giu)];
      if (letters.length >= 1 && letters.length <= 4) {
        let rem = bodyAfterNum;
        for (const lm of [...letters].reverse()) rem = `${rem.slice(0, lm.index)} ${rem.slice(lm.index! + lm[0].length)}`;
        if (!rem.replace(CORR_LETTER_FILLER_RE, '').trim()) {
          const nonNegated = letters.filter((lm) => !CORR_NEG_BEFORE_RE.test(bodyAfterNum.slice(0, lm.index)));
          const chosen = nonNegated[nonNegated.length - 1];
          if (chosen) {
            const p = pickOf(qs, sent, line.number, chosen[1]!, line.contentStart, to);
            if (p) return { picks: [p], pure: true, from };
          }
        }
      }
    }
  }
  // The option's own words: "2. Later, after launch", "B) WhatsApp, maps or a booking tool".
  // A polite ending is not part of the answer: "A custom build please", "WordPress thanks".
  const own = text.slice(line.bodyStart, to).replace(POLITE_END_RE, '');
  const letterLead = /^\(?([a-h])\)\s+(.+)$/i.exec(own.trim());
  const letterIdx = letterLead ? letterLead[1]!.toUpperCase().charCodeAt(0) - 65 : undefined;
  const ownText = letterLead ? letterLead[2]! : own;
  if (line.number !== undefined) {
    const q = qs[line.number - 1];
    const opts = q ? sent[q.id] : undefined;
    const idx = opts ? opts.findIndex((o, i) => (letterIdx === undefined || i === letterIdx) && sameReply(o, ownText)) : -1;
    if (q && opts && idx >= 0) return { picks: [{ q, n: line.number, idx, option: opts[idx]!, start: line.bodyStart, end: to, copied: true }], pure: true, from };
  } else {
    const hits = qs.flatMap((q, i) => (sent[q.id] ?? []).map((o, idx) => ({ q, n: i + 1, idx, o }))).filter((h) => (letterIdx === undefined || h.idx === letterIdx) && sameReply(h.o, ownText));
    if (hits.length === 1) {
      const h = hits[0]!;
      return { picks: [{ q: h.q, n: h.n, idx: h.idx, option: h.o, start: line.bodyStart, end: to, copied: true }], pure: true, from };
    }
  }
  // One question sent and a bare letter back: "B", "Option b".
  if (qs.length === 1 && line.number === undefined) {
    const m = /^(?:option\s+)?\(?([a-h])\)?(?![\p{L}\p{N}])/iu.exec(body);
    if (m && onlyFiller(body.slice(m[0].length)) && (m[1] === m[1]!.toUpperCase() || body.trim().length <= 2)) {
      const p = pickOf(qs, sent, 1, m[1]!, from, from + m[0].length);
      if (p) return { picks: [p], pure: true, from };
    }
  }
  return null;
}

/**
 * "A, C, B" (or one letter per line): letters without numbers, read in the order the questions were sent, but only
 * when the reply holds nothing else and has exactly one letter for every sent question that offered options. Any
 * other count could mean skipped questions, so nothing is guessed (list A3).
 */
function lettersInOrder(text: string, qs: SentQ[], sent: Record<string, string[]>): Map<number, { picks: Pick[]; pure: boolean }> | null {
  const withOpts = qs.map((q, i) => ({ q, n: i + 1 })).filter((x) => (sent[x.q.id]?.length ?? 0) >= 2);
  if (withOpts.length < 2) return null;
  const found: { lineStart: number; letter: string; start: number; end: number }[] = [];
  for (const line of parseLines(text)) {
    if (line.number !== undefined) return null;
    const from = line.contentStart;
    const body = text.slice(from, line.end);
    const letters = [...body.matchAll(/(?<![\p{L}\p{N}])\(?([a-h])\)?(?![\p{L}\p{N}'’])/giu)];
    let rest = body;
    for (const m of [...letters].reverse()) rest = `${rest.slice(0, m.index)} ${rest.slice(m.index! + m[0].length)}`;
    if (!onlyFiller(rest)) return null;
    for (const m of letters) found.push({ lineStart: line.start, letter: m[1]!, start: from + m.index!, end: from + m.index! + m[0].length });
  }
  if (found.length !== withOpts.length) return null;
  const out = new Map<number, { picks: Pick[]; pure: boolean }>();
  for (let i = 0; i < found.length; i++) {
    const t = found[i]!;
    const p = pickOf(qs, sent, withOpts[i]!.n, t.letter, t.start, t.end);
    if (!p) return null;
    const entry = out.get(t.lineStart) ?? { picks: [], pure: true };
    entry.picks.push({ ...p, inOrder: true });
    out.set(t.lineStart, entry);
  }
  return out;
}

/** Only lists of text survive: a stored session edited by hand cannot make the reader throw. */
function optionsForReply(draft: Draft, review: Review): Record<string, string[]> | undefined {
  const recorded = cleanSentOptions(draft.sentOptions) ?? {};
  // The interface drops a preset that asks for something the client ruled out ("No WordPress" removes "WordPress" and
  // re-letters the rest), so for a question whose presets touch an exclusion the letters the client saw are unknown:
  // read nothing rather than a preset the client never saw (review of be71375).
  const ruledOut = liveFindings(review)
    .filter((f) => isConfirmedFinding(f) && (f.isExclusion || f.kind === 'exclusion' || f.decision === 'exclusions'))
    .map((f) => tokens(f.value));
  // Preserve an explicit empty list, edited/custom choices and the original numbering.
  for (const id of draft.sentQuestionIds ?? []) {
    if (Object.hasOwn(draft.sentOptions ?? {}, id)) continue;
    const q = draft.questions.find(question => question.id === id);
    if (!q || q.added || q.edited || q.customOptions?.length) continue;
    const presets = presetReplies(q);
    if (presets.some((o) => ruledOut.some((ex) => overlapCount(tokens(o), ex) > 0))) continue;
    recorded[id] = presets;
  }
  return Object.keys(recorded).length ? recorded : undefined;
}

function cleanSentOptions(raw: unknown): Record<string, string[]> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, string[]> = {};
  for (const [id, list] of Object.entries(raw as Record<string, unknown>)) {
    if (Array.isArray(list)) out[id] = list.filter((o): o is string => typeof o === 'string' && o.trim() !== '');
  }
  return Object.keys(out).length ? out : undefined;
}

/** The item a sent question asks about ("You wrote "Maybe a blog"..." asks about the blog), with its decision. */
function askedItemOf(q: SentQ, ctx: Ctx, exclusionToo = false): { decision: DecisionKey; value: string } | null {
  if (!q.text) return null;
  const found = engineItems(q.text, ctx.now).filter((i) => exclusionToo || i.kind !== 'exclusion');
  const pick = (q.decision ? found.find((i) => i.decision === q.decision) : undefined)
    ?? found.find((i) => ['features', 'pages', 'integrations'].includes(i.decision))
    ?? found.find((i) => i.decision !== 'deliverable')
    ?? found[0];
  if (!pick) return null;
  const value = capitalise(cleanPhrase(pick.value).replace(/^(?:a|an|the)\s+(?=\S)/i, ''));
  if (!/[\p{L}]/u.test(value)) return null;
  const decision: DecisionKey = ['deliverable', 'pages', 'features', 'integrations'].includes(pick.decision) ? pick.decision : 'features';
  return { decision, value };
}

/** What one pick changes, as the client's own answer to that question would. Quotes are the client's words ("2B"). */
function pickCands(p: Pick, ctx: Ctx): Cand[] {
  const range: Range = { start: p.start, end: p.end };
  const letter = String.fromCharCode(65 + p.idx);
  const head = p.copied
    ? `The client answers question ${p.n} with option ${letter}: "${p.option}".`
    : p.inOrder
      ? `The client's letters follow the order of the questions; ${letter} for question ${p.n} is "${p.option}".`
      : `The client picks ${letter} for question ${p.n}: "${p.option}".`;
  const d = questionDecision(p.q, 'stored');
  const meaning = replyMeaning(p.option);
  const base = { range, qid: p.q.id, own: true };
  const unclear = (why: string): Cand[] => (d
    ? [{ ...base, decision: d, role: 'unclear', value: p.option, item: tokens(p.option).join(' '), relation: INCLUDE, reason: `${head} ${why}` }]
    : []);
  switch (meaning) {
    case 'launch':
    case 'later':
    case 'not-needed': {
      const it = askedItemOf(p.q, ctx);
      if (!it) return unclear('The question names no item, so it is shown but not applied.');
      if (meaning === 'not-needed') {
        return [{ ...base, decision: 'exclusions', role: 'remove', value: it.value, item: it.value, relation: { polarity: 'exclude', phase: 'current' }, reason: `${head} "${it.value}" is not needed, so it is ruled out.` }];
      }
      if (meaning === 'later') {
        return [{ ...base, decision: it.decision, role: 'defer', value: it.value, item: it.value, relation: { polarity: 'include', phase: 'later' }, reason: `${head} "${it.value}" moves to a later phase.`, phaseLater: true }];
      }
      return [{ ...base, decision: it.decision, role: 'value', value: it.value, item: it.value, relation: INCLUDE, reason: `${head} "${it.value}" is needed at launch.`, forLaunchOnly: false }];
    }
    case 'keep-out': {
      const it = askedItemOf(p.q, ctx, true);
      return it
        ? [{ ...base, decision: 'exclusions', role: 'remove', value: it.value, item: it.value, relation: { polarity: 'exclude', phase: 'current' }, reason: `${head} "${it.value}" stays out of scope.` }]
        : unclear('The question names no item, so it is shown but not applied.');
    }
    case 'need-it': return unclear('The client needs it after all; add it to the scope yourself if you agree.');
    case 'pending': return unclear('The client will send or decide this later, so the question stays open.');
    case 'delegate': return unclear('The client leaves this to you; confirm your choice with them.');
    case 'unsure': return unclear('The client is not sure yet, so the question stays open.');
    case 'no-fixed': return unclear(d === 'budget' ? 'No amount yet, so the budget stays open.' : 'No fixed date yet, so it stays open.');
    case 'alternatives': return unclear('The reply names alternatives, so ask which one.');
    default:
      if (!d) return [];
      return [{ ...base, decision: d, role: 'value', value: p.option, item: tokens(p.option).join(' '), relation: d === 'deadline' ? LAUNCH_DATE : d === 'budget' ? PROJECT_PRICE : INCLUDE, reason: head }];
  }
}

export function analyzeReply(conv: Conversation, review: Review, draft: Draft, replyText: string, opts: ReplyOptions = {}): ReplyAnalysis {
  const duplicate = conv.replies.find((r) => sameReplyText(r.text, replyText));
  if (duplicate) {
    return { replyIndex: duplicate.index, text: replyText, changes: [], unmatched: [], duplicateOf: duplicate.index, stillOpenQuestionIds: [] };
  }
  const replyIndex = conv.replies.length + 1;
  const doc = replyDocId(replyIndex);
  const now = opts.now ?? new Date();
  // Letter picks ("1A, 2C") are read against the options the message showed. A line that opens with a pick and goes
  // on in the client's own words ("3A 45k") is also read as "3. 45k"; the pick counts only when those words do not
  // answer the question themselves. Without picks, `reading` is the reply itself and nothing below changes.
  const pickLines = new Map<number, { picks: Pick[]; pure: boolean }>();
  const noticesBlanked = blankChatNotices(replyText);
  const emailBlanked = blankQuotedEmail(noticesBlanked);
  // Generated client replies carry a reference to the exact numbering and options last shared.
  // Blank only the metadata, preserving original reply text and all quote offsets.
  let scopeMismatch = false;
  const computedLiveSnap = buildSentSnapshot(draft);
  const isRound2Live = conv.replies.length > 0 && computedLiveSnap.sentQuestionIds.join(',') !== (draft.sentQuestionIds ?? []).join(',');
  const liveSnap = !draft.sentScopeId || isRound2Live ? computedLiveSnap : undefined;
  const validScopeIds = new Set(
    [draft.sentScopeId, ...(draft.previousSends ?? []).map((s) => s.sentScopeId), liveSnap?.sentScopeId]
      .filter((id): id is string => Boolean(id)),
  );
  const seenScopeIds: string[] = [];
  let reading = emailBlanked.replace(/\[Scope\s+(#[0-9a-f]{4})\]/gi, (tag, idRaw: string) => {
    seenScopeIds.push(idRaw.toUpperCase());
    return ' '.repeat(tag.length);
  });
  if (/\[Scope\s+#[^\]]+\]/i.test(reading)) scopeMismatch = true;
  if (seenScopeIds.length === 0) {
    reading = reading.replace(/(?<![\p{L}\p{N}])(?:Scope\s+)?(#[0-9a-f]{4})(?![\p{L}\p{N}])/giu, (full, idRaw: string) => {
      const up = idRaw.toUpperCase();
      if (!validScopeIds.has(up)) return full;
      seenScopeIds.push(up);
      return ' '.repeat(full.length);
    });
  }
  const uniqueMarkers = [...new Set(seenScopeIds)];
  if (uniqueMarkers.length > 1) scopeMismatch = true;
  const requestedScopeId = opts.scopeId?.toUpperCase() ?? uniqueMarkers[0];
  if (opts.scopeId && uniqueMarkers.length === 1 && uniqueMarkers[0] !== opts.scopeId.toUpperCase()) scopeMismatch = true;
  if (requestedScopeId && !validScopeIds.has(requestedScopeId)) scopeMismatch = true;
  const snap = liveSnap && requestedScopeId === liveSnap.sentScopeId ? liveSnap : snapshotOf(draft, requestedScopeId);
  if (seenScopeIds.length >= 1 && (snap.sentScopeId !== seenScopeIds[0] || !snap.sentOptions || !snap.sentQuestionIds)) {
    scopeMismatch = true;
  }
  const scopeDraft: Draft = { ...draft, ...snap };
  const initialQs = sentQuestions(scopeDraft, requestedScopeId);
  const legacyMatch = /^\s*Scope\s+(#[0-9a-f]{4})\s+confirmed:\s*Launch vs Phase 2 looks good\.?\s*$/i.exec(emailBlanked);
  if (legacyMatch) {
    const id = legacyMatch[1]!.toUpperCase();
    if (snap.sentScopeId !== id || !snap.sentQuestionIds || snap.sentQuestionIds.length > 0 || sentQuestionRows(scopeDraft).length > 0) {
      return {
        replyIndex, text: replyText, changes: [], scopeMismatch: true,
        unmatched: [spanOf(doc, replyText, { start: 0, end: replyText.length })],
        stillOpenQuestionIds: initialQs.filter(q => q.open).map(q => q.id),
      };
    }
    return { scopeConfirmation: id, scopeId: id, replyIndex, text: replyText, changes: [], unmatched: [], stillOpenQuestionIds: [] };
  }
  if (scopeMismatch) {
    return {
      replyIndex, text: replyText, changes: [], scopeMismatch,
      unmatched: [spanOf(doc, replyText, { start: 0, end: replyText.length })],
      stillOpenQuestionIds: initialQs.filter(q => q.open).map(q => q.id),
    };
  }
  if (seenScopeIds.length >= 1 && /^\s*Scope confirmed\.?\s*$/i.test(reading) && (snap.sentQuestionIds?.length ?? 0) === 0 && sentQuestionRows(scopeDraft).length === 0) {
    return { scopeConfirmation: seenScopeIds[0]!, scopeId: seenScopeIds[0]!, replyIndex, text: replyText, changes: [], unmatched: [], stillOpenQuestionIds: [] };
  }
  let qs = initialQs;
  let sentOptions = optionsForReply(scopeDraft, review);
  if (!requestedScopeId && !opts.scopeId && conv.replies.length > 0 && initialQs.some((q) => !q.open)) {
    const openSnap = buildSentSnapshot(draft);
    const openQs = sentQuestions({ ...draft, ...openSnap });
    const openOpts = optionsForReply({ ...draft, ...openSnap }, review) ?? {};
    if (openQs.length > 0) {
      const parsedLines = parseLines(reading);
      const numSet = new Set<number>();
      for (const ln of parsedLines) if (ln.number !== undefined) numSet.add(ln.number);
      const rawPicks = [...reading.matchAll(PICK_TOKEN_RE)].map((m) => ({ n: Number(m[1]), idx: m[3]!.toUpperCase().charCodeAt(0) - 65 }));
      for (const pk of rawPicks) numSet.add(pk.n);
      const nums = [...numSet];
      const hitsClosedSlot = nums.some((n) => n >= 1 && n <= initialQs.length && !initialQs[n - 1]!.open);
      const allFitOpen = nums.length > 0 && nums.every((n) => n >= 1 && n <= openQs.length);
      const allPicksValidInOpen = rawPicks.every((pk) => Boolean(openOpts[openQs[pk.n - 1]?.id ?? '']?.[pk.idx]));
      const explicitlyTargetsClosed = parsedLines.some((ln) => {
        if (ln.number === undefined || initialQs[ln.number - 1]?.open) return false;
        const closedDec = initialQs[ln.number - 1]?.decision;
        const body = reading.slice(ln.bodyStart, ln.end);
        const isOnlyPick = rawPicks.length > 0 && onlyFiller(body.replace(PICK_TOKEN_RE, ' '));
        if (isOnlyPick || !closedDec) return false;
        if (closedDec === 'deadline' && findDates(body, now).length > 0) return true;
        if (closedDec === 'budget' && findMoney(body).length > 0) return true;
        return inferDecision(body) === closedDec;
      });
      if (hitsClosedSlot && allFitOpen && allPicksValidInOpen && !explicitlyTargetsClosed) {
        qs = openQs;
        sentOptions = Object.keys(openOpts).length ? openOpts : sentOptions;
      }
    }
  }
  const inOrder = sentOptions ? lettersInOrder(reading, qs, sentOptions) : null;
  if (inOrder) for (const [start, found] of inOrder) pickLines.set(start, found);
  if (sentOptions && !inOrder) {
    for (const line of parseLines(reading)) {
      const found = readPicks(reading, line, qs, sentOptions);
      if (!found) continue;
      if (found.pure) {
        pickLines.set(line.start, found);
        continue;
      }
      const lastPick = found.picks[found.picks.length - 1]!;
      const afterLast = reading.slice(lastPick.end, line.end);
      const sepLen = /^[\s,;/&|]+/.exec(afterLast)?.[0].length ?? 0;
      const nextNumMatch = NEXT_NUMBER_MARKER_RE.exec(afterLast.slice(sepLen));
      const separateRemainder = found.picks.length > 1 || Boolean(nextNumMatch && Number(nextNumMatch[1]) !== lastPick.n);
      if (separateRemainder && lastPick.end + sepLen < line.end) {
        const blankStart = found.from;
        const nextStart = lastPick.end + sepLen;
        reading = reading.slice(0, blankStart) + ' '.repeat(nextStart - blankStart) + reading.slice(nextStart);
        const keyStart = blankStart === line.start ? nextStart : line.start;
        pickLines.set(keyStart, found);
      } else {
        const p = found.picks[0]!;
        const sepTail = /^\s*[-–—:]\s*/.exec(reading.slice(p.end))?.[0].length ?? 0;
        const repLen = p.end - p.start + sepTail;
        reading = reading.slice(0, p.start) + `${p.n}.`.padEnd(repLen, ' ') + reading.slice(p.end + sepTail);
        pickLines.set(line.start, found);
      }
    }
  }
  const ctx: Ctx = { text: reading, now, qs, review, draft };
  const changes: ReplyChange[] = [];
  const customAnswers: NonNullable<ReplyAnalysis['customAnswers']> = [];
  const unmatched: SourceSpan[] = [];
  const usedIds = new Set<string>();
  const pickFrags = new Set<Fragment>();
  const pickNum = new Map<Fragment, number>();
  let lastSingleDecision: DecisionKey | undefined;

  const lines = parseLines(reading);
  for (const line of lines) {
    const numbered = line.number !== undefined ? qs[line.number - 1] : undefined;
    const picked = pickLines.get(line.start);
    let lineCands: { cand: Cand; frag: Fragment }[] = [];
    const fragInfo: { frag: Fragment; cands: Cand[] }[] = [];
    const addPick = (p: Pick, first: boolean) => {
      const frag: Fragment = { start: p.start, end: p.end, text: replyText.slice(p.start, p.end) };
      pickFrags.add(frag);
      pickNum.set(frag, p.n);
      if (p.q.decision === null && p.q.text.trim()) {
        let caId = `${doc}:custom:${p.q.id}:${p.start}-${p.end}`;
        for (let n = 2; usedIds.has(caId); n++) caId = `${doc}:custom:${p.q.id}:${p.start}-${p.end}#${n}`;
        usedIds.add(caId);
        customAnswers.push({
          id: caId,
          questionId: p.q.id,
          text: p.q.text,
          answer: p.option,
          quote: spanOf(doc, replyText, frag),
        });
        return;
      }
      const cands = pickCands(p, ctx);
      if (first) {
        fragInfo.unshift({ frag, cands });
        lineCands.unshift(...cands.map((cand) => ({ cand, frag })));
      } else {
        fragInfo.push({ frag, cands });
        for (const cand of cands) lineCands.push({ cand, frag });
      }
      if (!cands.length) unmatched.push(spanOf(doc, replyText, frag));
    };
    if (picked?.pure) {
      for (const p of picked.picks) addPick(p, false);
    } else {
      const frags = line.bodyStart < line.end ? splitFragments(reading, line.bodyStart, line.end) : [];
      if (!frags.length && !picked) {
        unmatched.push(spanOf(doc, replyText, { start: line.start, end: line.end }));
        continue;
      }
      // A second line can qualify the first ("Yes to all" followed by "except the blog").
      const body = reading.slice(line.contentStart, line.end);
      const approval = body.trim().replace(POLITE_END_RE, '');
      const acknowledgement = /^(?:all|everything)(?:\s+is)?\s+(?:fine|good|okay|ok)[.!]*$/i.test(approval);
      if (lines.length === 1 && line.number === undefined && (acknowledgement || YES_TO_ALL_RE.test(approval))) {
        const whole: Fragment = { start: line.contentStart, end: line.end, text: body };
        for (const q of qs) {
          if (!q.open || !isItemQuestion(q.text)) continue;
          const cand = itemAnswer(q, false, whole, ctx);
          if (!cand) continue;
          if (acknowledgement) {
            cand.role = 'unclear';
            cand.reason = 'The client acknowledges the proposal. Check the scope and timing before applying it.';
          }
          lineCands.push({ cand, frag: whole });
        }
      }
      // "#2 and #3 yes, locked": one line, the same answer to each question it names.
      const many = lineCands.length ? null : readManyAnswers(reading.slice(line.contentStart, line.end));
      if (many && many.numbers.every((n) => n >= 1 && n <= qs.length)) {
        const whole: Fragment = { start: line.contentStart, end: line.end, text: reading.slice(line.contentStart, line.end) };
        const cands = many.numbers.map((n) => answerToQuestion(qs[n - 1]!, many.no, whole, ctx)).filter((c): c is Cand => c !== null);
        if (cands.length) lineCands = cands.map((cand) => ({ cand, frag: whole }));
      }
      if (!lineCands.length) {
        let prevFragDecision: DecisionKey | undefined;
        const numberedDec = numbered ? questionDecision(numbered, 'stored') : undefined;
        const sufficiencyDeclineRe = /^(?:(?:so|as|because|since)\s+)?[\p{L}\p{N}\s'-]{1,35}\b(?:is|are|'s)\s+(?:enough|enuf|sufficient|fine(?:\s+for\s+(?:us|me))?|ok(?:ay)?)\b[\s.!]*$/iu;
        for (const fr of frags) {
          const lineHasDecline =
            lineCands.some((lc) => lc.cand.role === 'remove') ||
            Boolean(picked?.picks.some((p) => ['not-needed', 'keep-out'].includes(replyMeaning(p.option))));
          if (lineHasDecline && sufficiencyDeclineRe.test(fr.text.trim()) && !/\b(?:add|include|widget|button|embed)\b/i.test(fr.text)) {
            continue;
          }
          ctx.hintDecision = prevFragDecision ?? (CORRECTION_LEAD_RE.test(fr.text) ? lastSingleDecision : undefined);
          ctx.prevFragDecision = prevFragDecision;
          const passNumbered = prevFragDecision && numberedDec && !fitsQuestion(numberedDec, prevFragDecision) ? undefined : numbered;
          const cands = readFragment(fr, line, passNumbered, ctx);
          ctx.hintDecision = undefined;
          ctx.prevFragDecision = undefined;
          if (!cands.length && /\bbudget\b/i.test(fr.text)) prevFragDecision = 'budget';
          else if (!cands.length && /\b(?:deadline|launch)\b/i.test(fr.text)) prevFragDecision = 'deadline';
          else if (cands.length) prevFragDecision = cands[0]!.decision;
          fragInfo.push({ frag: fr, cands });
          if (cands.length) { for (const cand of cands) { lineCands.push({ cand, frag: fr }); if (SINGLE_VALUED.includes(cand.decision)) lastSingleDecision = cand.decision; } continue; }
          if (/\bnot\s+ned+ed\b/i.test(fr.text)) {
            if (numbered) {
              const one = isItemQuestion(numbered.text) ? itemAnswer(numbered, true, fr, ctx) : answerToQuestion(numbered, true, fr, ctx);
              if (one) { lineCands.push({ cand: one, frag: fr }); continue; }
            }
          }
          unmatched.push(spanOf(doc, replyText, fr));
        }
      }
      if (picked) {
        for (const p of [...picked.picks].reverse()) {
          if (!lineCands.some((lc) => lc.cand.qid === p.q.id && lc.cand.role !== 'unclear')) addPick(p, true);
        }
      }
    }
    // Doubt is read per sentence, not per clause: "1. 15 January, I guess", "Budget could be 50k", "Add a blog if
    // time permits", "My brother says budget is 80k", "Don't want the gallery. Actually maybe keep it." (critic review).
    // A hedge in another clause of the sentence doubts this clause only when that clause answers nothing of its own:
    // "Keep it English only, Kannada maybe next Ugadi" keeps the English and doubts the Kannada.
    const sentences = sentenceRanges(reading, line.bodyStart, line.end);
    const carriesAnswer = (fi: { frag: Fragment; cands: Cand[] }): boolean => fi.cands.length > 0 && (
      fi.cands.some((c) => c.own || ['add', 'remove', 'defer'].includes(c.origRole ?? c.role))
      || engineItems(fi.frag.text, now).some((i) => i.kind !== 'exclusion') || findDates(fi.frag.text, now).length > 0 || findMoney(fi.frag.text).length > 0);
    for (const lc of lineCands) {
      if (lc.cand.role === 'unclear') continue;
      let si = sentences.findIndex((r) => lc.frag.start >= r.start && lc.frag.start < r.end);
      // A pick sits before the line's words ("2A maybe"), so the line's first sentence is the one that can doubt it.
      if (si < 0 && pickFrags.has(lc.frag) && sentences.length && (line.number === undefined || line.number === pickNum.get(lc.frag))) si = 0;
      let hedge: string | null = null;
      if (si >= 0 && lc.cand.role !== 'defer') {
        // A doubt elsewhere in the sentence about when ("phase 2, maybe next year") does not undo a deferral.
        const inSentence = fragInfo.filter((fi) => fi.frag.start >= sentences[si]!.start && fi.frag.start < sentences[si]!.end);
        const hedged = inSentence.filter((fi) => findHedge(fi.frag.text));
        if (hedged.length) {
          // A second amount or date for a single-valued decision is a rival answer, not a separate one: "40k, maybe 45k" doubts both.
          const rival = (fi: { cands: Cand[] }) => SINGLE_VALUED.includes(lc.cand.decision) && fi.cands.some((c) => c.decision === lc.cand.decision);
          const doubting = hedged.find((fi) => fi.frag === lc.frag || !carriesAnswer(fi) || rival(fi));
          if (doubting) hedge = findHedge(doubting.frag.text)!.text;
        } else {
          const h = findHedge(reading.slice(sentences[si]!.start, sentences[si]!.end).trim());
          if (h) hedge = h.text;
        }
      }
      let why = si >= 0 ? sentenceDoubt(reading, sentences, si, lc.cand, hedge) : null;
      // "Gift vouchers we can think about after Diwali": later, and only to be considered. Read in the clause itself:
      // "Need it live before 1 Feb, Hindi baad mein dekhenge" keeps the date (cross-model read-back, re-score).
      const consider = !why && lc.cand.role !== 'remove' ? CONSIDER_LATER_RE.exec(lc.frag.text) : null;
      if (consider) why = lc.cand.role === 'defer' ? `Only to be considered later ("${consider[0]}"), so it is shown as later but not confirmed.`
        : `Only being considered ("${consider[0]}"), so it is shown but not applied.`;
      // "Banner photos are shot, but the logo hasn't been sent yet", "Domain abhi tak book nahi hua": a status that is
      // still pending answers nothing yet. It doubts its own clause, and a clause of the same sentence about the same
      // decision; "Budget 50k, but the domain isn't booked yet" keeps the budget (cross-model read-back).
      if (!why && si >= 0 && !['remove', 'defer'].includes(lc.cand.role)) {
        const own = PENDING_RE.exec(lc.frag.text);
        const pendingFrag = own ? null : fragInfo.find((fi) => fi.frag !== lc.frag && fi.frag.start >= sentences[si]!.start && fi.frag.start < sentences[si]!.end
          && PENDING_RE.test(fi.frag.text) && (fi.cands.length === 0 || fi.cands.some((x) => x.decision === lc.cand.decision)));
        const p = own ?? (pendingFrag ? PENDING_RE.exec(pendingFrag.frag.text) : null);
        if (p) why = `Still pending ("${p[0]}"), so it is shown but not applied.`;
      }
      if (why) lc.cand = { ...lc.cand, origRole: lc.cand.role, role: 'unclear', reason: why };
    }
    // "budget is 40k. Actually make it 45k": a clause that opens by taking back the one before settles on the later amount.
    for (let j = 1; j < lineCands.length; j++) {
      const later = lineCands[j]!;
      if (later.cand.role === 'unclear' || !SINGLE_VALUED.includes(later.cand.decision) || !CORRECTION_LEAD_RE.test(later.frag.text)) continue;
      for (let i = 0; i < j; i++) {
        const earlier = lineCands[i]!;
        if (earlier.cand.decision === later.cand.decision && earlier.frag !== later.frag && earlier.cand.role !== 'unclear' && !(earlier.cand.scalar && later.cand.scalar && earlier.cand.scalar === later.cand.scalar)) {
          earlier.cand = { ...earlier.cand, origRole: earlier.cand.role, role: 'unclear', reason: "The client corrects this in the next words, so it is shown but not applied." };
        }
      }
    }
    // "Later, after launch please": two clauses that make the same change to the same item are one change, keeping all quoted spans.
    const seenChange = new Map<string, { cand: Cand }>();
    const deduped: typeof lineCands = [];
    for (const item of lineCands) {
      const key = `${item.cand.decision}|${item.cand.role}|${item.cand.qid ?? ''}|${item.cand.value.trim().toLowerCase()}`;
      const existing = seenChange.get(key);
      if (existing) {
        const extra = [item.cand.range, ...(item.cand.extraRanges ?? [])];
        existing.cand.extraRanges = [...(existing.cand.extraRanges ?? []), ...extra];
      } else {
        seenChange.set(key, item);
        deduped.push(item);
      }
    }
    lineCands = deduped;
    // One change per decision and quote; two readings of the same decision on one line merge into the first.
    for (const { cand } of lineCands) {
      if (!cand.qid && cand.role === 'value') {
        const same = qs.filter((x) => x.open && (x.text ? inferDecision(x.text) : undefined) === cand.decision || x.open && x.decision === cand.decision);
        if (same.length === 1) cand.qid = same[0]!.id;
        else if (same.length > 1) {
          const itemToks = tokens(cand.item);
          const matchingItem = itemToks.length
            ? same.filter((x) => itemToks.every((t) => tokens(x.text).includes(t)))
            : [];
          if (matchingItem.length === 1) cand.qid = matchingItem[0]!.id;
        }
      } else if (!cand.qid && (cand.role === 'add' || cand.role === 'remove' || cand.role === 'defer')) {
        const itemToks = tokens(cand.item);
        if (itemToks.length) {
          const matching = qs.filter((x) => x.open && (x.decision === cand.decision || cand.role === 'remove') && itemToks.every((t) => tokens(x.text).includes(t)));
          if (matching.length === 1) cand.qid = matching[0]!.id;
        }
      }
      const { kind, supersedes } = resolveKind(cand, review, draft);
      // The reply asks for something the request ruled out: say so, rather than "which the request did not mention".
      if (kind === 'changes' && cand.role === 'add' && supersedes.some((sid) => review.findings.some((f) => f.id === sid && (f.isExclusion || f.kind === 'exclusion' || f.decision === 'exclusions')))) {
        cand.reason = `The client now asks for "${cand.value}", which the request ruled out.`;
      }
      const relation = relationFor({ decision: cand.decision, kind: cand.role === 'remove' ? 'removes' : cand.role === 'defer' ? 'defers' : 'answers', after: { value: cand.value } } as ReplyChange);
      const quote = spanOf(doc, replyText, cand.range);
      const quotes = [quote];
      for (const r of cand.extraRanges ?? []) {
        if (!quotes.some((q) => q.start === r.start && q.end === r.end)) quotes.push(spanOf(doc, replyText, r));
      }
      let id = `${doc}:${cand.decision}:${cand.range.start}-${cand.range.end}`;
      for (let n = 2; usedIds.has(id); n++) id = `${doc}:${cand.decision}:${cand.range.start}-${cand.range.end}#${n}`;
      usedIds.add(id);
      const field = draft.fields.find((f) => f.key === cand.decision);
      const before = beforeOf(review, draft, cand.decision);
      let { kind: effKind, supersedes: effSupersedes } = { kind, supersedes };
      const afterValue = cand.value;
      let reason = cand.reason;
      if (effKind !== 'unclear' && effKind !== 'restates' && isZeroChange(cand, field, review)) {
        effKind = 'restates';
        effSupersedes = [];
        reason = 'The client restates what is already in the brief.';
      }
      const touches = Boolean(isHumanEdited(field) && (effKind !== 'defers' || defersTouchesField(field, afterValue)));
      const unclear = effKind === 'unclear';
      const after: ReplyChange['after'] = {
        value: afterValue,
        label: unclear ? 'unclear' : 'confirmed',
        ...(effKind === 'defers' || (unclear && cand.phaseLater) ? { phase: 'later' as const } : {}),
      };
      let change: ReplyChange = {
        id, decision: cand.decision, kind: effKind, before, after, quotes,
        ...(cand.qid ? { answersQuestionId: cand.qid } : {}), reason, touchesEditedField: touches,
        defaultAccept: !unclear && effKind !== 'restates', ...(effSupersedes.length ? { supersedes: effSupersedes } : {}),
      };
      // A confirmed change the engine would refuse (wrong role, missing payment evidence) is shown, not applied.
      if (!unclear && effKind !== 'restates' && hasInvalidConfirmedRelation(toFinding(doc, change, relation))) {
        change = { ...change, kind: 'unclear', after: { ...after, label: 'unclear' }, defaultAccept: false, supersedes: undefined, reason: `${reason} The role of this value is not clear enough to confirm.` };
        delete change.supersedes;
      }
      if (cand.qid && !change.answersQuestionId) change.answersQuestionId = cand.qid;
      changes.push(change);
    }
  }
  // Resolve cross-line self-corrections, identical scalar repeats, and same-reply contradictions cleanly.
  const scalarKeyOf = (ch: ReplyChange): string => {
    if (ch.decision === 'deadline') {
      const m = /\((\d{4}-\d{2}-\d{2})\)$/.exec(ch.after.value ?? '');
      return m ? `d:${m[1]}` : `d:${(ch.after.value ?? '').trim().toLowerCase()}`;
    }
    if (ch.decision === 'budget') {
      const hit = findMoney(ch.after.value ?? '')[0];
      return hit ? `m:${moneyKey(hit)}` : `m:${(ch.after.value ?? '').trim().toLowerCase()}`;
    }
    return '';
  };
  const demoteToUnclear = (ch: ReplyChange, reason: string) => {
    ch.kind = 'unclear';
    ch.after = { ...ch.after, label: 'unclear' };
    ch.defaultAccept = false;
    delete ch.supersedes;
    ch.reason = reason;
  };
  for (let j = 1; j < changes.length; j++) {
    const later = changes[j]!;
    if (later.kind === 'unclear' || later.kind === 'restates' || !SINGLE_VALUED.includes(later.decision)) continue;
    const quoteText = later.quotes[0]?.text ?? '';
    if (!CORRECTION_LEAD_RE.test(quoteText)) continue;
    for (let i = 0; i < j; i++) {
      const earlier = changes[i]!;
      if (earlier.decision === later.decision && earlier.kind !== 'unclear' && earlier.kind !== 'restates' && !(scalarKeyOf(earlier) && scalarKeyOf(earlier) === scalarKeyOf(later))) {
        demoteToUnclear(earlier, 'The client corrects this in the next words, so it is shown but not applied.');
      }
    }
  }
  const seenSingle = new Set<string>();
  for (const ch of changes) {
    if (ch.kind === 'unclear' || ch.kind === 'restates' || !SINGLE_VALUED.includes(ch.decision)) continue;
    const sk = scalarKeyOf(ch);
    if (!sk) continue;
    if (seenSingle.has(sk)) {
      ch.kind = 'restates';
      ch.defaultAccept = false;
      delete ch.supersedes;
      ch.reason = 'The client repeats the same value in this reply.';
    } else {
      seenSingle.add(sk);
    }
  }
  for (const d of SINGLE_VALUED) {
    const active = changes.filter((c) => c.decision === d && c.kind !== 'unclear' && c.kind !== 'restates');
    const keys = new Set(active.map(scalarKeyOf).filter(Boolean));
    if (keys.size >= 2) {
      for (const ch of active) {
        demoteToUnclear(ch, 'The reply gives conflicting values; ask the client which one is final.');
      }
    }
  }
  const removes = changes.filter((c) => c.kind === 'removes');
  const normItem = (s: string) => s.toLowerCase().replace(/\b(?:a|an|the|any|my|our|new)\b/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  for (const rem of removes) {
    // Compare only the new exclusion. The preview also contains previous exclusions.
    const existing = new Set((rem.before.value ?? '').split(';').map(normItem));
    const added = (rem.after.value ?? '').split(';').filter(part => !existing.has(normItem(part))).join('; ');
    const rTokens = tokens(added);
    const rNorm = normItem(added);
    if (!rTokens.length && !rNorm) continue;
    for (const ch of changes) {
      if (ch === rem || ch.kind === 'unclear' || ch.kind === 'restates' || ch.kind === 'removes' || ch.kind === 'defers' || SINGLE_VALUED.includes(ch.decision)) continue;
      const cNorm = normItem(ch.after.value ?? '');
      const cTokens = tokens(ch.after.value ?? '');
      const ov = overlapCount(cTokens, rTokens);
      const minLen = Math.min(cTokens.length, rTokens.length);
      const exactSameNounPhrase = Boolean(rNorm && cNorm && (rNorm === cNorm || rNorm.includes(cNorm) || cNorm.includes(rNorm)));
      if ((exactSameNounPhrase || (minLen > 0 && ov >= minLen && cNorm.split(/\s+/).length === rNorm.split(/\s+/).length && !/\b(?:form|page|screen|button|chat)\b/i.test(`${cNorm}|${rNorm}`))) && (ch.decision === rem.decision || rem.decision === 'exclusions')) {
        demoteToUnclear(ch, 'The reply both asks for and excludes this item; check which holds.');
        demoteToUnclear(rem, 'The reply both asks for and excludes this item; check which holds.');
      }
    }
  }

  // Merge existing exclusions into exclusion changes after same-reply contradiction checks so prior exclusions are preserved.
  const supersededIds = new Set(changes.filter((c) => c.kind !== 'unclear' && c.kind !== 'restates').flatMap((c) => c.supersedes ?? []));
  const supersededExclNorms = new Set(
    liveFindings(review, 'exclusions')
      .filter((f) => supersededIds.has(f.id))
      .map((f) => f.value.trim().toLowerCase()),
  );
  for (const ch of changes) {
    if (ch.decision !== 'exclusions' || ch.kind === 'unclear' || ch.kind === 'restates' || !ch.before.value?.trim()) continue;
    const beforeParts = ch.before.value.split(/;\s*/).map((p) => p.trim()).filter((p) => p && !supersededExclNorms.has(p.toLowerCase()));
    if (!beforeParts.length) continue;
    const beforeNorms = new Set(beforeParts.map((p) => p.toLowerCase()));
    const addedParts = (ch.after.value ?? '').split(/;\s*/).map((p) => p.trim()).filter((p) => p && !beforeNorms.has(p.toLowerCase()));
    if (addedParts.length === 0) {
      ch.kind = 'restates';
      ch.defaultAccept = false;
      delete ch.supersedes;
      ch.after = { ...ch.after, value: beforeParts.join('; ') };
      ch.reason = 'Already listed in Out of scope.';
    } else {
      ch.after = { ...ch.after, value: [...beforeParts, ...addedParts].join('; ') };
    }
  }

  if (emailBlanked !== noticesBlanked) {
    for (const ln of scanLineBounds(replyText)) {
      if (
        ln.bodyEnd > ln.start &&
        /[\p{L}\p{N}]/u.test(noticesBlanked.slice(ln.start, ln.bodyEnd)) &&
        !/\S/.test(emailBlanked.slice(ln.start, ln.bodyEnd))
      ) {
        unmatched.push(spanOf(doc, replyText, { start: ln.start, end: ln.bodyEnd }));
      }
    }
  }
  const answered = new Set([
    ...changes.filter((c) => c.kind !== 'unclear' && c.answersQuestionId).map((c) => c.answersQuestionId!),
    ...customAnswers.map((ca) => ca.questionId),
  ]);
  const stillOpenQuestionIds = initialQs.filter((q) => q.open && !answered.has(q.id)).map((q) => q.id);
  return {
    ...(snap.sentScopeId ? { scopeId: snap.sentScopeId } : {}),
    ...(customAnswers.length ? { customAnswers } : {}),
    replyIndex,
    text: replyText,
    changes,
    unmatched,
    stillOpenQuestionIds,
  };
}

/** The relation a change's finding carries, derived from the change alone so a saved merge replays identically. */
function relationFor(ch: ReplyChange): FindingRelation {
  if (ch.decision === 'deadline') return LAUNCH_DATE;
  if (ch.decision === 'budget') return PROJECT_PRICE;
  if (ch.kind === 'removes') return { polarity: 'exclude', phase: 'current' };
  if (ch.kind === 'unclear' && ch.after.phase === 'later') return { polarity: 'include', phase: 'later' };
  const value = ch.after.value ?? '';
  const paymentFeature = ch.decision === 'features' && /\b(?:payments?|checkout|gateway|upi|cards?)\b/i.test(value);
  const onlinePaymentPick = ch.decision === 'integrations' && sameReply(value, 'Online payments');
  const evidence = paymentFeature || onlinePaymentPick ? { userPaymentEvidence: true } : {};
  if (ch.kind === 'defers') return { polarity: 'include', phase: 'later', ...evidence };
  return { ...INCLUDE, ...evidence };
}

/* ----------------------------------------------------------------------------------------- apply */

function defersTouchesField(field: DraftField | undefined, value: string | null): boolean {
  if (!field?.value || !value) return false;
  const vNorm = value.trim().toLowerCase();
  if (!vNorm) return false;
  const fTokens = tokens(field.value);
  const vTokens = tokens(value);
  return field.value.toLowerCase().includes(vNorm) || (vTokens.length > 0 && overlapCount(fTokens, vTokens) >= vTokens.length);
}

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
  if (analysis.scopeMismatch || analysis.duplicateOf !== undefined || !analysis.text.trim()) return { conversation: conv, review, draft };
  if (conv.replies.some((r) => r.index === analysis.replyIndex || sameReplyText(r.text, analysis.text))) return { conversation: conv, review, draft };
  const computedLiveSnap = buildSentSnapshot(draft);
  const isRound2Live = conv.replies.length > 0 && computedLiveSnap.sentQuestionIds.join(',') !== (draft.sentQuestionIds ?? []).join(',');
  const liveSnap = !draft.sentScopeId || isRound2Live ? computedLiveSnap : undefined;
  const validScopeIds = new Set(
    [draft.sentScopeId, ...(draft.previousSends ?? []).map((s) => s.sentScopeId), liveSnap?.sentScopeId]
      .filter((id): id is string => Boolean(id)),
  );
  if (analysis.scopeConfirmation && (draft.sentScopeId ?? liveSnap?.sentScopeId) !== analysis.scopeConfirmation) {
    return { conversation: conv, review, draft };
  }
  const markerIds = [...analysis.text.matchAll(/\[Scope\s+(#[0-9a-f]{4})\]/gi)].map((m) => m[1]!.toUpperCase());
  if (markerIds.some((id) => !validScopeIds.has(id))) return { conversation: conv, review, draft };
  if (analysis.scopeId && !validScopeIds.has(analysis.scopeId)) return { conversation: conv, review, draft };
  const doc = replyDocId(analysis.replyIndex);
  const reply: ReplyDoc = { index: analysis.replyIndex, text: analysis.text };
  const conversation: Conversation = { ...conv, replies: [...conv.replies, reply] };
  const wanted = new Set(accepted);
  const taken = analysis.changes.filter((c) => {
    if (!wanted.has(c.id) || c.quotes.length === 0) return false;
    if (!c.quotes.every((q) => q.doc === doc && analysis.text.slice(q.start, q.end) === q.text)) return false;
    const old = draft.fields.find((x) => x.key === c.decision);
    const touched = Boolean(isHumanEdited(old) && (c.kind !== 'defers' || defersTouchesField(old, c.after.value)));
    if (touched && (choices[c.id] ?? 'keep-mine') === 'keep-mine') return false;
    return true;
  });
  const takenCustom = (analysis.customAnswers ?? []).filter(
    (ca) => wanted.has(ca.id) && ca.quote.doc === doc && analysis.text.slice(ca.quote.start, ca.quote.end) === ca.quote.text,
  );

  const created: Finding[] = [];
  const supersede = new Map<string, string>();
  const applied: { change: ReplyChange; finding: Finding | null }[] = [];
  for (const ch of taken) {
    if (ch.kind === 'restates') { applied.push({ change: ch, finding: null }); continue; }
    let findingChange = ch;
    if (ch.decision === 'exclusions' && ch.kind === 'removes' && ch.before.value?.trim() && ch.after.value) {
      const beforeNorms = new Set(ch.before.value.split(/;\s*/).map((p) => p.trim().toLowerCase()).filter(Boolean));
      const added = ch.after.value.split(/;\s*/).map((p) => p.trim()).filter((p) => p && !beforeNorms.has(p.toLowerCase()));
      if (added.length > 0) {
        findingChange = { ...ch, after: { ...ch.after, value: added.join('; ') } };
      }
    }
    const finding = toFinding(doc, findingChange, relationFor(findingChange));
    if (created.some((f) => f.id === finding.id)) continue;
    created.push(finding);
    applied.push({ change: ch, finding });
    if (ch.kind !== 'unclear') for (const id of ch.supersedes ?? []) if (!supersede.has(id)) supersede.set(id, finding.id);
  }
  const base = review.findings.filter((f) => f.kind !== 'missing').map((f) => (supersede.has(f.id) && !f.supersededBy ? { ...f, supersededBy: supersede.get(f.id)! } : f));
  const findings = created.length ? checkReplyDependencies(review, draft, [...base, ...created]) : base;
  const merged = buildReview(review.request, findings, review.speakers, review.clauses, review.clauseContexts, conversation.replies);
  const KEY_FOR_REMOVED_KIND: Partial<Record<import('./types').ChecklistKind, DecisionKey>> = {
    deliverable: 'deliverable',
    page: 'pages',
    feature: 'features',
    integration: 'integrations',
    exclusion: 'exclusions',
  };
  let draftForRebase = draft;
  if (draft.removedChecklist?.length) {
    const reactivatedNorms = new Set<string>();
    const replacedDecisionKeys = new Set<DecisionKey>();
    for (const { change, finding } of applied) {
      if (!finding || change.kind === 'unclear') continue;
      const old = draft.fields.find((x) => x.key === change.decision);
      const replaceField =
        (isHumanEdited(old) && (choices[change.id] ?? 'keep-mine') === 'use-client') ||
        (isAiOnlyGuess(old) && (change.kind !== 'defers' || defersTouchesField(old, change.after.value)));
      if (replaceField) {
        replacedDecisionKeys.add(change.decision);
      }
      if (change.kind !== 'removes') {
        for (const p of (change.after.value ?? '').split(/;\s*/).map((s) => s.trim().toLowerCase()).filter(Boolean)) {
          reactivatedNorms.add(`${change.decision}|${p}`);
        }
      }
    }
    const nextRemoved = draft.removedChecklist.filter((r) => {
      const k = KEY_FOR_REMOVED_KIND[r.kind];
      if (!k) return true;
      if (replacedDecisionKeys.has(k)) return false;
      const tNorm = r.text.replace(/^Not included:\s*/i, '').trim().toLowerCase();
      const oNorm = r.original.replace(/^Not included:\s*/i, '').trim().toLowerCase();
      return !reactivatedNorms.has(`${k}|${tNorm}`) && !reactivatedNorms.has(`${k}|${oNorm}`);
    });
    if (nextRemoved.length !== draft.removedChecklist.length) {
      draftForRebase = { ...draft, removedChecklist: nextRemoved.length ? nextRemoved : undefined };
    }
  }
  let next = rebaseDraft(draftForRebase, merged);

  // Edited fields keep the person's wording unless they chose the client's.
  const replacedKeys = new Set<DecisionKey>();
  const settledWas = (f: DraftField | undefined) => Boolean(f?.value?.trim() && !NON_COMMITTING_ANSWER_RE.test(f.value.trim()));
  const fields = next.fields.map((f) => {
    const old = draft.fields.find((x) => x.key === f.key);
    let out = f;
    for (const { change, finding } of applied) {
      if (change.decision !== f.key || !finding || change.kind === 'unclear') continue;
      const replaceField =
        (isHumanEdited(old) && (choices[change.id] ?? 'keep-mine') === 'use-client') ||
        (isAiOnlyGuess(old) && (change.kind !== 'defers' || defersTouchesField(old, change.after.value)));
      if (replaceField) {
        replacedKeys.add(f.key);
        const briefEntry = merged.brief.find((b) => b.key === f.key);
        let brief = briefEntry ? briefEntry.value : (change.kind === 'defers' ? null : change.after.value);
        if (f.key === 'exclusions' && isHumanEdited(old) && old?.value?.trim()) {
          const oldParts = old.value.split(/;\s*/).map((p) => p.trim()).filter(Boolean);
          const briefParts = (brief ?? '').split(/;\s*/).map((p) => p.trim()).filter(Boolean);
          const seen = new Set(oldParts.map((p) => p.toLowerCase()));
          const mergedEx = [...oldParts, ...briefParts.filter((p) => !seen.has(p.toLowerCase()))];
          brief = mergedEx.length ? mergedEx.join('; ') : brief;
        }
        out = {
          key: f.key,
          title: f.title,
          value: brief,
          original: f.original,
          edited: false,
          ...(old?.previousValues?.length ? { previousValues: old.previousValues } : {}),
        };
      }
    }
    if (old && settledWas(old) && out.value !== old.value) {
      out = { ...out, previousValues: pushFieldHistory(old) };
    }
    return out;
  });
  const checklist = replacedKeys.size > 0
    ? next.checklist.filter((c) => {
        for (const k of replacedKeys) {
          if (c.id.startsWith('field-' + k + '-')) return false;
        }
        return true;
      })
    : next.checklist;
  // Questions the reply answered leave the message; a person-written one is switched off, not deleted.
  const answeredIds = new Set([
    ...applied.filter((a) => a.change.kind !== 'unclear' && a.change.answersQuestionId).map((a) => a.change.answersQuestionId!),
    ...takenCustom.map((ca) => ca.questionId),
  ]);
  const questions = next.questions.map((q) => (answeredIds.has(q.id) && q.added ? { ...q, included: false } : q));
  // Only a grounded, accepted reply can close a sent question: one that answers it by number, or one that settles its
  // decision so the question leaves the message ("We need it live by 20 January."), the same rule as the on-screen
  // Answered tag. Edits or removal alone are inconclusive.
  const settled = new Set(applied
    .filter((a) => a.change.kind !== 'unclear' && a.change.kind !== 'restates' && a.change.kind !== 'defers')
    .map((a) => a.change.decision));
  const stillAsked = new Set(questions.filter((q) => q.included && q.text.trim()).map((q) => q.id));
  const before = new Map(draft.questions.map((q) => [q.id, q]));
  const closes = (id: string) => {
    if (answeredIds.has(id)) return true;
    const q = before.get(id);
    return Boolean(q && q.included && q.decision !== null && settled.has(q.decision) && !stillAsked.has(id));
  };
  const sentQuestions = next.sentQuestions?.map(q => closes(q.id) ? { ...q, answered: true } : q);
  let nextQuestionAnswers = next.questionAnswers ? { ...next.questionAnswers } : undefined;
  if (takenCustom.length) {
    nextQuestionAnswers = nextQuestionAnswers ?? {};
    const scopeRef = analysis.scopeId ?? markerIds[0] ?? draft.sentScopeId;
    for (const ca of takenCustom) {
      nextQuestionAnswers[ca.questionId] = {
        text: ca.text,
        answer: ca.answer,
        key: null,
        by: 'client',
        quote: ca.quote,
        ...(scopeRef ? { scopeId: scopeRef } : {}),
      };
    }
  }
  const confirmedScope = analysis.scopeConfirmation
    ? { scopeId: analysis.scopeConfirmation, replyIndex: analysis.replyIndex }
    : next.confirmedScope;
  next = syncTitle({
    ...next,
    fields,
    checklist,
    questions,
    sentQuestions,
    ...(nextQuestionAnswers ? { questionAnswers: nextQuestionAnswers } : {}),
    ...(confirmedScope ? { confirmedScope } : {}),
  });
  return { conversation, review: merged, draft: next };
}
