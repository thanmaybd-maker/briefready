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
import { unwrapForReading } from './segment';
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
  const { text: reading, map } = unwrapForReading(text);
  const result = extract(reading, options.now ?? new Date());
  if (reading !== text) restoreQuotes(result, text, map);
  if (reading !== text || text.includes('\r')) {
    for (const f of result.findings) {
      f.value = f.value.replace(/\r\n?/g, ' ').replace(/ {2,}/g, ' ').trim();
    }
  }
  const { findings, speakers, clauses, clauseContexts } = result;
  return buildReview(text, renumber(findings), speakers, clauses, clauseContexts);
}

/** Re-slices every span's text from the original request, remapping reading offsets when CRLF was normalised. */
function restoreQuotes(value: unknown, original: string, map: number[] | null, seen = new WeakSet<object>()): void {
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) restoreQuotes(item, original, map, seen);
    return;
  }
  const o = value as Record<string, unknown>;
  if (typeof o.start === 'number' && typeof o.end === 'number' && typeof o.text === 'string' && (o.doc === undefined || o.doc === 'request')) {
    const start = map ? (map[o.start] ?? o.start) : o.start;
    const end = map ? (map[o.end] ?? o.end) : o.end;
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

export { buildReview, hasInvalidConfirmedRelation, verifyGrounding } from './build';
export { createDraft, rebaseDraft, editField, resetField, saveReviewAnswer, editChecklistItem, toggleChecklistItem, addChecklistItem, removeChecklistItem, editQuestion, toggleQuestion, addQuestion, removeQuestion, moveQuestion } from './draft';
export { briefMarkdown, briefPlainText, checklistMarkdown, checklistPlainText, questionsMessage, reviewPackMarkdown, fileName, escapeMd } from './export';
export { highlightSegments, type HighlightSegment } from './partition';
export { SAMPLES, type Sample } from './samples';
export { DECISIONS, DISPLAY_ORDER, META } from './lexicon';
export * from './types';
