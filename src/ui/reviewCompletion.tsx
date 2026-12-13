import { useId } from 'react';
import { ISSUE_HEADING, reviewIssues } from '../engine/reviewIssues';
import type { DecisionKey, Draft, Review } from '../engine/types';
import './reviewCompletion.css';

export { agreementKey, agreementChanges, canConfirmWording } from '../engine/agreement';
export { unresolvedIssues } from '../engine/reviewIssues';

interface IssueSummaryProps {
  draft: Draft;
  review: Review;
  onJump: (decision: DecisionKey | null, questionId?: string) => void;
}

export function IssueSummary({ draft, review, onJump }: IssueSummaryProps) {
  const id = useId();
  const issues = reviewIssues(draft, review);
  if (!issues.length) return null;
  return (
    <section className="review-issues" aria-labelledby={id}>
      <h3 id={id}>{ISSUE_HEADING} <span>({issues.length})</span></h3>
      <ul>
        {issues.map(({ decision, questionId, text }) => (
          <li key={decision ?? questionId ?? text}>
            <span>{text}</span>
            <button type="button" className="btn btn--link" aria-label={'Review ' + text} onClick={() => onJump(decision, questionId)}>
              Review
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
