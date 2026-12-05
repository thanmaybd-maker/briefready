import { useEffect, useRef, type ReactNode } from 'react';
import { DISPLAY_ORDER, type DecisionKey, type Review } from '../engine';
import { StatusIcon } from './Icons';

interface ReadinessStripProps {
  review: Review;
  reviewSeq: number;
  exportSlot?: ReactNode;
  onJumpToDecision: (key: DecisionKey) => void;
}

const LABEL_TEXT = {
  confirmed: 'Confirmed',
  unclear: 'Unclear',
  missing: 'Missing',
} as const;

export function ReadinessStrip({ review, reviewSeq, exportSlot, onJumpToDecision }: ReadinessStripProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (reviewSeq > 0) {
      headingRef.current?.focus();
    }
  }, [reviewSeq]);

  const byKey = new Map(review.decisions.map((d) => [d.key, d]));

  return (
    <section className="readiness-section" aria-labelledby="readiness-heading">
      <div className="readiness-head">
        <h2
          id="readiness-heading"
          ref={headingRef}
          tabIndex={-1}
          className="readiness-title"
        >
          Review:{' '}
          <span key={review.readiness.confirmed} className="agate readiness-count">
            {review.readiness.confirmed}
          </span>{' '}
          of{' '}
          <span className="agate">{review.readiness.total}</span> decisions settled
        </h2>
      </div>

      <p className="grounding-line">
        Source check: <span className="agate">{review.grounding.matched}</span> of{' '}
        <span className="agate">{review.grounding.checked}</span> quotes matched verbatim in the
        original request; <span className="agate">{review.grounding.invented}</span> unsupported
        brief fields (verifies exact text matches, not judgment accuracy).
      </p>

      {exportSlot}

      <ul
        key={reviewSeq}
        className={`decision-grid${reviewSeq > 0 ? ' decision-grid--enter' : ''}`}
        aria-label="12 scoping decisions"
      >
        {DISPLAY_ORDER.map((key) => {
          const d = byKey.get(key);
          if (!d) return null;
          return (
            <li key={d.key} className="decision-grid__item">
              <button
                type="button"
                className={`decision-chip decision-chip--${d.label}`}
                onClick={() => onJumpToDecision(d.key)}
              >
                <span className="decision-chip__name">{d.title}</span>
                <span className="decision-chip__status">
                  <StatusIcon label={d.label} />
                  <span>{LABEL_TEXT[d.label]}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
