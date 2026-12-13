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
import type { Finding, Review } from './types';

export { analyze, type AnalyzeOptions } from './analyze';
export { classifyMonetaryRole } from './extract';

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
      if (!c) {
        if (f.userConfirmed === undefined && f.dismissed === undefined) return f;
        const { userConfirmed: _u, dismissed: _d, ...clean } = f;
        return clean;
      }
      const next: Finding = { ...f };
      if (c.userConfirmed !== undefined) next.userConfirmed = c.userConfirmed;
      else delete next.userConfirmed;
      if (c.dismissed !== undefined) next.dismissed = c.dismissed;
      else delete next.dismissed;
      return next;
    });
  return buildReview(review.request, findings, review.speakers, review.clauses, review.clauseContexts, review.replies);
}

export { buildReview, hasInvalidConfirmedRelation, isClarification, MAX_QUESTIONS, verifyGrounding } from './build';
export { createDraft, rebaseDraft, editField, resetField, saveReviewAnswer, addCloudItem, addCustomWording, undoDecision, editQuestionAnswer, topUpQuestions, editChecklistItem, toggleChecklistItem, addChecklistItem, removeChecklistItem, editQuestion, toggleQuestion, addQuestion, addQuestionOption, removeQuestion, moveQuestion, recordSentQuestions, moveChecklistItem, MAX_QUESTION_OPTIONS } from './draft';
export { analyzeReply, applyReply, docTexts, replyDocId, sameReplyText, sentQuestionIds } from './reply';
export { presetReplies, replyMeaning, sameReply, PHASE_REPLIES, type ReplyMeaning } from './options';
export { sampleReply, type SampleReplyOptions } from './sample-reply';
export { scopeOf, splitByScope, laterEntries, launchFieldValue, splitLaunchField, isSettledLaunchField, settledLaunchCount, projectScope, openChecklistItems, SIDE_KINDS, type LaterEntry } from './phase';
export { NON_COMMITTING_ANSWER_RE } from './draft';
export { briefMarkdown, briefPlainText, briefPrompt, checklistMarkdown, checklistPlainText, questionsMessage, reviewPackMarkdown, fileName, escapeMd } from './export';
export { highlightSegments, type HighlightSegment } from './partition';
export { SAMPLES, type Sample } from './samples';
export { DECISIONS, DISPLAY_ORDER, META } from './lexicon';
export * from './types';
