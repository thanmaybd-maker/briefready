import { isClarification } from './build';
import { NON_COMMITTING_ANSWER_RE } from './draft';
import { projectScope } from './phase';
import type { DecisionKey, Draft, Review } from './types';

export const ISSUE_HEADING = 'These issues are not resolved';
export const ASK_FIRST = 'Ask me about each unresolved issue before implementing it. Do not choose an answer or treat a suggestion as approved.';

const clean = (text: string) => text.replace(/\s+/g, ' ').trim();
const question = (text: string) => /[?？]$/.test(text) ? text : 'Can you confirm “' + text + '”?';

/** A question with no assigned field is independent, even if its fallback decision is settled. */
export function reviewIssues(draft: Draft, review?: Review, includeAssumptions = true) {
  type Issue = { decision: DecisionKey | null; questionId?: string; text: string };
  const issues = new Map<string, Issue>();
  const questions = new Map([...draft.questions, ...(draft.reserve ?? [])].reverse().map(q => [q.id, q]));
  const byDecision = new Map<DecisionKey, typeof draft.questions[number]>();
  for (const q of questions.values()) {
    if (q.decision && !isClarification(q) && q.text.trim() && !q.hiddenByPromotion) byDecision.set(q.decision, q);
  }
  const put = (decision: DecisionKey | null, questionId: string | undefined, body: string) => {
    const key = decision ?? 'question-' + (questionId ?? body);
    const existing = issues.get(key);
    const title = decision && draft.fields.find(f => f.key === decision)?.title;
    const text = clean(body);
    if (existing) {
      if (!existing.text.includes(text)) existing.text += ' ' + text;
      if (questionId) existing.questionId = questionId;
    } else {
      issues.set(key, { decision, questionId, text: title ? title + ' — ' + text : text });
    }
  };

  for (const { field, settled, assumed } of projectScope(draft, review).fields) {
    const q = byDecision.get(field.key);
    const openWithoutReview = !review && q && !field.edited && !field.answeredInReview && !field.customWording;
    const answered = settled && (field.edited || field.answeredInReview || field.customWording);
    const conflicts = !answered && review?.findings.filter(f =>
      f.decision === field.key && (f.kind === 'conflict' || f.kind === 'tension') &&
      f.label === 'unclear' && !f.dismissed && !f.userConfirmed && !f.supersededBy);
    if (conflicts && conflicts.length) {
      for (const conflict of conflicts) {
        const alternatives = conflict.spans.map(span => '“' + span.text + '”').join(' and ') || conflict.value;
        put(field.key, q?.id, 'How should we reconcile ' + alternatives + '?');
      }
    } else if ((!settled || openWithoutReview) && !assumed) {
      put(field.key, q?.id, q ? question(q.text.trim()) : 'What should the client confirm for this field?');
    }
    if (includeAssumptions && assumed) put(field.key, q?.id, 'Does the client agree to the assumption “' + assumed + '”?');
  }

  for (const q of questions.values()) {
    if (!q.text.trim() || q.hiddenByPromotion || (q.decision && !isClarification(q))) continue;
    const qa = draft.questionAnswers?.[q.id];
    if (qa?.answer.trim() && !NON_COMMITTING_ANSWER_RE.test(qa.answer.trim())) continue;
    if (draft.fields.some(field => field.answeredQuestionId === q.id && field.value?.trim())) continue;
    put(isClarification(q) ? null : q.decision, q.id, question(q.text.trim()));
  }
  for (const [id, qa] of Object.entries(draft.questionAnswers ?? {})) {
    if (!includeAssumptions || qa.by !== 'ai' || !qa.answer.trim() || NON_COMMITTING_ANSWER_RE.test(qa.answer.trim())) continue;
    const q = questions.get(id);
    put(q && !isClarification(q) ? q.decision : null, id, question(qa.text) + ' Can the client confirm “' + qa.answer + '”?');
  }
  for (const conflict of draft.pendingReplyConflicts ?? []) {
    const q = conflict.questionId ? questions.get(conflict.questionId) : undefined;
    const key = q && (q.added || isClarification(q)) ? null : conflict.decision ?? q?.decision ?? null;
    put(key, conflict.questionId, 'Which answer should we use for this reply? “' + conflict.text + '”');
  }
  return [...issues.values()];
}

export function unresolvedIssues(draft: Draft, review?: Review): string[] {
  return reviewIssues(draft, review).map(issue => issue.text);
}
