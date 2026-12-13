import { useEffect, useMemo, useRef, useState } from 'react';
import { META, type Conversation, type DecisionKey, type Finding, type Review, type SourceSpan, type SpanDoc } from '../engine';
import { buildDocumentRuns, buildLedgerRuns, type DocumentSpanInput } from '../utils/ledgerRuns';

interface ProofLedgerProps {
  review?: Review;
  selectedFindingId?: string | null;
  selectedId?: string | null;
  returnToFindingId?: string | null;
  returnLabel?: string;
  mobileExpanded?: boolean;
  pointingDecision?: DecisionKey | null;
  conversation?: Conversation | null;
  docTexts?: Record<string, string>;
  speakers?: SourceSpan[];
  clauses?: Review['clauses'];
  findings?: Finding[];
  focusSeq?: number;
  activeDoc?: SpanDoc;
  onSelectDoc?: (doc: SpanDoc) => void;
  onApplyPointedText?: (decision: DecisionKey, text: string) => void;
  onCancelPointing?: () => void;
  onCloseMobile?: () => void;
  onSelectFinding: (id: string) => void;
  onBackToFinding?: (id: string) => void;
  onVisitSpan?: (offset: number) => void;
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
  const text = sel.toString().replace(/\s+/g, ' ').trim();
  if (!text) return '';
  const anchor = sel.anchorNode;
  const focus = sel.focusNode;
  if (anchor && container.contains(anchor) && focus && container.contains(focus)) {
    return text.slice(0, 400);
  }
  // If user dragged slightly past the paragraph edge, allow range intersection inside container.
  if (sel.rangeCount > 0) {
    const range = sel.getRangeAt(0);
    if (typeof range.intersectsNode === 'function' && range.intersectsNode(container) && (container.contains(anchor) || container.contains(focus))) {
      return text.slice(0, 400);
    }
  }
  return '';
}

export function ProofLedger({
  review: rawReview,
  selectedFindingId: rawSelectedFindingId,
  selectedId,
  returnToFindingId = null,
  returnLabel = 'Back to finding',
  mobileExpanded = false,
  pointingDecision = null,
  conversation = null,
  docTexts,
  speakers,
  clauses,
  findings,
  activeDoc = 'request',
  onSelectDoc,
  onApplyPointedText,
  onCancelPointing,
  onCloseMobile,
  onSelectFinding,
  onBackToFinding = () => undefined,
  onVisitSpan,
}: ProofLedgerProps) {
  const review = useMemo<Review>(() => {
    if (rawReview) return rawReview;
    return {
      request: docTexts?.request ?? '',
      findings: findings ?? [],
      speakers: speakers ?? [],
      clauses: clauses ?? [],
      replies: Object.entries(docTexts ?? {})
        .filter(([k]) => k.startsWith('reply-'))
        .map(([k, text]) => ({ index: Number(k.slice(6)) || 1, text })),
    } as Review;
  }, [rawReview, docTexts, findings, speakers, clauses]);
  const selectedFindingId = rawSelectedFindingId ?? selectedId ?? null;
  const textRef = useRef<HTMLParagraphElement>(null);
  const applyingRef = useRef(false);
  const onCancelRef = useRef(onCancelPointing);
  onCancelRef.current = onCancelPointing;
  const [capturedSelection, setCapturedSelection] = useState('');

  useEffect(() => {
    setCapturedSelection(pointingDecision ? readSelectionInside(textRef.current) : '');
    applyingRef.current = false;
  }, [pointingDecision, review.request, activeDoc]);

  useEffect(() => {
    if (!pointingDecision || typeof document === 'undefined') return;
    const syncSelection = () => {
      if (applyingRef.current) return;
      if (document.activeElement instanceof Element && document.activeElement.closest('.pointing-banner')) return;
      const text = readSelectionInside(textRef.current);
      setCapturedSelection(text);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancelRef.current?.();
      }
    };
    document.addEventListener('selectionchange', syncSelection);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('selectionchange', syncSelection);
      document.removeEventListener('keydown', onKey);
    };
  }, [pointingDecision]);

  const replies = conversation?.replies ?? review.replies ?? [];
  const activeReply = activeDoc !== 'request'
    ? replies.find((r) => `reply-${r.index}` === activeDoc) ?? null
    : null;

  const runs = useMemo(
    () => buildLedgerRuns(review.request, review.findings, review.speakers, review.clauses),
    [review.request, review.findings, review.speakers, review.clauses],
  );

  const replyDocRuns = useMemo(() => {
    if (!activeReply) return null;
    const spanInputs: DocumentSpanInput[] = [];
    for (const f of review.findings) {
      if (f.dismissed || f.kind === 'missing') continue;
      for (const sp of f.spans) {
        if (sp.doc !== activeDoc) continue;
        spanInputs.push({
          itemId: f.id,
          start: sp.start,
          end: sp.end,
          label: f.kind === 'conflict' ? 'conflict' : !f.userConfirmed && f.label === 'unclear' ? 'unclear' : 'confirmed',
          title: `${META[f.decision].title}: ${f.value}`,
        });
      }
    }
    return buildDocumentRuns(activeReply.text, spanInputs);
  }, [activeDoc, activeReply, review.findings]);

  const findingsById = useMemo(
    () => new Map(review.findings.map((f) => [f.id, f])),
    [review.findings],
  );

  const hasConflict = useMemo(
    () => review.findings.some((f) => f.kind === 'conflict' && !f.dismissed),
    [review.findings],
  );

  const handleCapture = () => {
    if (!pointingDecision) return;
    setCapturedSelection(readSelectionInside(textRef.current));
  };

  const handleApplyPointed = () => {
    if (!pointingDecision || !onApplyPointedText) return;
    const live = readSelectionInside(textRef.current);
    const chosen = live || capturedSelection;
    applyingRef.current = false;
    if (!chosen) return;
    onApplyPointedText(pointingDecision, chosen);
    setCapturedSelection('');
  };

  const selectedSpans = selectedFindingId ? findingsById.get(selectedFindingId)?.spans ?? [] : [];
  let seenSelected = false;

  return (
    <section
      id="proof-ledger"
      className={`pane-ledger${mobileExpanded || pointingDecision ? '' : ' pane-ledger--collapsed'}`}
      aria-labelledby="ledger-heading"
    >
      <div className="proof-well">
        <div className={`proof-well__head${returnToFindingId ? ' proof-well__head--tracing' : ''}`}>
          <h2 id="ledger-heading" tabIndex={-1}>
            {activeReply ? `Client reply ${activeReply.index}` : 'Original request'}
          </h2>
          {replies.length > 0 && onSelectDoc ? (
            <div className="proof-doc-chips" role="group" aria-label="Conversation messages">
              <button
                type="button"
                className={`chip-btn${activeDoc === 'request' ? ' chip-btn--active' : ''}`}
                aria-pressed={activeDoc === 'request'}
                onClick={() => onSelectDoc('request')}
              >
                Request
              </button>
              {replies.map((r) => {
                const docId: SpanDoc = `reply-${r.index}`;
                return (
                  <button
                    key={docId}
                    type="button"
                    className={`chip-btn${activeDoc === docId ? ' chip-btn--active' : ''}`}
                    aria-pressed={activeDoc === docId}
                    onClick={() => onSelectDoc(docId)}
                  >
                    Reply {r.index}
                  </button>
                );
              })}
            </div>
          ) : null}
          <div className="proof-well__legend">
            <span className="legend-swatch">
              <span className="legend-bar legend-bar--confirmed" aria-hidden="true" />
              <span>Confirmed</span>
            </span>
            <span className="legend-swatch">
              <span className="legend-bar legend-bar--unclear" aria-hidden="true" />
              <span>Unclear</span>
            </span>
            {hasConflict ? (
              <span className="legend-swatch">
                <span className="legend-bar legend-bar--conflict" aria-hidden="true" />
                <span>Conflict</span>
              </span>
            ) : null}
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
          {selectedSpans.length > 1 && onVisitSpan ? (
            <div className="proof-well__legend" role="group" aria-label="Cited quotes">
              {selectedSpans.map((span, index) => (
                <button
                  key={`${span.doc}-${span.start}-${span.end}-${index}`}
                  type="button"
                  className="btn btn--quiet"
                  onClick={() => {
                    if (span.doc !== activeDoc && onSelectDoc) {
                      onSelectDoc(span.doc);
                      window.requestAnimationFrame(() => onVisitSpan(span.start));
                    } else {
                      onVisitSpan(span.start);
                    }
                  }}
                >
                  Quote {index + 1} of {selectedSpans.length}
                </button>
              ))}
            </div>
          ) : null}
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
                onPointerDown={() => { applyingRef.current = true; }}
                onMouseDown={(e) => { applyingRef.current = true; e.preventDefault(); }}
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
          dir="auto"
          onMouseUp={handleCapture}
          onKeyUp={handleCapture}
        >
          {replyDocRuns
            ? replyDocRuns.map((run) => {
                if (run.isSpeaker) {
                  return (
                    <span key={run.key} className="ledger-speaker">
                      {run.text}
                    </span>
                  );
                }
                if (!run.label || run.itemIds.length === 0) {
                  return <span key={run.key}>{run.text}</span>;
                }
                const targetId = run.itemIds[0]!;
                const isSelected = Boolean(selectedFindingId && run.itemIds.includes(selectedFindingId));
                const anchorId = isSelected && !seenSelected ? 'selected-ledger-span' : undefined;
                if (isSelected) seenSelected = true;
                return (
                  <span
                    key={run.key}
                    id={anchorId}
                    role="button"
                    tabIndex={0}
                    className="quote-btn"
                    aria-label={`${run.text}: ${run.titles.join('; ')}`}
                    aria-pressed={isSelected}
                    data-quote-start={run.start}
                    data-quote-end={run.end}
                    onClick={() => onSelectFinding(targetId)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        onSelectFinding(targetId);
                      }
                    }}
                  >
                    <mark
                      className={`quote-mark quote-mark--${run.label}${
                        isSelected ? ' quote-mark--active' : ''
                      }`}
                    >
                      {run.text}
                    </mark>
                  </span>
                );
              })
            : runs.map((run) => {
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

            const isConflict = orderedIds.some((id) => {
              const f = findingsById.get(id);
              return f?.kind === 'conflict' && !f.dismissed;
            });
            const currentIdx = selectedFindingId ? orderedIds.indexOf(selectedFindingId) : -1;
            const targetId =
              currentIdx >= 0 && orderedIds.length > 1
                ? orderedIds[(currentIdx + 1) % orderedIds.length]!
                : orderedIds[0]!;

            return (
              // A <span role="button">, not a <button>: a button always lays out as one block, so a quote that
              // wraps (a long phrase on a phone, or one that crosses the client's line break) would lift its
              // first line above the surrounding words. An inline span wraps with the sentence it belongs to.
              <span
                key={run.key}
                id={anchorId}
                role="button"
                tabIndex={0}
                className="quote-btn"
                aria-label={`${run.text}: ${accessibleQuoteLabel(orderedIds, findingsById)}`}
                aria-pressed={isSelected}
                data-quote-start={run.start}
                data-quote-end={run.end}
                onClick={() => onSelectFinding(targetId)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    onSelectFinding(targetId);
                  }
                }}
              >
                <mark
                  className={`quote-mark quote-mark--${run.label}${isConflict ? ' quote-mark--conflict' : ''}${
                    isSelected ? ' quote-mark--active' : ''
                  }`}
                >
                  {run.text}
                </mark>
              </span>
            );
          })}
        </p>
      </div>
    </section>
  );
}
