/**
 * BriefReady engine: public entry point.
 *
 *   const review = analyze(text);        // findings, decisions, brief, checklist, questions
 *   const draft = createDraft(review);   // editable copy for the UI
 *   briefMarkdown(draft, review);        // copy / download
 *
 * Runs entirely in the browser. No network calls.
 */
import { buildReview } from './build';
import { extract, renumber } from './extract';
import { foldPaste, unwrapForReading } from './segment';
import type { Finding, Review } from './types';

export interface AnalyzeOptions {
  /** Reference date for relative deadlines ("next Friday"). Defaults to now. */
  now?: Date;
}

export function analyze(request: string, options: AnalyzeOptions = {}): Review {
  const text = request ?? '';
  // Rules read a normalised copy where soft-wrapped line breaks (LF or CRLF) become a single space
  // and hard CRLF breaks become a single LF. Every quote span is then remapped to its exact UTF-16
  // offsets and sliced verbatim from the original request, so evidence stays 100% verbatim while
  // CRLF inputs behave identically to LF inputs.
  const unwrapped = unwrapForReading(text);
  // Pasted text is folded too (curly quotes, odd spaces, invisible marks), so "don’t" and "If\u200b there"
  // read like typed text; the folding map is composed with the line-break map.
  const folded = foldPaste(unwrapped.text);
  const reading = folded.text;
  const result = extract(reading, options.now ?? new Date());
  if (reading !== text) restoreQuotes(result, text, readingToOriginal(unwrapped.map, folded.map, reading.length));
  if (reading !== text || text.includes('\r') || /[\u00A0\u200B\uFEFF]/.test(text)) {
    for (const f of result.findings) {
      f.value = f.value.replace(/[\r\n\u00A0\u200B\uFEFF]+/g, ' ').replace(/ {2,}/g, ' ').trim();
    }
  }
  const { findings, speakers, clauses, clauseContexts } = result;
  return buildReview(text, renumber(dropNestedExclusions(findings)), speakers, clauses, clauseContexts);
}

/**
 * "No online shop for now" matches two rules ("online shop" and "shop"). One ruled-out thing must
 * appear once, so a confirmed exclusion whose quote sits inside another confirmed exclusion's quote goes.
 */
function dropNestedExclusions(findings: Finding[]): Finding[] {
  // Same for requested features: "Send reminders to students on WhatsApp" already says everything the
  // short "WhatsApp" match inside it would add as a second, vaguer line.
  const nestable = (f: Finding) => (f.kind === 'exclusion' || (f.kind === 'item' && f.decision === 'features'))
    && f.label === 'confirmed' && f.spans.length === 1;
  const pool = findings.filter(nestable);
  return findings.filter((f) => {
    if (!nestable(f)) return true;
    const s = f.spans[0]!;
    return !pool.some((o) => {
      if (o === f || o.kind !== f.kind || o.decision !== f.decision) return false;
      const t = o.spans[0]!;
      return t.doc === s.doc && t.start <= s.start && t.end >= s.end && t.end - t.start > s.end - s.start;
    });
  });
}

/** Where reading offsets fall in the original text: starts and ends, after unwrapping and folding. */
interface OffsetMap {
  start: (i: number) => number;
  end: (i: number) => number;
}

/**
 * Composes the line-break map and the folding map. A quote's start maps to its first character; its end
 * maps to just after its last character, so a quote never swallows an invisible mark the folding dropped.
 */
function readingToOriginal(unwrapMap: number[] | null, foldMap: number[] | null, readingLength: number): OffsetMap {
  const unwrap = (i: number) => (unwrapMap ? (unwrapMap[i] ?? i) : i);
  const fold = (i: number) => (foldMap ? (foldMap[Math.min(i, readingLength)] ?? i) : i);
  return {
    start: (i) => unwrap(fold(i)),
    end: (i) => (foldMap && i > 0 ? unwrap(fold(i - 1) + 1) : unwrap(fold(i))),
  };
}

/** Re-slices every span's text from the original request, remapping reading offsets to the original's. */
function restoreQuotes(value: unknown, original: string, map: OffsetMap, seen = new WeakSet<object>()): void {
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) restoreQuotes(item, original, map, seen);
    return;
  }
  const o = value as Record<string, unknown>;
  if (typeof o.start === 'number' && typeof o.end === 'number' && typeof o.text === 'string' && (o.doc === undefined || o.doc === 'request')) {
    const start = map.start(o.start);
    const end = Math.max(start, map.end(o.end));
    o.start = start;
    o.end = end;
    o.text = original.slice(start, end);
  }
  for (const key of Object.keys(o)) restoreQuotes(o[key], original, map, seen);
}

/**
 * Re-derives decisions, brief, checklist and questions after the person
 * confirms or dismisses findings. Spans are never modified.
 */
export function applyFindingChanges(review: Review, changes: { id: string; userConfirmed?: boolean; dismissed?: boolean }[]): Review {
  const byId = new Map(changes.map((c) => [c.id, c]));
  const findings: Finding[] = review.findings
    .filter((f) => f.kind !== 'missing')
    .map((f) => {
      const c = byId.get(f.id);
      if (!c) return f;
      return { ...f, ...(c.userConfirmed !== undefined ? { userConfirmed: c.userConfirmed } : {}), ...(c.dismissed !== undefined ? { dismissed: c.dismissed } : {}) };
    });
  return buildReview(review.request, findings, review.speakers, review.clauses, review.clauseContexts);
}

export { buildReview, hasInvalidConfirmedRelation, isClarification, MAX_QUESTIONS, verifyGrounding } from './build';
export { createDraft, rebaseDraft, editField, resetField, saveReviewAnswer, addCloudItem, addCustomWording, undoDecision, topUpQuestions, editChecklistItem, toggleChecklistItem, addChecklistItem, removeChecklistItem, editQuestion, toggleQuestion, addQuestion, addQuestionOption, removeQuestion, moveQuestion, recordSentQuestions, moveChecklistItem } from './draft';
export { analyzeReply, applyReply, docTexts, replyDocId, sameReplyText, sentQuestionIds } from './reply';
export { scopeOf, splitByScope, laterEntries, type LaterEntry } from './phase';
export { briefMarkdown, briefPlainText, briefPrompt, checklistMarkdown, checklistPlainText, questionsMessage, reviewPackMarkdown, fileName, escapeMd } from './export';
export { highlightSegments, type HighlightSegment } from './partition';
export { SAMPLES, type Sample } from './samples';
export { DECISIONS, DISPLAY_ORDER, META } from './lexicon';
export * from './types';
