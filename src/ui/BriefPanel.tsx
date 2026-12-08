import { CustomWording } from './CustomWording';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { TO_BE_CONFIRMED, type DecisionKey, type Draft, type DraftQuestion, type Review } from '../engine';
import { splitInferredDate } from '../utils/formatters';
import { ChecklistPanel } from './ChecklistPanel';

interface BriefPanelProps {
  draft: Draft;
  review: Review;
  focusFieldDecision?: { key: DecisionKey; seq: number } | null;
  nextQuestion?: DraftQuestion | null;
  includedQuestionsCount?: number;
  onOpenQuestionsTab?: () => void;
  onTraceFinding?: (findingId: string, returnElId: string) => void;
  mobileUtilitySlot?: ReactNode;
  moreExportsSlot?: ReactNode;
  reviewDetailsSlot?: ReactNode;
  onEditField: (key: DecisionKey, value: string) => void;
  /** The person's own wording for a field, kept separate from its value. */
  onCustomWording?: (key: DecisionKey, text: string) => void;
  onResetField: (key: DecisionKey) => void;
  onToggleChecklist: (id: string) => void;
  onEditChecklist: (id: string, text: string) => void;
  onAddChecklist: (text: string) => void;
  onRemoveChecklist: (id: string) => void;
}

export function BriefPanel({
  draft,
  review,
  focusFieldDecision,
  nextQuestion,
  includedQuestionsCount = 0,
  onOpenQuestionsTab,
  onTraceFinding,
  mobileUtilitySlot,
  moreExportsSlot,
  reviewDetailsSlot,
  onEditField,
  onCustomWording,
  onResetField,
  onToggleChecklist,
  onEditChecklist,
  onAddChecklist,
  onRemoveChecklist,
}: BriefPanelProps) {
  const [expandedKeys, setExpandedKeys] = useState<Set<DecisionKey>>(() => new Set());
  const pendingFocusKey = useRef<DecisionKey | null>(null);
  const pendingOpenFocusKey = useRef<DecisionKey | null>(null);

  useEffect(() => {
    setExpandedKeys(new Set());
  }, [review.request]);

  useEffect(() => {
    if (!focusFieldDecision) return;
    const key = focusFieldDecision.key;
    pendingFocusKey.current = key;
    setExpandedKeys((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });
    const frame = window.requestAnimationFrame(() => {
      const target = document.getElementById(`brief-${key}`);
      if (target) {
        if (typeof target.scrollIntoView === 'function') {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        target.focus();
        pendingFocusKey.current = null;
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusFieldDecision]);

  useEffect(() => {
    if (pendingFocusKey.current) {
      const target = document.getElementById(`brief-${pendingFocusKey.current}`);
      if (target) {
        target.focus();
        pendingFocusKey.current = null;
      }
    }
    if (pendingOpenFocusKey.current) {
      const btn = document.getElementById(`open-edit-${pendingOpenFocusKey.current}`);
      if (btn) {
        btn.focus();
        pendingOpenFocusKey.current = null;
      }
    }
  }, [expandedKeys, draft.fields]);

  const briefByKey = new Map(review.brief.map((b) => [b.key, b]));
  const partialByKey = new Map(review.brief.map((b) => [b.key, b.partial]));
  const activeFields = draft.fields.filter(
    (f) => f.key === 'deliverable' || (f.value !== null && f.value.trim() !== '') || f.edited || expandedKeys.has(f.key),
  );
  const openFields = draft.fields.filter(
    (f) => f.key !== 'deliverable' && (f.value === null || f.value.trim() === '') && !f.edited && !expandedKeys.has(f.key),
  );

  const firstQuestion = nextQuestion ?? draft.questions.find((q) => q.included) ?? null;
  const nextQuestionFindingId = firstQuestion?.decision
    ? review.findings.find((f) => f.decision === firstQuestion.decision && !f.dismissed && f.spans.length > 0)?.id
    : undefined;

  const handleExpandField = (key: DecisionKey) => {
    pendingFocusKey.current = key;
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  };

  const handleReset = (key: DecisionKey, original: string | null) => {
    onResetField(key);
    if (original === null) {
      pendingOpenFocusKey.current = key;
      setExpandedKeys((prev) => {
        if (!prev.has(key)) return prev;
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  return (
    <>
      <section id="brief-section" className="result-section" aria-label="Editable draft fields">
        <div className="brief-list">
          {activeFields.map((field) => {
            const isPartial = Boolean(partialByKey.get(field.key));
            const isTbc = field.value === null || field.value.trim() === '';
            const backingId = briefByKey.get(field.key)?.findingIds[0];
            const srcBtnId = `source-btn-${field.key}`;
            const dateMeta =
              field.key === 'deadline' && field.value && !field.edited
                ? splitInferredDate(field.value)
                : null;

            return (
              <div
                key={field.key}
                className={`brief-field${expandedKeys.has(field.key) ? ' brief-field--opened' : ''}`}
              >
                <div className="brief-field__head">
                  <label htmlFor={`brief-${field.key}`} className="brief-field__label">
                    {field.title}
                  </label>

                  <div className="brief-field__tags">
                    {isTbc ? <span className="tag-inline tag-inline--tbc">{TO_BE_CONFIRMED}</span> : null}
                    {isPartial ? <span className="tag-inline">Partial</span> : null}
                    {backingId && onTraceFinding ? (
                      <button
                        id={srcBtnId}
                        type="button"
                        className="btn btn--link"
                        aria-label={`View source for ${field.title}`}
                        onClick={() => onTraceFinding(backingId, srcBtnId)}
                      >
                        Source
                      </button>
                    ) : null}
                    {field.edited ? <span className="tag-inline tag-inline--edited">Edited by you</span> : null}
                    {field.edited ? (
                      <button
                        type="button"
                        className="btn btn--quiet"
                        onClick={() => handleReset(field.key, field.original)}
                      >
                        Reset
                      </button>
                    ) : null}
                  </div>
                </div>

                <textarea
                  id={`brief-${field.key}`}
                  name={`brief-${field.key}`}
                  className={`field-textarea field-textarea--compact${
                    isTbc ? ' field-textarea--tbc' : ''
                  }`}
                  value={field.value ?? ''}
                  placeholder={TO_BE_CONFIRMED}
                  onChange={(e) => onEditField(field.key, e.target.value)}
                />


                {dateMeta?.inferredIso ? (
                  <p className="inferred-date-note">
                    Calendar reference: <span className="agate">{dateMeta.inferredIso}</span> (year inferred from today)
                  </p>
                ) : null}
                {onCustomWording ? (
                  <CustomWording
                    fieldKey={field.key}
                    title={field.title}
                    value={field.custom ?? ''}
                    onChange={(text) => onCustomWording(field.key, text)}
                  />
                ) : null}
              </div>
            );
          })}
        </div>

        {mobileUtilitySlot}

        {firstQuestion ? (
          <section className="next-question-box" aria-labelledby="next-question-heading">
            <div className="next-question-box__head">
              <div className="question-row__meta">
                <h3 id="next-question-heading">Next client question</h3>
                {firstQuestion.tier ? (
                  <span className={`tier-tag tier-tag--${firstQuestion.tier}`}>{firstQuestion.tier}</span>
                ) : null}
              </div>
              <div className="question-row__controls">
                {nextQuestionFindingId && onTraceFinding ? (
                  <button
                    id="source-btn-next-question"
                    type="button"
                    className="btn btn--link"
                    onClick={() => onTraceFinding(nextQuestionFindingId, 'source-btn-next-question')}
                  >
                    Source
                  </button>
                ) : null}
                {onOpenQuestionsTab ? (
                  <button type="button" className="btn btn--quiet" onClick={onOpenQuestionsTab}>
                    All questions ({includedQuestionsCount || draft.questions.length})
                  </button>
                ) : null}
              </div>
            </div>
            <p className="next-question-box__text">{firstQuestion.text}</p>
          </section>
        ) : null}

        <ChecklistPanel
          draft={draft}
          review={review}
          onTraceFinding={onTraceFinding}
          onToggleChecklist={onToggleChecklist}
          onEditChecklist={onEditChecklist}
          onAddChecklist={onAddChecklist}
          onRemoveChecklist={onRemoveChecklist}
        />

        {openFields.length > 0 ? (
          <div className="open-fields-block">
            <h3 className="checklist-group-title">
              Still open (<span className="agate">{openFields.length}</span>)
            </h3>
            <ul className="open-fields-list">
              {openFields.map((field) => (
                <li key={field.key} className="open-field-row">
                  <div className="open-field-row__text">
                    <span className="open-field-row__title">{field.title}</span>
                    <span className="open-field-row__tbc">{TO_BE_CONFIRMED}</span>
                  </div>
                  <button
                    id={`open-edit-${field.key}`}
                    type="button"
                    className="btn btn--quiet"
                    aria-label={`Edit ${field.title}`}
                    onClick={() => handleExpandField(field.key)}
                  >
                    Edit
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {moreExportsSlot}
        {reviewDetailsSlot}
      </section>
    </>
  );
}
