import { useEffect } from 'react';
import { DISPLAY_ORDER, type DecisionKey, type Draft, type Finding, type Label, type Review } from '../engine';
import { DEFAULT_MISSING_QUESTIONS } from '../utils/formatters';
import { decisionChanges, type DecisionChange } from './changes';
import { EditorStepNav } from './EditorStepNav';
import { FindingItem } from './FindingItem';
import { prefersReducedMotion } from '../utils/motion';
import { StatusIcon } from './Icons';

interface FindingsProps {
  review: Review;
  draft?: Draft;
  reviewChecklistIds?: Record<string, string>;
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
  onSaveAnswer?: (
    decision: DecisionKey,
    answer: string,
    meta?: { questionId?: string; findingId?: string; kind?: Finding['kind'] },
  ) => void;
  onClarifyReview?: (findingId: string, text: string) => void;
  onAskClient?: (decision: DecisionKey, suggestedText?: string) => void;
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
  draft,
  reviewChecklistIds,
  draftQuestionTexts: passedQuestionTexts,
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
  onSaveAnswer,
  onClarifyReview,
  onAskClient,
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
  const draftQuestionTexts = passedQuestionTexts ?? (
    draft ? new Set(draft.questions.map((q) => q.text.trim().toLowerCase())) : undefined
  );
  const draftQuestionsByDecision = new Map(
    (draft?.questions ?? [])
      .filter((q) => q.decision !== null && q.text.trim())
      .map((q) => [q.decision!, q] as const),
  );
  const liveChangesByKey = draft
    ? new Map<DecisionKey, DecisionChange>(decisionChanges(draft, review).map((c) => [c.key, c]))
    : null;
  const checklistById = new Map((draft?.checklist ?? []).map((c) => [c.id, c] as const));
  const clarificationForFinding = (findingId: string): string | undefined => {
    const cid = reviewChecklistIds?.[findingId];
    return cid ? checklistById.get(cid)?.text : undefined;
  };
  const reviewGroupFindings = review.findings.filter((f) => {
    if (f.kind !== 'review') return false;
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
            {reviewGroupFindings.map((f) => {
              const q = draftQuestionsByDecision.get(f.decision) ?? questionsByDecision.get(f.decision);
              return (
                <FindingItem
                  key={f.id}
                  finding={f}
                  isSelected={selectedFindingId === f.id}
                  hideStatusBadge={hideReviewCardBadge}
                  openQuestionId={q?.id}
                  openQuestionText={q?.text}
                  draftQuestionTexts={draftQuestionTexts}
                  clarificationText={clarificationForFinding(f.id)}
                  onSelectQuote={onSelectQuote}
                  onConfirmFinding={onConfirmFinding}
                  onDismissFinding={onDismissFinding}
                  onUndoFinding={onUndoFinding}
                  onEditInBrief={onEditInBrief}
                  onPointToIt={onPointToIt}
                  onAddQuestion={onAddQuestion}
                  onSaveAnswer={onSaveAnswer}
                  onClarifyReview={onClarifyReview}
                  onAskClient={onAskClient}
                />
              );
            })}
          </ul>
        </div>
      ) : null}

      {DISPLAY_ORDER.map((key) => {
        const decision = decisionsByKey.get(key);
        if (!decision) return null;

        const groupFindings = review.findings.filter((f) => {
          if (f.kind === 'review') return false;
          if (f.decision !== key) return false;
          return activeFilter === 'all' || effectiveLabel(f) === activeFilter;
        });

        if (groupFindings.length === 0) return null;
        const openQuestion = draftQuestionsByDecision.get(key) ?? questionsByDecision.get(key);
        const liveChange = liveChangesByKey?.get(key);
        const draftField = draft?.fields.find((f) => f.key === key);
        const reopenedInDraft = Boolean(decision.label === 'confirmed' && liveChange?.now.status === 'open');
        const editedConfirmedInDraft = Boolean(
          decision.label === 'confirmed' &&
            liveChange &&
            liveChange.now.status !== 'open' &&
            (liveChange.before.text !== liveChange.now.text || draftField?.edited || draftField?.customWording || draftField?.answeredInReview),
        );
        const liveResolution = liveChange && liveChange.now.status !== 'open'
          ? {
              text: liveChange.now.text,
              by: liveChange.now.by,
              status: (liveChange.now.status === 'ai' ? 'ai' : liveChange.now.status === 'client' ? 'client' : 'you') as 'ai' | 'you' | 'client',
            }
          : undefined;
        const resolved = decision.label !== 'confirmed'
          ? (resolutions?.[key] ?? (liveResolution && liveResolution.status !== 'client' ? { text: liveResolution.text, by: liveResolution.by, status: liveResolution.status } : undefined))
          : undefined;
        const suggestedNextQuestion = openQuestion?.text ?? DEFAULT_MISSING_QUESTIONS[key];
        const suggestedAlreadyAdded = Boolean(
          suggestedNextQuestion && draftQuestionTexts?.has(suggestedNextQuestion.trim().toLowerCase()),
        );
        const hideCardBadge =
          !reopenedInDraft &&
          groupFindings.length === 1 &&
          !groupFindings[0]!.dismissed &&
          effectiveLabel(groupFindings[0]!) === decision.label;

        return (
          <div key={key} id={`decision-${key}`} className="decision-group">
            <div className="decision-group__head">
              <h3 id={`decision-heading-${key}`} tabIndex={-1} className="decision-group__title">
                {decision.title}
              </h3>
              {reopenedInDraft ? (
                <span className="status-badge status-badge--unclear">
                  <StatusIcon label="unclear" />
                  <span>Still open</span>
                </span>
              ) : resolved ? (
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
            {reopenedInDraft && liveChange ? (
              <div className="decision-group__resolved" role="status">
                <span className="decision-group__resolved-text">
                  Now open:{' '}
                  {liveChange.statusLabel === 'Moved to later'
                    ? 'moved to Later — nothing confirmed for launch scope.'
                    : liveChange.statusLabel === 'Removed'
                      ? 'removed from launch scope.'
                      : 'cleared in your draft.'}
                </span>
                <span className="tag tag--open">{liveChange.statusLabel}</span>
                {suggestedNextQuestion ? (
                  <span className="decision-group__resolved-was">
                    Suggested next question: {suggestedNextQuestion}
                    {onAddQuestion && !suggestedAlreadyAdded ? (
                      <>
                        {' '}
                        <button
                          type="button"
                          className="btn btn--link btn--small"
                          onClick={() => onAddQuestion(suggestedNextQuestion)}
                        >
                          + Add to questions
                        </button>
                      </>
                    ) : null}
                  </span>
                ) : null}
              </div>
            ) : editedConfirmedInDraft && liveChange ? (
              <p className="decision-group__resolved">
                <span className="decision-group__resolved-text">Now in brief: {liveChange.now.text}</span>
                <span className={`tag tag--${liveChange.now.status}`}>{liveChange.now.by}</span>
                <span className="decision-group__resolved-was">Original client quote remains preserved below.</span>
              </p>
            ) : resolved ? (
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
                  openQuestionId={openQuestion?.id}
                  openQuestionText={openQuestion?.text}
                  draftQuestionTexts={draftQuestionTexts}
                  resolvedAnswer={resolved ?? liveResolution}
                  clarificationText={clarificationForFinding(f.id)}
                  onSelectQuote={onSelectQuote}
                  onConfirmFinding={onConfirmFinding}
                  onDismissFinding={onDismissFinding}
                  onUndoFinding={onUndoFinding}
                  onEditInBrief={onEditInBrief}
                  onPointToIt={onPointToIt}
                  onAddQuestion={onAddQuestion}
                  onSaveAnswer={onSaveAnswer}
                  onClarifyReview={onClarifyReview}
                  onAskClient={onAskClient}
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
