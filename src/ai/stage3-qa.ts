/**
 * Stage 3: Unanswerable-Aware Exact-Span Extractor
 * (`onnx-community/roberta-base-squad2-ONNX`, q8, 125.3 MB).
 *
 * Evidence-locality and precision rules:
 *   - Restricted strictly to Missing `budget` and `deadline` slots.
 *   - Whole-document clause-selected bounded windows (<= 1,200 chars) anchored on
 *     relevant non-protected clauses across the full brief, plus a mandatory
 *     final-window tail fallback so late budgets/deadlines past 7,500 chars are
 *     never silently dropped.
 *   - Strict window-local offset mapping: matches are searched ONLY inside the
 *     selected window, never across the whole request, preventing an answer in
 *     one window from binding to an identical string in an unrelated earlier clause.
 *   - Ambiguous duplicate occurrences inside the same window are rejected cleanly
 *     (`ambiguous_duplicate_in_window`) rather than guessed.
 *   - Rejects spans inside Stage 0 context/tentative/exclusion clauses, speaker
 *     prefixes, overlapping existing findings, third-person supply/handoff clauses
 *     for `deadline`, and turnover/revenue/sales/rent/salary/installment clauses
 *     for `budget`.
 */
import {
  AutoModelForQuestionAnswering,
  AutoTokenizer,
  type PreTrainedModel,
  type PreTrainedTokenizer,
} from '@huggingface/transformers';
import type { ClauseReading, DecisionKey, Review, SourceSpan } from '../engine/types';
import { QA_SLOT_PROMPTS, type QaSlotPrompt } from './anchors';
import type { NeuralConfig, NeuralProgressEvent, NeuralSpanExtraction } from './types';

export interface QaWindow {
  start: number;
  end: number;
  text: string;
}

export interface WindowSpanMatch {
  span: SourceSpan | null;
  rejectionReason?: string;
}

export interface LocateSpanOptions {
  speakers?: SourceSpan[];
  decision?: DecisionKey;
}

export interface Stage3Output {
  extractions: NeuralSpanExtraction[];
  diagnostics: {
    decision: DecisionKey;
    rawAnswer: string;
    bestLogit: number;
    nullLogit: number;
    nullMargin: number;
    score: number;
    accepted: boolean;
    windowStart?: number;
    windowEnd?: number;
    rejectionReason?: string;
  }[];
  elapsedMs: number;
}

interface ProgressPayload {
  file?: string;
  status?: string;
  progress?: number;
  loaded?: number;
  total?: number;
}

const MAX_ANSWER_TOKENS = 18;
const QA_CHUNK_CHARS = 1200;
const QA_MAX_ANCHOR_WINDOWS = 6;
const QA_ANCHOR_LEAD_CHARS = 300;
const AMBIGUITY_MAX_BEST_DIST = 25;
const AMBIGUITY_MIN_MARGIN = 80;
const OPPOSING_ROLE_MAX_BEST_DIST = 12;
const OPPOSING_ROLE_MIN_MARGIN = 100;
const ALLOWED_QA_DECISIONS = new Set<DecisionKey>(['budget', 'deadline']);
const ALNUM_RE = /[a-zA-Z0-9]/;

/** Detects a third-person content/asset handoff date rather than a project launch deadline. */
const SUPPLY_HANDOFF_CLAUSE_RE =
  /\b(?:(?:will|['’]ll)\s+(?:send|share|provide|give|supply|write|upload|hand\s+over|have\s+(?:it|them)\s+ready)|(?:send(?:s|ing)?|shar(?:es?|ing)|provid(?:es?|ing)|suppl(?:y|ies|ying)|giv(?:es?|ing)|upload(?:s|ing)?|hand(?:s|ing)?\s+over)\s+(?:us\s+|over\s+)?(?:the\s+|all\s+|our\s+|their\s+|raw\s+|final\s+|product\s+|brand\s+)?(?:photos?|photographs?|images?|pictures?|pics|logo(?:s)?|text|copy|script(?:s)?|content|files?|assets?|artwork|tables?|bios?|descriptions?|brand(?:ing)?|media|jingle|audio|footage)|deliver(?:s|ing)?\s+(?:us\s+|over\s+)?(?:the\s+|all\s+|raw\s+)?(?:photos?|photographs?|images?|pictures?|logo(?:s)?|text|copy|script(?:s)?|assets?|artwork|tables?|bios?)|(?:photographer|copywriter|writer|illustrator|videographer|translator|editor|printer|supplier|vendor|accountant|marketing\s+team|content\s+team|brand\s+agency|client\s+team)\b.{0,45}\b(?:suppl(?:y|ies|ying)|send(?:s|ing)?|provid(?:es?|ing)|shar(?:es?|ing)|deliver(?:s|ing)?|hand(?:s|ing)?\s+over|ready|due)|(?:the\s+)?(?:photos?|photographs?|images?|logo(?:s)?|copy|script|assets?|raw\s+files?|artwork|content)\s+(?:are|is|will\s+be)\s+(?:due|ready|sent|supplied|provided|delivered))\b/i;

const LAUNCH_DEADLINE_CUE_RE =
  /\b(?:launch(?:es|ing|ed)?|go[- ]?live|live\s+(?:by|before|on)|publish(?:ed|ing)?|release(?:d|s)?|ship(?:ping|ped)?|deliver(?:ed|y)?\s+(?:the\s+)?(?:final|project|site|website|app|video|deck|file|product|portal|deliverable)|final\s+(?:version|build|site|website|app|logo|brochure|video|deck|product|deliverable)\s+(?:delivered|ready|due)|final\s+deliverable|complete(?:d)?\s+(?:by|before|within)|deadline|target\s+date)\b/i;

/** Commercial non-project monetary labels and roles (never valid project budget caps). */
const NON_PROJECT_LABEL_RE =
  /^\s*(?:turnover|revenue|sales|rent|salar(?:y|ies)|income|profit|expenses?|overhead|payroll|valuation|funding)\s*:/i;

const NON_PROJECT_MONEY_RE =
  /\b(?:turnover|revenue|annual\s+sales|monthly\s+sales|store\s+sales|gross\s+sales|net\s+sales|sales\s*(?::|\b(?:are|were|is|of|hit|reached|figure))|rent(?:al)?\s*(?::|\b(?:is|costs?|of|per))|monthly\s+rent|office\s+rent|shop\s+rent|salar(?:y|ies)|payroll|wages|operating\s+costs?|overhead|profit|valuation|monthly\s+(?:ad\s+spend|expenses?|burn)|ad\s+spend)\b/i;

const INSTALLMENT_CLAUSE_RE =
  /\b(?:half\s+(?:on|at|upon)\s+(?:signing|start|delivery|launch|completion)|upfront|on\s+signing|upon\s+signing|at\s+signing|instal+ments?|advance\s+(?:payment|deposit)|deposit\s+(?:of|on|upon)|milestone\s+payments?|payment\s+terms?|payable\s+(?:monthly|quarterly|in\s+instal+ments?)|payment\s+(?:shall\s+be\s+made|will\s+be\s+made|is\s+due)\s+(?:monthly|quarterly|on\s+signing|upon\s+signing)|quarterly\s+(?:invoices?|payments?|billing)|split\s+payment|\d{1,2}\s*%\s*(?:now|upfront|on\s+signing|upon\s+signing|deposit|advance))\b/i;

const PAYMENT_TERMS_LABEL_RE =
  /^\s*(?:payment|payments|billing|invoicing|deposit|advance|instal+ments?|payment\s+terms?)\s*:/i;

const NON_PROJECT_BUDGET_PHRASE_RE = /\b(?:rent|salary|ad\s+spend|marketing|operating)\s+budget\b/i;

const PROJECT_BUDGET_CUE_RE =
  /\b(?:budget|cost\s+limit|price\s+cap|budget\s+cap|pocket\s+limit|max(?:imum)?\s+(?:budget|spend|price|cost|fee)|total\s+(?:budget|cost|price|fee)|project\s+(?:budget|cost|price|fee)|can\s+afford|willing\s+to\s+spend)\b/i;

/** Slot relevance cues used by `selectQaWindows` across the full request. */
const BUDGET_AMOUNT_RE =
  /(?:[₹$€£]\s*\d|\b(?:rs\.?|inr|usd|eur|gbp|rupees?|dollars?|euros?|pounds?)\s*\d|\b\d[\d,]*(?:\.\d+)?\s*(?:k|grand|lakh|lakhs|lac|lacs|crore|crores|thousand|million|rs\.?|inr|usd|eur|gbp|rupees?|dollars?|euros?|pounds?)\b|\b(?:ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|one|two|three|four|five|six|seven|eight|nine)\s+(?:grand|thousand|lakh|lakhs|lac|k)\b)/i;

const BUDGET_KEYWORD_RE =
  /\b(?:budget|budgets|cost|costs|price|pricing|fee|fees|cap|ceiling|range|spend|spending|afford|affordable|pocket\s+limit|allocat(?:ed|ion)|quote|estimate|funds?|ballpark|max(?:imum)?\s+(?:spend|cost|price|fee|amount))\b/i;

const DEADLINE_KEYWORD_RE =
  /\b(?:launch(?:es|ing|ed)?|go[- ]?live|live\s+(?:by|before|on)|due(?:\s+(?:by|on|before))?|deadline|timeline|schedule|target\s+date|delivery\s+date|deliver(?:ed|y)?|complete(?:d)?\s+(?:by|before|within)|finish(?:ed)?\s+(?:by|before|within)|ready\s+(?:by|before|for)|ship(?:ping|ped)?\s+(?:by|before|on)|by\s+(?:the\s+end|next|\d|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|mon|tue|wed|thu|fri|sat|sun)|before\s+(?:the|next|\d|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|within\s+\d+|weeks?|days?|asap|end\s+of\s+(?:the\s+)?(?:week|month|year|quarter))\b/i;

const DEADLINE_DATE_RE =
  /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|monday|tuesday|wednesday|thursday|friday|saturday|sunday|q[1-4]|quarter\s+[1-4]|20\d{2}|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?|\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|(?:in|within|next)\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:days?|weeks?|months?)|tomorrow|tonight)\b/i;

const INLINE_FIELD_LABELS = new Set([
  'budget',
  'deadline',
  'timeline',
  'launch',
  'delivery',
  'date',
  'price',
  'cost',
  'payment',
  'payments',
  'turnover',
  'revenue',
  'sales',
  'rent',
  'salary',
  'salaries',
  'income',
  'profit',
  'expenses',
  'billing',
  'deposit',
  'advance',
  'installment',
  'instalment',
  'terms',
  'note',
  'notes',
  'scope',
  'features',
  'pages',
  'platform',
  'hosting',
  'content',
  'assets',
  'deliverable',
  'deliverables',
  'project',
  'subject',
]);

const INLINE_SPEAKER_LINE_RE =
  /^([ \t]*)((?:(?:Dr|Mr|Mrs|Ms|Prof)\.[ \t]+)?[A-Z][\w'’.-]*(?: [A-Z][\w'’.-]*){0,2})[ \t]*:(?=[ \t]+\S)/;

function wordCount(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .filter((w) => w.replace(/[^a-zA-Z0-9₹$€£]/g, '').length > 0).length;
}

/**
 * Accepts multi-word spans OR single-word numeric/currency values (e.g. "₹50,000", "$5k", "50k")
 * while still rejecting bare plain single words ("cloud", "Rishikesh", "grand").
 */
export function isValidQaSpanText(text: string): boolean {
  const wc = wordCount(text);
  if (wc >= 2) return true;
  if (wc === 1 && /\d|[₹$€£]/.test(text)) return true;
  return false;
}

function isProtectedRole(role: ClauseReading['role']): boolean {
  return role === 'context' || role === 'tentative' || role === 'exclusion';
}

function isInsideProtectedClause(start: number, end: number, clauses?: ClauseReading[]): boolean {
  if (!clauses?.length) return false;
  return clauses.some((c) => isProtectedRole(c.role) && start < c.end && c.start < end);
}

function isSupplyHandoffClauseText(text: string): boolean {
  return SUPPLY_HANDOFF_CLAUSE_RE.test(text) && !LAUNCH_DEADLINE_CUE_RE.test(text);
}

function budgetClauseRejectionReason(clauseText: string, spanText = ''): string | null {
  if (spanText && INSTALLMENT_CLAUSE_RE.test(spanText)) return 'installment_clause';
  if (spanText && NON_PROJECT_MONEY_RE.test(spanText)) return 'non_project_budget_clause';

  if (NON_PROJECT_LABEL_RE.test(clauseText)) return 'non_project_budget_clause';
  if (PAYMENT_TERMS_LABEL_RE.test(clauseText) && INSTALLMENT_CLAUSE_RE.test(clauseText)) {
    return 'installment_clause';
  }

  const hasProjectBudgetCue =
    PROJECT_BUDGET_CUE_RE.test(clauseText) && !NON_PROJECT_BUDGET_PHRASE_RE.test(clauseText);

  if ((NON_PROJECT_MONEY_RE.test(clauseText) || NON_PROJECT_BUDGET_PHRASE_RE.test(clauseText)) && !hasProjectBudgetCue) {
    return 'non_project_budget_clause';
  }
  if (INSTALLMENT_CLAUSE_RE.test(clauseText) && !hasProjectBudgetCue) {
    return 'installment_clause';
  }
  return null;
}

function fallbackSentenceBounds(request: string, start: number, end: number): { start: number; end: number } {
  let lo = start;
  while (lo > 0) {
    const ch = request[lo - 1]!;
    if (ch === '\n' || ch === ';' || ch === '!' || ch === '?') break;
    if (ch === '.' && (lo >= request.length || /\s/.test(request[lo]!))) {
      const prev = request.slice(Math.max(0, lo - 6), lo - 1);
      if (!/\b(?:Rs|Dr|Mr|Mrs|Ms|Prof)$/i.test(prev)) break;
    }
    lo -= 1;
  }

  let hi = end;
  while (hi < request.length) {
    const ch = request[hi]!;
    if (ch === '\n' || ch === ';' || ch === '!' || ch === '?') {
      hi += 1;
      break;
    }
    if (ch === '.' && (hi + 1 >= request.length || /\s/.test(request[hi + 1]!))) {
      const prev = request.slice(Math.max(0, hi - 5), hi);
      if (!/\b(?:Rs|Dr|Mr|Mrs|Ms|Prof)$/i.test(prev)) {
        hi += 1;
        break;
      }
    }
    hi += 1;
  }

  return { start: lo, end: hi };
}

function enclosingClauseText(request: string, span: SourceSpan, clauses?: ClauseReading[]): string {
  if (clauses?.length) {
    const c = clauses.find((cl) => span.start < cl.end && cl.start < span.end);
    if (c) return c.text;
  }
  const bounds = fallbackSentenceBounds(request, span.start, span.end);
  return request.slice(bounds.start, bounds.end);
}

function isSupplyHandoffDeadline(request: string, span: SourceSpan, clauses?: ClauseReading[]): boolean {
  const clauseText = enclosingClauseText(request, span, clauses);
  return isSupplyHandoffClauseText(clauseText);
}

function getBudgetRejectionReason(request: string, span: SourceSpan, clauses?: ClauseReading[]): string | null {
  const clauseText = enclosingClauseText(request, span, clauses);
  return budgetClauseRejectionReason(clauseText, span.text);
}

function isInsideSpeakerPrefix(
  request: string,
  start: number,
  end: number,
  speakers?: SourceSpan[],
): boolean {
  if (speakers?.length) {
    if (speakers.some((s) => start < s.end && s.start < end)) return true;
  }

  const lineStart = request.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  const lineEndIdx = request.indexOf('\n', lineStart);
  const line = lineEndIdx === -1 ? request.slice(lineStart) : request.slice(lineStart, lineEndIdx);
  const m = INLINE_SPEAKER_LINE_RE.exec(line);
  if (!m) return false;

  const indent = m[1]?.length ?? 0;
  const name = (m[2] ?? '').trim();
  const firstWord = name.replace(/^(?:Dr|Mr|Mrs|Ms|Prof)\.\s+/i, '').split(' ')[0]?.toLowerCase() ?? '';
  if (INLINE_FIELD_LABELS.has(firstWord) || INLINE_FIELD_LABELS.has(name.toLowerCase())) {
    return false;
  }

  const prefixStart = lineStart + indent;
  const colonPos = m[0].lastIndexOf(':');
  const prefixEnd = lineStart + colonPos + 1;
  return start < prefixEnd && prefixStart < end;
}

function fallbackClauses(request: string): ClauseReading[] {
  const out: ClauseReading[] = [];
  let cursor = 0;
  let i = 0;
  while (i < request.length) {
    const ch = request[i]!;
    let isBreak = ch === '\n' || ch === ';' || ch === '!' || ch === '?';
    if (!isBreak && ch === '.' && (i + 1 >= request.length || /\s/.test(request[i + 1]!))) {
      const prev = request.slice(Math.max(0, i - 5), i);
      if (!/\b(?:Rs|Dr|Mr|Mrs|Ms|Prof)$/i.test(prev)) {
        isBreak = true;
      }
    }
    if (isBreak) {
      const end = i + 1;
      const text = request.slice(cursor, end);
      if (text.trim().length > 0) {
        out.push({ start: cursor, end, text, role: 'request' });
      }
      cursor = end;
    }
    i += 1;
  }
  if (cursor < request.length) {
    const text = request.slice(cursor);
    if (text.trim().length > 0) {
      out.push({ start: cursor, end: request.length, text, role: 'request' });
    }
  }
  return out;
}

function scoreClauseForDecision(clause: ClauseReading, decision: DecisionKey): number {
  if (isProtectedRole(clause.role)) return 0;
  const text = clause.text;
  if (!text.trim()) return 0;

  if (decision === 'budget') {
    if (budgetClauseRejectionReason(text) !== null) return 0;
    const hasKeyword = BUDGET_KEYWORD_RE.test(text);
    const hasAmount = BUDGET_AMOUNT_RE.test(text);
    let score = 0;
    if (hasKeyword) score += 3;
    if (hasAmount) score += 3;
    if (hasKeyword && hasAmount) score += 2;
    if (hasKeyword && /\b\d[\d,]{2,}\b/.test(text)) score += 1;
    if (INSTALLMENT_CLAUSE_RE.test(text)) score = Math.max(0, score - 2);
    return score;
  }

  if (decision === 'deadline') {
    if (isSupplyHandoffClauseText(text)) return 0;
    const hasKeyword = DEADLINE_KEYWORD_RE.test(text);
    const hasDate = DEADLINE_DATE_RE.test(text);
    let score = 0;
    if (hasKeyword) score += 3;
    if (hasDate) score += 3;
    if (hasKeyword && hasDate) score += 2;
    if (LAUNCH_DEADLINE_CUE_RE.test(text)) score += 2;
    return score;
  }

  return 0;
}

function buildAnchorWindow(request: string, clauseStart: number, clauseEnd: number): QaWindow {
  const clauseLen = clauseEnd - clauseStart;
  if (clauseLen >= QA_CHUNK_CHARS) {
    const end = Math.min(request.length, clauseStart + QA_CHUNK_CHARS);
    return { start: clauseStart, end, text: request.slice(clauseStart, end) };
  }

  const lead = Math.min(QA_ANCHOR_LEAD_CHARS, Math.max(0, Math.floor((QA_CHUNK_CHARS - clauseLen) / 2)));
  let start = Math.max(0, clauseStart - lead);
  if (start > 0 && !/\s/.test(request[start - 1] ?? '')) {
    const nextSpace = request.indexOf(' ', start);
    if (nextSpace !== -1 && nextSpace + 1 <= clauseStart) {
      start = nextSpace + 1;
    }
  }

  let end = Math.min(request.length, start + QA_CHUNK_CHARS);
  if (end < request.length && !/\s/.test(request[end] ?? '')) {
    const prevSpace = request.lastIndexOf(' ', end);
    if (prevSpace >= clauseEnd && prevSpace > start) {
      end = prevSpace;
    }
  }

  return { start, end, text: request.slice(start, end) };
}

/**
 * Selects bounded, non-redundant windows (`<= 1,200` chars each) across the ENTIRE
 * request anchored on top-scoring non-protected clauses for `decision`, plus a
 * mandatory final-window fallback covering the last 1,200 chars when uncovered.
 */
export function selectQaWindows(
  request: string,
  decision: DecisionKey,
  clauses?: ClauseReading[],
): QaWindow[] {
  if (request.length <= QA_CHUNK_CHARS) {
    return [{ start: 0, end: request.length, text: request }];
  }

  const sourceClauses = clauses && clauses.length > 0 ? clauses : fallbackClauses(request);
  const scored: { clause: ClauseReading; score: number }[] = [];

  for (const clause of sourceClauses) {
    const score = scoreClauseForDecision(clause, decision);
    if (score > 0) {
      scored.push({ clause, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.clause.start - b.clause.start);

  const windows: QaWindow[] = [];

  for (const { clause } of scored) {
    if (windows.length >= QA_MAX_ANCHOR_WINDOWS) break;
    const alreadyCovered = windows.some(
      (w) => w.start <= clause.start && clause.end <= w.end && clause.end - w.start <= QA_CHUNK_CHARS - 100,
    );
    if (alreadyCovered) continue;

    const win = buildAnchorWindow(request, clause.start, clause.end);
    if (!windows.some((w) => w.start === win.start && w.end === win.end)) {
      windows.push(win);
    }
  }

  // If no clauses matched heuristic cues, keep head (+ middle on long docs) before tail fallback.
  if (windows.length === 0) {
    windows.push({ start: 0, end: QA_CHUNK_CHARS, text: request.slice(0, QA_CHUNK_CHARS) });
    if (request.length > QA_CHUNK_CHARS * 2) {
      const midStart = Math.max(0, Math.floor((request.length - QA_CHUNK_CHARS) / 2));
      const midEnd = Math.min(request.length, midStart + QA_CHUNK_CHARS);
      windows.push({ start: midStart, end: midEnd, text: request.slice(midStart, midEnd) });
    }
  }

  const tailStart = Math.max(0, request.length - QA_CHUNK_CHARS);
  const tailEnd = request.length;
  const tailCovered = windows.some((w) => w.start <= tailStart && w.end >= tailEnd);
  if (!tailCovered) {
    windows.push({
      start: tailStart,
      end: tailEnd,
      text: request.slice(tailStart, tailEnd),
    });
  }

  windows.sort((a, b) => a.start - b.start || a.end - b.end);
  return windows;
}

function hasValidWordBoundaries(request: string, start: number, end: number, text: string): boolean {
  if (text.length === 0) return false;
  if (ALNUM_RE.test(text[0]!) && start > 0 && ALNUM_RE.test(request[start - 1]!)) {
    return false;
  }
  if (ALNUM_RE.test(text[text.length - 1]!) && end < request.length && ALNUM_RE.test(request[end]!)) {
    return false;
  }
  return true;
}

/**
 * Aligns a QA answer strictly inside `window.text` (`[window.start, window.end]`)
 * without ever scanning the rest of `request`. Filters out speaker prefixes and
 * protected clauses, rejects ambiguous duplicates inside the same window, and
 * enforces budget/deadline role guards when `options.decision` is provided.
 */
export function locateSpanInWindow(
  request: string,
  window: QaWindow,
  rawAnswer: string,
  approxLocalPos: number,
  clauses?: ClauseReading[],
  options?: LocateSpanOptions,
): WindowSpanMatch {
  if (
    window.start < 0 ||
    window.end > request.length ||
    window.start > window.end ||
    request.slice(window.start, window.end) !== window.text
  ) {
    return { span: null, rejectionReason: 'window_mismatch' };
  }

  const cleaned = rawAnswer.trim().replace(/^[\s.,;:!?'"()[\]-]+|[\s.,;:!?'"()[\]-]+$/g, '');
  if (cleaned.length < 2) {
    return { span: null, rejectionReason: 'empty_or_too_short' };
  }

  const localCandidates: number[] = [];
  let idx = window.text.indexOf(cleaned);
  while (idx !== -1) {
    const globalStart = window.start + idx;
    const globalEnd = globalStart + cleaned.length;
    if (globalEnd <= window.end && hasValidWordBoundaries(request, globalStart, globalEnd, cleaned)) {
      localCandidates.push(idx);
    }
    idx = window.text.indexOf(cleaned, idx + 1);
  }

  if (localCandidates.length === 0) {
    const lowerWin = window.text.toLowerCase();
    const lowerAns = cleaned.toLowerCase();
    let ci = lowerWin.indexOf(lowerAns);
    while (ci !== -1) {
      const globalStart = window.start + ci;
      const globalEnd = globalStart + cleaned.length;
      if (
        globalEnd <= window.end &&
        window.text.slice(ci, ci + cleaned.length).toLowerCase() === lowerAns &&
        hasValidWordBoundaries(request, globalStart, globalEnd, request.slice(globalStart, globalEnd))
      ) {
        localCandidates.push(ci);
      }
      ci = lowerWin.indexOf(lowerAns, ci + 1);
    }
  }

  if (localCandidates.length === 0) {
    return { span: null, rejectionReason: 'not_found_in_window' };
  }

  const nonSpeaker = localCandidates.filter(
    (localPos) =>
      !isInsideSpeakerPrefix(request, window.start + localPos, window.start + localPos + cleaned.length, options?.speakers),
  );
  if (nonSpeaker.length === 0) {
    return { span: null, rejectionReason: 'inside_speaker_prefix' };
  }

  const validCandidates = nonSpeaker.filter(
    (localPos) =>
      !isInsideProtectedClause(window.start + localPos, window.start + localPos + cleaned.length, clauses),
  );
  if (validCandidates.length === 0) {
    return { span: null, rejectionReason: 'inside_protected_clause' };
  }

  let chosenLocal = validCandidates[0]!;
  if (validCandidates.length > 1) {
    const sorted = [...validCandidates].sort((a, b) => {
      const da = Math.abs(a - approxLocalPos);
      const db = Math.abs(b - approxLocalPos);
      return da - db || a - b;
    });
    const bestPos = sorted[0]!;
    const secondPos = sorted[1]!;
    const bestDist = Math.abs(bestPos - approxLocalPos);
    const secondDist = Math.abs(secondPos - approxLocalPos);
    const distMargin = secondDist - bestDist;

    const bestSpanTmp: SourceSpan = {
      doc: 'request',
      start: window.start + bestPos,
      end: window.start + bestPos + cleaned.length,
      text: request.slice(window.start + bestPos, window.start + bestPos + cleaned.length),
    };
    const secondSpanTmp: SourceSpan = {
      doc: 'request',
      start: window.start + secondPos,
      end: window.start + secondPos + cleaned.length,
      text: request.slice(window.start + secondPos, window.start + secondPos + cleaned.length),
    };
    const bestIsHandoff = isSupplyHandoffDeadline(request, bestSpanTmp, clauses);
    const secondIsHandoff = isSupplyHandoffDeadline(request, secondSpanTmp, clauses);
    const opposingRoles = bestIsHandoff !== secondIsHandoff;
    const maxBestDist = opposingRoles ? OPPOSING_ROLE_MAX_BEST_DIST : AMBIGUITY_MAX_BEST_DIST;
    const minMargin = opposingRoles ? OPPOSING_ROLE_MIN_MARGIN : AMBIGUITY_MIN_MARGIN;

    const clearlyWins =
      bestDist <= maxBestDist &&
      distMargin >= minMargin &&
      secondDist >= Math.max(minMargin, bestDist * 3);

    if (!clearlyWins) {
      return { span: null, rejectionReason: 'ambiguous_duplicate_in_window' };
    }
    chosenLocal = bestPos;
  }

  const globalStart = window.start + chosenLocal;
  const globalEnd = globalStart + cleaned.length;
  const text = request.slice(globalStart, globalEnd);
  if (
    text.length === 0 ||
    globalStart < window.start ||
    globalEnd > window.end ||
    request.slice(globalStart, globalEnd) !== text
  ) {
    return { span: null, rejectionReason: 'span_offset_mismatch' };
  }

  const span: SourceSpan = { doc: 'request', start: globalStart, end: globalEnd, text };

  if (options?.decision === 'budget') {
    const budgetReject = getBudgetRejectionReason(request, span, clauses);
    if (budgetReject) {
      return { span: null, rejectionReason: budgetReject };
    }
  }

  if (options?.decision === 'deadline' && isSupplyHandoffDeadline(request, span, clauses)) {
    return { span: null, rejectionReason: 'supply_handoff_clause' };
  }

  return { span };
}

function overlapsExistingOtherFinding(span: SourceSpan, targetDecision: DecisionKey, review: Review): boolean {
  return review.findings.some(
    (f) =>
      f.kind !== 'missing' &&
      !f.dismissed &&
      (f.decision !== targetDecision || f.facet === 'responsibility') &&
      f.spans.some((s) => s.doc === 'request' && s.start < span.end && span.start < s.end),
  );
}

export class Stage3Qa {
  private tokenizer: PreTrainedTokenizer | null = null;
  private model: PreTrainedModel | null = null;
  private loadingPromise: Promise<void> | null = null;
  private readonly modelId: string;

  constructor(modelId: string) {
    this.modelId = modelId;
  }

  async load(onProgress?: (ev: NeuralProgressEvent) => void): Promise<void> {
    if (this.model && this.tokenizer) return;
    if (this.loadingPromise) return this.loadingPromise;
    this.loadingPromise = (async () => {
      onProgress?.({ stage: 'qa', modelId: this.modelId, status: 'Loading span extractor (RoBERTa SQuAD2)...' });
      this.tokenizer = await AutoTokenizer.from_pretrained(this.modelId);
      this.model = await AutoModelForQuestionAnswering.from_pretrained(this.modelId, {
        dtype: 'q8',
        progress_callback: (info: ProgressPayload) => {
          if (info.status === 'progress' && typeof info.progress === 'number') {
            onProgress?.({
              stage: 'qa',
              modelId: this.modelId,
              status: 'Downloading span extractor...',
              progress: Math.round(info.progress),
              loadedBytes: info.loaded,
              totalBytes: info.total,
              ...(info.file ? { file: info.file } : {}),
            });
          }
        },
      });
    })().finally(() => {
      this.loadingPromise = null;
    });
    return this.loadingPromise;
  }

  async run(
    review: Review,
    config: NeuralConfig,
    onProgress?: (ev: NeuralProgressEvent) => void,
  ): Promise<Stage3Output> {
    const t0 = performance.now();
    const missingSet = new Set(review.decisions.filter((d) => d.label === 'missing').map((d) => d.key));

    const prompts = QA_SLOT_PROMPTS.filter(
      (p) => ALLOWED_QA_DECISIONS.has(p.decision) && missingSet.has(p.decision),
    );

    if (prompts.length === 0) {
      return { extractions: [], diagnostics: [], elapsedMs: Math.round(performance.now() - t0) };
    }

    await this.load(onProgress);
    if (!this.model || !this.tokenizer) {
      return { extractions: [], diagnostics: [], elapsedMs: Math.round(performance.now() - t0) };
    }

    onProgress?.({ stage: 'qa', modelId: this.modelId, status: 'Checking missing budget & deadline...' });

    const request = review.request;
    const extractions: NeuralSpanExtraction[] = [];
    const diagnostics: Stage3Output['diagnostics'] = [];

    // Group decision-specific windows by exact [start, end] so shared windows (e.g., short
    // requests or shared tail fallbacks) run in a single batched forward pass.
    const windowGroups = new Map<string, { window: QaWindow; prompts: QaSlotPrompt[] }>();
    for (const prompt of prompts) {
      const windows = selectQaWindows(request, prompt.decision, review.clauses);
      for (const window of windows) {
        const key = `${window.start}:${window.end}`;
        const existing = windowGroups.get(key);
        if (existing) {
          existing.prompts.push(prompt);
        } else {
          windowGroups.set(key, { window, prompts: [prompt] });
        }
      }
    }

    const bestByDecision = new Map<
      DecisionKey,
      {
        extraction: NeuralSpanExtraction | null;
        diag: Stage3Output['diagnostics'][number];
      }
    >();

    for (const { window, prompts: batchPrompts } of windowGroups.values()) {
      const questions = batchPrompts.map((p) => p.question);
      const contexts = batchPrompts.map(() => window.text);
      const encoded = this.tokenizer(questions, {
        text_pair: contexts,
        padding: true,
        truncation: true,
        max_length: 384,
      });

      const out = (await this.model(encoded)) as {
        start_logits: { dims: number[]; data: Float32Array };
        end_logits: { dims: number[]; data: Float32Array };
      };

      const seqLen = out.start_logits.dims[1] ?? 0;
      const inputIdsAll = encoded.input_ids.data as BigInt64Array | Int32Array | number[];
      const attnAll = encoded.attention_mask.data as BigInt64Array | Int32Array | number[];
      const sepId = this.tokenizer.sep_token_id ?? 2;

      for (let b = 0; b < batchPrompts.length; b++) {
        const prompt = batchPrompts[b]!;
        const rowOffset = b * seqLen;
        const startLogits = out.start_logits.data.subarray(rowOffset, rowOffset + seqLen);
        const endLogits = out.end_logits.data.subarray(rowOffset, rowOffset + seqLen);

        const ids: number[] = [];
        let activeLen = seqLen;
        for (let t = 0; t < seqLen; t++) {
          ids.push(Number(inputIdsAll[rowOffset + t]));
          if (Number(attnAll[rowOffset + t]) === 0 && activeLen === seqLen) {
            activeLen = t;
          }
        }

        const firstSep = ids.indexOf(sepId);
        let ctxStart = firstSep >= 0 ? firstSep + 1 : 1;
        while (ctxStart < activeLen && ids[ctxStart] === sepId) ctxStart += 1;
        const ctxEnd = activeLen - 1;

        const nullLogit = startLogits[0]! + endLogits[0]!;

        let bestLogit = -Infinity;
        let bestStart = ctxStart;
        let bestEnd = ctxStart;
        const topScores: number[] = [nullLogit];

        for (let i = ctxStart; i < ctxEnd; i++) {
          const sVal = startLogits[i]!;
          const limit = Math.min(i + MAX_ANSWER_TOKENS, ctxEnd);
          for (let j = i; j < limit; j++) {
            const score = sVal + endLogits[j]!;
            if (score > bestLogit) {
              bestLogit = score;
              bestStart = i;
              bestEnd = j;
            }
            if (score > nullLogit - 6) topScores.push(score);
          }
        }

        const nullMargin = bestLogit - nullLogit;
        const maxS = Math.max(bestLogit, ...topScores);
        const denom = topScores.reduce((acc, v) => acc + Math.exp(v - maxS), 0);
        const spanProb = Number.isFinite(bestLogit) && denom > 0 ? Math.exp(bestLogit - maxS) / denom : 0;

        const rawAnswer =
          bestStart < ctxEnd
            ? this.tokenizer.decode(ids.slice(bestStart, bestEnd + 1), { skip_special_tokens: true }).trim()
            : '';

        const decodedPrefix =
          bestStart > ctxStart && bestStart < ctxEnd
            ? this.tokenizer.decode(ids.slice(ctxStart, bestStart), { skip_special_tokens: true })
            : '';
        const approxLocalPos = Math.max(0, Math.min(window.text.length, decodedPrefix.length));

        let span: SourceSpan | null = null;
        let rejectionReason: string | undefined;

        if (nullMargin < config.qaMinNullMargin) {
          rejectionReason = 'below_null_margin';
        } else if (spanProb < config.qaMinScore) {
          rejectionReason = 'below_min_score';
        } else if (rawAnswer.length < 2) {
          rejectionReason = 'answer_too_short';
        } else if (rawAnswer.length > config.qaMaxSpanChars) {
          rejectionReason = 'answer_too_long';
        } else if (!isValidQaSpanText(rawAnswer)) {
          rejectionReason = 'invalid_span_text';
        } else {
          const located = locateSpanInWindow(request, window, rawAnswer, approxLocalPos, review.clauses, {
            speakers: review.speakers,
            decision: prompt.decision,
          });
          if (!located.span) {
            rejectionReason = located.rejectionReason ?? 'not_found_in_window';
          } else if (!isValidQaSpanText(located.span.text)) {
            rejectionReason = 'invalid_span_text';
          } else if (overlapsExistingOtherFinding(located.span, prompt.decision, review)) {
            rejectionReason = 'overlaps_existing_finding';
          } else if (request.slice(located.span.start, located.span.end) !== located.span.text) {
            rejectionReason = 'span_offset_mismatch';
          } else {
            span = located.span;
          }
        }

        const validSpan = span !== null;

        const diag: Stage3Output['diagnostics'][number] = {
          decision: prompt.decision,
          rawAnswer,
          bestLogit: Number(bestLogit.toFixed(2)),
          nullLogit: Number(nullLogit.toFixed(2)),
          nullMargin: Number(nullMargin.toFixed(2)),
          score: Number(spanProb.toFixed(3)),
          accepted: validSpan,
          windowStart: window.start,
          windowEnd: window.end,
          ...(rejectionReason ? { rejectionReason } : {}),
        };

        const extraction: NeuralSpanExtraction | null =
          validSpan && span
            ? {
                decision: prompt.decision,
                span,
                score: spanProb,
                nullMargin,
                question: prompt.question,
              }
            : null;

        const prev = bestByDecision.get(prompt.decision);
        const beatsPrev =
          !prev ||
          (extraction && !prev.extraction) ||
          (Boolean(extraction) === Boolean(prev.extraction) && nullMargin > prev.diag.nullMargin);

        if (beatsPrev) {
          bestByDecision.set(prompt.decision, { extraction, diag });
        }
      }
    }

    for (const prompt of prompts) {
      const best = bestByDecision.get(prompt.decision);
      if (!best) continue;
      diagnostics.push(best.diag);
      if (best.extraction) extractions.push(best.extraction);
    }

    return { extractions, diagnostics, elapsedMs: Math.round(performance.now() - t0) };
  }

  async dispose(): Promise<void> {
    if (this.model) {
      await this.model.dispose();
      this.model = null;
    }
    this.tokenizer = null;
  }
}
