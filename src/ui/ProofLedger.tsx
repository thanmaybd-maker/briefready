import { useEffect, useMemo, useRef, useState } from 'react';
import { META, type DecisionKey, type Finding, type Review } from '../engine';
import { buildLedgerRuns } from '../utils/ledgerRuns';

interface ProofLedgerProps {
  review: Review;
  selectedFindingId: string | null;
  returnToFindingId: string | null;
  returnLabel?: string;
  mobileExpanded?: boolean;
  pointingDecision?: DecisionKey | null;
  onApplyPointedText?: (decision: DecisionKey, text: string) => void;
  onCancelPointing?: () => void;
  onCloseMobile?: () => void;
  onSelectFinding: (id: string) => void;
  onBackToFinding: (id: string) => void;
}

const CONTEXT_TOOLTIP = 'Mentioned as reference or current state, not scope';

const KIND_ORDER: Record<string, number> = {
  conflict: 0,
  tension: 1,
  alternative: 2,
  review: 3,
  hedge: 4,
  vague: 5,
  exclusion: 6,
  item: 7,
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

function readSelectionInside(container: HTMLElement | null): string {
  if (typeof window === 'undefined' || !container) return '';
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed) return '';
  const text = sel.toString().trim();
  if (!text) return '';
  const anchor = sel.anchorNode;
  const focus = sel.focusNode;
  if (anchor && container.contains(anchor) && focus && container.contains(focus)) {
    return text;
  }
  return '';
}

export function ProofLedger({
  review,
  selectedFindingId,
  returnToFindingId,
  returnLabel = 'Back to finding',
  mobileExpanded = false,
  pointingDecision = null,
  onApplyPointedText,
  onCancelPointing,
  onCloseMobile,
  onSelectFinding,
  onBackToFinding,
}: ProofLedgerProps) {
  const textRef = useRef<HTMLParagraphElement>(null);
  const [capturedSelection, setCapturedSelection] = useState('');

  useEffect(() => {
    setCapturedSelection('');
  }, [pointingDecision, review.request]);

  useEffect(() => {
    if (!pointingDecision || typeof document === 'undefined') return;
    const syncSelection = () => {
      const text = readSelectionInside(textRef.current);
      if (text) setCapturedSelection(text);
    };
    document.addEventListener('selectionchange', syncSelection);
    return () => document.removeEventListener('selectionchange', syncSelection);
  }, [pointingDecision]);

  const runs = useMemo(
    () => buildLedgerRuns(review.request, review.findings, review.speakers, review.clauses),
    [review.request, review.findings, review.speakers, review.clauses],
  );

  const findingsById = useMemo(
    () => new Map(review.findings.map((f) => [f.id, f])),
    [review.findings],
  );

  const handleCapture = () => {
    if (!pointingDecision) return;
    const text = readSelectionInside(textRef.current);
    if (text) setCapturedSelection(text);
  };

  const handleApplyPointed = () => {
    if (!pointingDecision || !onApplyPointedText) return;
    const live = readSelectionInside(textRef.current);
    const chosen = live || capturedSelection;
    if (!chosen) return;
    onApplyPointedText(pointingDecision, chosen);
    setCapturedSelection('');
  };

  let seenSelected = false;

  return (
    <section
      id="proof-ledger"
      className={`pane-ledger${mobileExpanded || pointingDecision ? '' : ' pane-ledger--collapsed'}`}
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

        {pointingDecision ? (
          <div className="pointing-banner" role="region" aria-label="Point to text in original request">
            <p className="pointing-banner__text">
              Select text below to fill <strong>{META[pointingDecision].title}</strong> in your draft
              {capturedSelection ? `: “${capturedSelection}”` : '.'}
            </p>
            <div className="pointing-banner__actions">
              <button
                type="button"
                className="btn btn--secondary"
                disabled={!capturedSelection}
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleApplyPointed}
              >
                Use selected text
              </button>
              {onCancelPointing ? (
                <button type="button" className="btn btn--quiet" onClick={onCancelPointing}>
                  Cancel
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        <p
          ref={textRef}
          className="proof-text"
          onMouseUp={handleCapture}
          onKeyUp={handleCapture}
        >
          {runs.map((run) => {
            if (run.isSpeaker) {
              return (
                <span key={run.key} className="ledger-speaker">
                  {run.text}
                </span>
              );
            }
            if (run.label === null || run.findingIds.length === 0) {
              if (run.isContext) {
                return (
                  <span key={run.key} className="ledger-context" title={CONTEXT_TOOLTIP}>
                    {run.text}
                  </span>
                );
              }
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
