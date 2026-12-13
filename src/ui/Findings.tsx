import { useEffect } from 'react';
import { DISPLAY_ORDER, type DecisionKey, type Finding, type Label, type Review } from '../engine';
import { EditorStepNav } from './EditorStepNav';
import { FindingItem } from './FindingItem';
import { prefersReducedMotion } from '../utils/motion';
import { StatusIcon } from './Icons';

interface FindingsProps {
  review: Review;
  draftQuestionTexts?: Set<string>;
  activeFilter: 'all' | Label;
  selectedFindingId: string | null;
  focusFindingSeq: number;
  focusDecision: { key: DecisionKey; seq: number } | null;
  isActiveTab: boolean;
  onSetFilter: (filter: 'all' | Label) => void;
  onSelectQuote: (findingId: string, offset: number, originId: string) => void;
  onConfirmFinding: (findingId: string) => void;
  onDismissFinding: (findingId: string) => void;
  onUndoFinding: (findingId: string) => void;
  onEditInBrief: (decision: DecisionKey) => void;
  onPointToIt?: (decision: DecisionKey) => void;
  onAddQuestion?: (text: string) => void;
  onBackToQuestions?: () => void;
  onFinishReview?: () => void;
  /** Decisions settled after the review (by the person or Let AI decide), shown on their finding groups. */
  resolutions?: Partial<Record<DecisionKey, { text: string; by: string; status?: 'ai' | 'you' }>>;
}

const LABEL_WORD: Record<Label, string> = {
  confirmed: 'Confirmed',
  unclear: 'Unclear',
  missing: 'Missing',
};

function effectiveLabel(f: Finding): Label {
  return f.userConfirmed ? 'confirmed' : f.label;
}

export function Findings({
  review,
  draftQuestionTexts,
  activeFilter,
  selectedFindingId,
  focusFindingSeq,
  focusDecision,
  isActiveTab,
  onSetFilter,
  onSelectQuote,
  onConfirmFinding,
  onDismissFinding,
  onUndoFinding,
  onEditInBrief,
  onPointToIt,
  onAddQuestion,
  onBackToQuestions,
  onFinishReview,
  resolutions,
}: FindingsProps) {
  useEffect(() => {
    if (!isActiveTab || focusFindingSeq === 0 || !selectedFindingId) return;
    const frame = window.requestAnimationFrame(() => {
      const el = document.getElementById(`finding-${selectedFindingId}`);
      if (el) {
        if (typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ behavior: prefersReducedMotion() ? 'instant' : 'smooth', block: 'nearest' });
        }
        el.focus();
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isActiveTab, focusFindingSeq, selectedFindingId]);

  useEffect(() => {
    if (!isActiveTab || !focusDecision) return;
    const frame = window.requestAnimationFrame(() => {
      const heading = document.getElementById(`decision-heading-${focusDecision.key}`);
      if (heading) {
        if (typeof heading.scrollIntoView === 'function') {
          heading.scrollIntoView({ behavior: prefersReducedMotion() ? 'instant' : 'smooth', block: 'nearest' });
        }
        heading.focus();
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isActiveTab, focusDecision]);

  const activeCounts = {
    all: review.findings.filter((f) => !f.dismissed).length,
    confirmed: review.findings.filter((f) => !f.dismissed && effectiveLabel(f) === 'confirmed').length,
    unclear: review.findings.filter((f) => !f.dismissed && effectiveLabel(f) === 'unclear').length,
    missing: review.findings.filter((f) => !f.dismissed && effectiveLabel(f) === 'missing').length,
  };

  const questionsByDecision = new Map(review.questions.map((q) => [q.decision, q]));
  const decisionsByKey = new Map(review.decisions.map((d) => [d.key, d]));
  const reviewGroupFindings = review.findings.filter((f) => {
    if (f.kind !== 'review') return false;
    if (f.dismissed) return true;
    return activeFilter === 'all' || effectiveLabel(f) === activeFilter;
  });
  const activeReviewFindings = reviewGroupFindings.filter((f) => !f.dismissed);
  const reviewGroupLabel: Label =
    activeReviewFindings.length > 0 && activeReviewFindings.every((f) => effectiveLabel(f) === 'confirmed')
      ? 'confirmed'
      : 'unclear';
  const hideReviewCardBadge =
    reviewGroupFindings.length === 1 &&
    !reviewGroupFindings[0]!.dismissed &&
    effectiveLabel(reviewGroupFindings[0]!) === reviewGroupLabel;

  return (
    <section id="findings-section" className="result-section" aria-labelledby="findings-heading">
      <div className="pane-head">
        <h2 id="findings-heading" tabIndex={-1}>Findings and evidence</h2>
        <span className="pane-head__meta">Select any quote to highlight it in the original request</span>
      </div>

      <div className="filter-bar" role="group" aria-label="Filter findings by status">
        {(
          [
            ['all', 'All', activeCounts.all],
            ['confirmed', 'Confirmed', activeCounts.confirmed],
            ['unclear', 'Unclear', activeCounts.unclear],
            ['missing', 'Missing', activeCounts.missing],
          ] as const
        ).map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            className="filter-btn"
            aria-pressed={activeFilter === key}
            data-empty={count === 0 ? 'true' : undefined}
            onClick={() => onSetFilter(key)}
          >
            {label} (<span className="agate">{count}</span>)
          </button>
        ))}
      </div>

      {activeFilter !== 'all' && activeCounts[activeFilter] === 0 ? (
        <div className="filter-empty" role="status">
          <span>No {LABEL_WORD[activeFilter].toLowerCase()} findings in this review.</span>
          <button
            type="button"
            className="btn btn--quiet"
            onClick={(event) => {
              event.currentTarget.closest('section')?.querySelector<HTMLButtonElement>('.filter-btn')?.focus();
              onSetFilter('all');
            }}
          >
            Show all findings
          </button>
        </div>
      ) : null}

      {reviewGroupFindings.length > 0 ? (
        <div id="decision-review" className="decision-group">
          <div className="decision-group__head">
            <h3 id="decision-heading-review" tabIndex={-1} className="decision-group__title">
              Needs your review
            </h3>
            <span className={`status-badge status-badge--${reviewGroupLabel}`}>
              <StatusIcon label={reviewGroupLabel} />
              <span>{LABEL_WORD[reviewGroupLabel]}</span>
            </span>
          </div>

          <ul className="finding-list">
            {reviewGroupFindings.map((f) => (
              <FindingItem
                key={f.id}
                finding={f}
                isSelected={selectedFindingId === f.id}
                hideStatusBadge={hideReviewCardBadge}
                openQuestionText={questionsByDecision.get(f.decision)?.text}
                draftQuestionTexts={draftQuestionTexts}
                onSelectQuote={onSelectQuote}
                onConfirmFinding={onConfirmFinding}
                onDismissFinding={onDismissFinding}
                onUndoFinding={onUndoFinding}
                onEditInBrief={onEditInBrief}
                onPointToIt={onPointToIt}
                onAddQuestion={onAddQuestion}
              />
            ))}
          </ul>
        </div>
      ) : null}

      {DISPLAY_ORDER.map((key) => {
        const decision = decisionsByKey.get(key);
        if (!decision) return null;

        const groupFindings = review.findings.filter((f) => {
          if (f.kind === 'review') return false;
          if (f.decision !== key) return false;
          if (f.dismissed) return true;
          return activeFilter === 'all' || effectiveLabel(f) === activeFilter;
        });

        if (groupFindings.length === 0) return null;
        const openQuestion = questionsByDecision.get(key);
        const resolved = decision.label !== 'confirmed' ? resolutions?.[key] : undefined;
        const hideCardBadge =
          groupFindings.length === 1 &&
          !groupFindings[0]!.dismissed &&
          effectiveLabel(groupFindings[0]!) === decision.label;

        return (
          <div key={key} id={`decision-${key}`} className="decision-group">
            <div className="decision-group__head">
              <h3 id={`decision-heading-${key}`} tabIndex={-1} className="decision-group__title">
                {decision.title}
              </h3>
              {resolved ? (
                resolved.status === 'ai' ? (
                  <span className="status-badge status-badge--unclear">
                    <StatusIcon label="unclear" />
                    <span>AI assumption</span>
                  </span>
                ) : (
                  <span className="status-badge status-badge--decided">
                    <span aria-hidden="true">✓</span>
                    <span>Decided</span>
                  </span>
                )
              ) : (
                <span className={`status-badge status-badge--${decision.label}`}>
                  <StatusIcon label={decision.label} />
                  <span>{LABEL_WORD[decision.label]}</span>
                </span>
              )}
            </div>
            {resolved ? (
              <p className="decision-group__resolved">
                <span className="decision-group__resolved-text">Now: {resolved.text}</span>
                <span className={`tag tag--${resolved.status ?? 'ai'}`}>{resolved.by}</span>
                <span className="decision-group__resolved-was">Was {LABEL_WORD[decision.label].toLowerCase()} in the client’s words.</span>
              </p>
            ) : null}

            <ul className="finding-list">
              {groupFindings.map((f) => (
                <FindingItem
                  key={f.id}
                  finding={f}
                  isSelected={selectedFindingId === f.id}
                  hideStatusBadge={hideCardBadge}
                  openQuestionText={openQuestion?.text}
                  draftQuestionTexts={draftQuestionTexts}
                  onSelectQuote={onSelectQuote}
                  onConfirmFinding={onConfirmFinding}
                  onDismissFinding={onDismissFinding}
                  onUndoFinding={onUndoFinding}
                  onEditInBrief={onEditInBrief}
                  onPointToIt={onPointToIt}
                  onAddQuestion={onAddQuestion}
                />
              ))}
            </ul>
          </div>
        );
      })}

      {onFinishReview ? (
        <EditorStepNav
          step={4}
          back={onBackToQuestions ? { label: 'Back to client questions', onClick: onBackToQuestions } : undefined}
          next={{ label: 'Finish review', onClick: onFinishReview }}
          hint="then copy or export the brief"
        />
      ) : null}
    </section>
  );
}
