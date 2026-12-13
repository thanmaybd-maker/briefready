import { useEffect, useState, type FormEvent } from 'react';
import { META, type DecisionKey, type Finding, type Label } from '../engine';
import {
  DEFAULT_MISSING_QUESTIONS,
  formatFindingReason,
  formatMissingCopy,
  splitInferredDate,
} from '../utils/formatters';
import { StatusIcon } from './Icons';

interface FindingItemProps {
  finding: Finding;
  isSelected: boolean;
  hideStatusBadge?: boolean;
  openQuestionId?: string;
  openQuestionText?: string;
  draftQuestionTexts?: Set<string>;
  resolvedAnswer?: { text: string; by: string; status?: 'ai' | 'you' | 'client' };
  clarificationText?: string;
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
}

const LABEL_WORD: Record<Label, string> = {
  confirmed: 'Confirmed',
  unclear: 'Unclear',
  missing: 'Missing',
};

function effectiveLabel(f: Finding): Label {
  return f.userConfirmed ? 'confirmed' : f.label;
}

function canConfirmDirectly(f: Finding): boolean {
  return (
    f.label === 'unclear' &&
    !f.userConfirmed &&
    f.kind !== 'conflict' &&
    f.kind !== 'tension' &&
    f.kind !== 'alternative'
  );
}

export function FindingItem({
  finding: f,
  isSelected,
  hideStatusBadge = false,
  openQuestionId,
  openQuestionText,
  draftQuestionTexts,
  resolvedAnswer,
  clarificationText,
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
}: FindingItemProps) {
  const [editingAnswer, setEditingAnswer] = useState(false);
  const [answerDraft, setAnswerDraft] = useState('');

  useEffect(() => {
    setEditingAnswer(false);
    setAnswerDraft('');
  }, [f.id]);

  const eff = effectiveLabel(f);
  const dateMeta = f.decision === 'deadline' ? splitInferredDate(f.value) : null;
  const primaryValue = dateMeta ? dateMeta.primary : f.value;

  if (f.dismissed) {
    return (
      <li id={`finding-${f.id}`} tabIndex={-1} className="finding-row">
        <div className="finding-row__badges">
          <span className="tag-inline">Dismissed: {primaryValue}</span>
          <button type="button" className="btn btn--quiet" onClick={() => onUndoFinding(f.id)}>
            Undo
          </button>
        </div>
      </li>
    );
  }

  const requiresManualResolution =
    f.label === 'unclear' &&
    (f.kind === 'conflict' || f.kind === 'tension' || f.kind === 'alternative');

  const missingCopy = formatMissingCopy(f.decision);
  const fallbackQuestion = f.kind === 'missing' && !openQuestionText ? DEFAULT_MISSING_QUESTIONS[f.decision] : null;
  const fallbackAlreadyAdded = Boolean(
    fallbackQuestion && draftQuestionTexts?.has(fallbackQuestion.trim().toLowerCase()),
  );
  const displayReason = f.kind === 'missing' ? missingCopy : formatFindingReason(f);
  const existingOwnerAnswer =
    f.kind === 'review'
      ? (clarificationText ?? '').trim()
      : resolvedAnswer && resolvedAnswer.status !== 'ai' && resolvedAnswer.status !== 'client'
        ? resolvedAnswer.text.trim()
        : '';
  const canInlineSave = f.kind === 'review' ? Boolean(onClarifyReview || onSaveAnswer) : Boolean(onSaveAnswer);
  const showAddAnswer = f.kind === 'missing';
  const showEditAnswer = eff === 'unclear' && f.kind !== 'missing';

  const openInlineEditor = () => {
    if (!canInlineSave) {
      onEditInBrief(f.decision);
      return;
    }
    setAnswerDraft(existingOwnerAnswer);
    setEditingAnswer(true);
  };

  const handleSaveInline = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = answerDraft.trim();
    if (!trimmed) return;
    if (f.kind === 'review' && onClarifyReview) {
      onClarifyReview(f.id, trimmed);
      if (openQuestionId && onSaveAnswer) {
        onSaveAnswer(f.decision, trimmed, { questionId: openQuestionId, findingId: f.id, kind: f.kind });
      }
    } else if (onSaveAnswer) {
      onSaveAnswer(f.decision, trimmed, { questionId: openQuestionId, findingId: f.id, kind: f.kind });
    }
    setEditingAnswer(false);
  };

  const hasSecondaryTags = Boolean(
    f.userConfirmed ||
      f.source === 'ai' ||
      (f.kind === 'review' && !f.userConfirmed) ||
      f.isExclusion ||
      f.kind === 'tension' ||
      f.kind === 'conflict' ||
      f.tentativeFiling,
  );
  const showBadgeRow = !hideStatusBadge || hasSecondaryTags;

  return (
    <li
      id={`finding-${f.id}`}
      tabIndex={-1}
      className={`finding-row finding-row--${eff}${isSelected ? ' finding-row--selected' : ''}`}
    >
      {showBadgeRow ? (
        <div className="finding-row__badges">
          {!hideStatusBadge ? (
            <span className={`status-badge status-badge--${eff}`}>
              <StatusIcon label={eff} />
              <span>{LABEL_WORD[eff]}</span>
            </span>
          ) : null}
          {f.kind === 'tension' ? <span className="tag-inline tag-inline--conflict">Implied conflict</span> : null}
          {f.kind === 'conflict' ? <span className="tag-inline tag-inline--conflict">Conflict</span> : null}
          {f.tentativeFiling ? <span className="tag-inline">Check section</span> : null}
          {f.userConfirmed ? <span className="tag-inline tag-inline--edited">Confirmed by you</span> : null}
          {f.source === 'ai' ? <span className="tag-inline">On-device AI</span> : null}
          {f.kind === 'review' && !f.userConfirmed ? <span className="tag-inline">Needs your review</span> : null}
          {f.isExclusion ? <span className="tag-inline">Exclusion</span> : null}
        </div>
      ) : null}

      <p className="finding-row__value">
        {hideStatusBadge ? <span className="visually-hidden">{LABEL_WORD[eff]}: </span> : null}
        {primaryValue}
      </p>
      {dateMeta?.inferredIso ? (
        <p className="inferred-date-note">
          {/\b(?:19|20)\d{2}\b/.test(dateMeta.primary) ? 'Calendar date: ' : 'Inferred calendar date: '}
          <span className="agate">{dateMeta.inferredIso}</span>
        </p>
      ) : null}

      <p className="finding-row__reason">{displayReason}</p>

      {existingOwnerAnswer ? (
        <p className="finding-row__owner-answer">
          <span className="tag-inline tag-inline--edited">Your answer</span>{' '}
          <span>{existingOwnerAnswer}</span>
        </p>
      ) : null}

      {f.kind === 'missing' && openQuestionText ? (
        <p className="finding-row__reason">Suggested question: {openQuestionText}</p>
      ) : null}

      {f.kind === 'missing' && fallbackQuestion ? (
        <p className="finding-row__reason">Suggested question: {fallbackQuestion}</p>
      ) : null}

      {f.spans.length > 0 ? (
        <div className="finding-quotes">
          {f.spans.map((span, idx) => (
            <button
              key={`${f.id}-sp-${idx}`}
              type="button"
              className="quote-pill-btn"
              id={`finding-source-${f.id}-${idx}`}
              onClick={(event) => onSelectQuote(f.id, span.start, event.currentTarget.id)}
            >
              &ldquo;{span.text}&rdquo;
            </button>
          ))}
        </div>
      ) : null}

      {editingAnswer ? (
        <form className="finding-row__inline-form" onSubmit={handleSaveInline}>
          <label htmlFor={`finding-answer-${f.id}`} className="finding-row__inline-label">
            Your answer for {f.kind === 'review' ? (f.spans[0]?.text ?? f.value) : META[f.decision].title}
          </label>
          <div className="finding-row__inline-controls">
            <input
              id={`finding-answer-${f.id}`}
              type="text"
              className="field-input"
              placeholder={
                f.kind === 'review'
                  ? 'Clarify what this means for the brief…'
                  : 'Write your answer (saved as Your answer, not a client quote)…'
              }
              value={answerDraft}
              autoFocus
              onChange={(e) => setAnswerDraft(e.target.value)}
            />
            <button type="submit" className="btn btn--secondary btn--small" disabled={!answerDraft.trim()}>
              Save answer
            </button>
            <button type="button" className="btn btn--quiet btn--small" onClick={() => setEditingAnswer(false)}>
              Cancel
            </button>
          </div>
          <p className="finding-row__inline-hint">
            Saved to your draft as Your answer — never fabricates a client quote.
          </p>
        </form>
      ) : null}

      {f.kind === 'missing' ? (
        <div className="finding-row__actions">
          {showAddAnswer ? (
            <button type="button" className="btn btn--quiet" onClick={openInlineEditor}>
              {existingOwnerAnswer ? 'Edit answer' : 'Add answer'}
            </button>
          ) : null}
          {onPointToIt ? (
            <button
              type="button"
              className="btn btn--quiet"
              onClick={() => onPointToIt(f.decision)}
            >
              Point to it
            </button>
          ) : null}
          {fallbackQuestion && onAddQuestion ? (
            fallbackAlreadyAdded ? (
              <span className="tag-inline tag-inline--edited">Added to questions</span>
            ) : (
              <button
                type="button"
                className="btn btn--quiet"
                onClick={() => onAddQuestion(fallbackQuestion)}
              >
                + Add to questions
              </button>
            )
          ) : null}
          {onAskClient && (openQuestionText || fallbackQuestion) ? (
            <button
              type="button"
              className="btn btn--quiet"
              onClick={() => onAskClient(f.decision, openQuestionText ?? fallbackQuestion ?? undefined)}
            >
              Ask client
            </button>
          ) : null}
        </div>
      ) : null}

      {f.kind !== 'missing' ? (
        <div className="finding-row__actions">
          {canConfirmDirectly(f) ? (
            <button type="button" className="btn btn--quiet" onClick={() => onConfirmFinding(f.id)}>
              Confirm
            </button>
          ) : null}

          {showEditAnswer ? (
            <button type="button" className="btn btn--quiet" onClick={openInlineEditor}>
              {f.kind === 'review' && !existingOwnerAnswer ? 'Clarify' : 'Edit answer'}
            </button>
          ) : null}

          {requiresManualResolution ? (
            <button
              type="button"
              className="btn btn--quiet"
              onClick={() => onEditInBrief(f.decision)}
            >
              Resolve in brief
            </button>
          ) : null}

          {eff === 'unclear' && onAskClient ? (
            <button
              type="button"
              className="btn btn--quiet"
              onClick={() => onAskClient(f.decision, openQuestionText)}
            >
              Ask client
            </button>
          ) : null}

          {f.userConfirmed ? (
            <button type="button" className="btn btn--quiet" onClick={() => onUndoFinding(f.id)}>
              Undo confirm
            </button>
          ) : null}

          <button type="button" className="btn btn--quiet" onClick={() => onDismissFinding(f.id)}>
            Dismiss
          </button>
        </div>
      ) : null}
    </li>
  );
}
