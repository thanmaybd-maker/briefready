import { decidedLaunchCount } from '../engine/draft';
import { useEffect, useRef, type ReactNode } from 'react';
import { DISPLAY_ORDER, isSettledLaunchField, settledLaunchCount, splitLaunchField, type DecisionKey, type Draft, type Label, type Review } from '../engine';
import { StatusIcon } from './Icons';

interface ReadinessStripProps {
  review: Review;
  draft?: Draft | null;
  reviewSeq: number;
  exportSlot?: ReactNode;
  forceOpenSeq?: number;
  onJumpToDecision: (key: DecisionKey) => void;
}

const LABEL_TEXT = {
  confirmed: 'Confirmed',
  unclear: 'Unclear',
  missing: 'Missing',
} as const;

export function ReadinessStrip({ review, draft, reviewSeq, exportSlot, forceOpenSeq = 0, onJumpToDecision }: ReadinessStripProps) {
  const byKey = new Map(review.decisions.map((d) => [d.key, d]));
  const draftByKey = new Map((draft?.fields ?? []).map((f) => [f.key, f]));
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const settledNow = draft ? settledLaunchCount(draft, review) : review.readiness.confirmed;

  const proposed = draft ? decidedLaunchCount(draft, review) - settledNow : 0;

  useEffect(() => {
    if (forceOpenSeq > 0 && detailsRef.current) {
      detailsRef.current.open = true;
    }
  }, [forceOpenSeq]);

  return (
    <details ref={detailsRef} id="review-details" className="disclosure review-details">
      <summary className="disclosure__summary">
        <span>Review details</span>
        <span className="disclosure__meta">
          <span key={settledNow} className="readiness-count">
            {settledNow}
          </span>{' '}
          of {review.readiness.total} decisions settled{proposed ? ' · ' + proposed + ' proposed' : ''}
          {settledNow !== review.readiness.confirmed ? ` (${review.readiness.confirmed} from client text)` : ''} · {review.grounding.matched}/{review.grounding.checked} quotes found word for word
        </span>
      </summary>

      <section className="disclosure__body readiness-section" aria-labelledby="readiness-heading">
        <h3 id="readiness-heading" tabIndex={-1} className="readiness-title">
          12 scoping decisions
        </h3>

        <p className="grounding-line">
          Source check: {review.grounding.matched} of {review.grounding.checked} quotes matched verbatim in the
          original request; {review.grounding.invented} unsupported brief fields (verifies exact text matches, not judgment accuracy).
        </p>

        {exportSlot}

        <ul
          key={reviewSeq}
          className={`decision-list${reviewSeq > 0 ? ' decision-list--enter' : ''}`}
          aria-label="12 scoping decisions"
        >
          {DISPLAY_ORDER.map((key) => {
            const d = byKey.get(key);
            if (!d) return null;
            const field = draftByKey.get(d.key);
            const split = draft && field ? splitLaunchField(draft, field, review) : null;
            const settledInDraft = Boolean(draft && field && isSettledLaunchField(draft, field, review));
            const aiOnlyInDraft = Boolean(split && !settledInDraft && split.assumed.length > 0);
            const statusText = !draft
              ? LABEL_TEXT[d.label]
              : settledInDraft
                ? d.label === 'confirmed' && !field?.edited && !field?.customWording
                  ? LABEL_TEXT.confirmed
                  : 'Settled'
                : aiOnlyInDraft
                  ? 'AI guess'
                  : d.label === 'confirmed'
                    ? 'Unclear'
                    : LABEL_TEXT[d.label];
            const visualLabel: Label = !draft
              ? d.label
              : settledInDraft
                ? 'confirmed'
                : aiOnlyInDraft
                  ? 'unclear'
                  : d.label === 'confirmed'
                    ? 'unclear'
                    : d.label;
            return (
              <li key={d.key} className="decision-list__item">
                <button
                  type="button"
                  className={`decision-row decision-row--${visualLabel}`}
                  onClick={() => onJumpToDecision(d.key)}
                >
                  <span className="decision-row__name">{d.title}</span>
                  <span className="decision-row__status">
                    <StatusIcon label={visualLabel} />
                    <span>{statusText}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </details>
  );
}
