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
import type { Finding, Review } from './types';

export interface AnalyzeOptions {
  /** Reference date for relative deadlines ("next Friday"). Defaults to now. */
  now?: Date;
}

export function analyze(request: string, options: AnalyzeOptions = {}): Review {
  const text = request ?? '';
  const { findings, speakers, clauses } = extract(text, options.now ?? new Date());
  return buildReview(text, renumber(findings), speakers, clauses);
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
  return buildReview(review.request, findings, review.speakers, review.clauses);
}

export { buildReview, verifyGrounding } from './build';
export { createDraft, rebaseDraft, editField, resetField, editChecklistItem, toggleChecklistItem, addChecklistItem, removeChecklistItem, editQuestion, toggleQuestion, addQuestion, removeQuestion, moveQuestion } from './draft';
export { briefMarkdown, briefPlainText, checklistMarkdown, checklistPlainText, questionsMessage, reviewPackMarkdown, fileName, escapeMd } from './export';
export { highlightSegments, type HighlightSegment } from './partition';
export { SAMPLES, type Sample } from './samples';
export { DECISIONS, DISPLAY_ORDER, META } from './lexicon';
export * from './types';
