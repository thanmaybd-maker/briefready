import { useMemo } from 'react';
import { META, type Finding, type Review } from '../engine';
import { buildLedgerRuns } from '../utils/ledgerRuns';

interface ProofLedgerProps {
  review: Review;
  selectedFindingId: string | null;
  returnToFindingId: string | null;
  onSelectFinding: (id: string) => void;
  onBackToFinding: (id: string) => void;
}

function accessibleQuoteLabel(
  findingIds: string[],
  findingsById: Map<string, Finding>,
): string {
  const first = findingIds[0] ? findingsById.get(findingIds[0]) : undefined;
  if (!first) return 'Highlighted request wording';
  const status = first.userConfirmed ? 'Confirmed' : first.label === 'unclear' ? 'Unclear' : 'Confirmed';
  const decisionTitle = META[first.decision].title;
  return `${status}: ${first.value}, ${decisionTitle}`;
}

export function ProofLedger({
  review,
  selectedFindingId,
  returnToFindingId,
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
      className="pane-ledger"
      aria-labelledby="ledger-heading"
    >
      <div className="proof-well">
        <div className="proof-well__head">
          <h2 id="ledger-heading">Original request</h2>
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
                Back to finding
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

            const isSelected = Boolean(
              selectedFindingId && run.findingIds.includes(selectedFindingId),
            );
            const anchorId =
              isSelected && !seenSelected ? 'selected-ledger-span' : undefined;
            if (isSelected) seenSelected = true;

            // Prefer selecting the primary finding (unclear before confirmed if overlapping)
            const targetId =
              run.findingIds.find((id) => {
                const f = findingsById.get(id);
                return f && !f.userConfirmed && f.label === 'unclear';
              }) ?? run.findingIds[0]!;

            return (
              <button
                key={run.key}
                id={anchorId}
                type="button"
                className="quote-btn"
                aria-label={accessibleQuoteLabel(run.findingIds, findingsById)}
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
