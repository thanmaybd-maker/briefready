import { useMemo } from 'react';
import { META, type Finding, type Review } from '../engine';
import { buildLedgerRuns } from '../utils/ledgerRuns';

interface ProofLedgerProps {
  review: Review;
  selectedFindingId: string | null;
  returnToFindingId: string | null;
  returnLabel?: string;
  mobileExpanded?: boolean;
  onCloseMobile?: () => void;
  onSelectFinding: (id: string) => void;
  onBackToFinding: (id: string) => void;
}

const KIND_ORDER: Record<string, number> = {
  conflict: 0,
  tension: 1,
  alternative: 2,
  hedge: 3,
  vague: 4,
  exclusion: 5,
  item: 6,
};

function orderCoveringIds(
  findingIds: string[],
  findingsById: Map<string, Finding>,
): string[] {
  return [...findingIds].sort((a, b) => {
    const fa = findingsById.get(a);
    const fb = findingsById.get(b);
    if (!fa || !fb) return 0;
    const ua = !fa.userConfirmed && fa.label === 'unclear' ? 0 : 1;
    const ub = !fb.userConfirmed && fb.label === 'unclear' ? 0 : 1;
    if (ua !== ub) return ua - ub;
    return (KIND_ORDER[fa.kind] ?? 9) - (KIND_ORDER[fb.kind] ?? 9);
  });
}

function accessibleQuoteLabel(
  orderedIds: string[],
  findingsById: Map<string, Finding>,
): string {
  const parts = orderedIds
    .map((id) => findingsById.get(id))
    .filter((f): f is Finding => Boolean(f))
    .map((f) => {
      const status = f.userConfirmed ? 'Confirmed' : f.label === 'unclear' ? 'Unclear' : 'Confirmed';
      return `${status}: ${f.value}, ${META[f.decision].title}`;
    });
  return parts.length > 0 ? parts.join('; ') : 'Highlighted request wording';
}

export function ProofLedger({
  review,
  selectedFindingId,
  returnToFindingId,
  returnLabel = 'Back to finding',
  mobileExpanded = false,
  onCloseMobile,
  onSelectFinding,
  onBackToFinding,
}: ProofLedgerProps) {
  const runs = useMemo(
    () => buildLedgerRuns(review.request, review.findings, review.speakers),
    [review.request, review.findings, review.speakers],
  );

  const findingsById = useMemo(
    () => new Map(review.findings.map((f) => [f.id, f])),
    [review.findings],
  );

  let seenSelected = false;

  return (
    <section
      id="proof-ledger"
      className={`pane-ledger${mobileExpanded ? '' : ' pane-ledger--collapsed'}`}
      aria-labelledby="ledger-heading"
    >
      <div className="proof-well">
        <div className="proof-well__head">
          <h2 id="ledger-heading" tabIndex={-1}>
            Original request
          </h2>
          <div className="proof-well__legend">
            <span className="legend-swatch">
              <span className="legend-bar legend-bar--confirmed" aria-hidden="true" />
              <span>Confirmed</span>
            </span>
            <span className="legend-swatch">
              <span className="legend-bar legend-bar--unclear" aria-hidden="true" />
              <span>Unclear</span>
            </span>
            {returnToFindingId ? (
              <button
                type="button"
                className="btn btn--link"
                onClick={() => onBackToFinding(returnToFindingId)}
              >
                {returnLabel}
              </button>
            ) : null}
            {mobileExpanded && onCloseMobile ? (
              <button
                type="button"
                className="btn btn--quiet mobile-only-bar"
                onClick={onCloseMobile}
              >
                Hide original
              </button>
            ) : null}
          </div>
        </div>

        <p className="proof-text">
          {runs.map((run) => {
            if (run.isSpeaker) {
              return (
                <span key={run.key} className="ledger-speaker">
                  {run.text}
                </span>
              );
            }
            if (run.label === null || run.findingIds.length === 0) {
              return <span key={run.key}>{run.text}</span>;
            }

            const orderedIds = orderCoveringIds(run.findingIds, findingsById);
            const isSelected = Boolean(
              selectedFindingId && orderedIds.includes(selectedFindingId),
            );
            const anchorId =
              isSelected && !seenSelected ? 'selected-ledger-span' : undefined;
            if (isSelected) seenSelected = true;

            const currentIdx = selectedFindingId ? orderedIds.indexOf(selectedFindingId) : -1;
            const targetId =
              currentIdx >= 0 && orderedIds.length > 1
                ? orderedIds[(currentIdx + 1) % orderedIds.length]!
                : orderedIds[0]!;

            return (
              <button
                key={run.key}
                id={anchorId}
                type="button"
                className="quote-btn"
                aria-label={accessibleQuoteLabel(orderedIds, findingsById)}
                aria-pressed={isSelected}
                onClick={() => onSelectFinding(targetId)}
              >
                <mark
                  className={`quote-mark quote-mark--${run.label}${
                    isSelected ? ' quote-mark--active' : ''
                  }`}
                >
                  {run.text}
                </mark>
              </button>
            );
          })}
        </p>
      </div>
    </section>
  );
}
