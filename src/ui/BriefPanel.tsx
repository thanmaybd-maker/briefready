import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { isSettledLaunchField, laterEntries, NON_COMMITTING_ANSWER_RE, scopeOf, settledLaunchCount, splitLaunchField, TO_BE_CONFIRMED, type ChecklistKind, type DecisionKey, type Draft, type DraftQuestion, type Review, type ScopeGroup } from '../engine';
import { splitInferredDate, DEFAULT_MISSING_QUESTIONS } from '../utils/formatters';
import { prefersReducedMotion } from '../utils/motion';
import type { StoredAppliedReply } from '../utils/storage';
import { decidedTag, excludedText } from './decide';
import { EditorStepNav } from './EditorStepNav';
import { fieldPresets } from './guide';
import { ScopeHistory } from './ScopeHistory';

interface BriefPanelProps {
  draft: Draft;
  review: Review;
  focusFieldDecision?: { key: DecisionKey; seq: number } | null;
  nextQuestion?: DraftQuestion | null;
  includedQuestionsCount?: number;
  finishedReview?: boolean;
  replyChangedDecisions?: DecisionKey[];
  appliedReplies?: StoredAppliedReply[];
  onOpenQuestionsTab?: () => void;
  /** The forward step: the Checklist tab. */
  onOpenChecklistTab?: () => void;
  checklistCount?: number;
  onTraceFinding?: (findingId: string, returnElId: string) => void;
  mobileUtilitySlot?: ReactNode;
  moreExportsSlot?: ReactNode;
  reviewDetailsSlot?: ReactNode;
  onEditField: (key: DecisionKey, value: string) => void;
  onAddCustomWording?: (key: DecisionKey, text: string) => void;
  onResetField: (key: DecisionKey) => void;
  onMoveChecklistPhase?: (id: string, to: ScopeGroup) => void;
  onEditQuestionAnswer?: (id: string, answer: string) => void;
  onUndoDecision?: (key: DecisionKey | null, id?: string) => void;
  onAddQuestion?: (text: string) => void;
}

const KEY_OF_KIND: Partial<Record<ChecklistKind, DecisionKey>> = {
  deliverable: 'deliverable',
  page: 'pages',
  feature: 'features',
  integration: 'integrations',
};
const normText = (s: string) => s.trim().toLowerCase();

export function BriefPanel({
  draft,
  review,
  focusFieldDecision,
  nextQuestion,
  includedQuestionsCount = 0,
  finishedReview = false,
  replyChangedDecisions = [],
  appliedReplies = [],
  onOpenQuestionsTab,
  onOpenChecklistTab,
  checklistCount = 0,
  onTraceFinding,
  mobileUtilitySlot,
  moreExportsSlot,
  reviewDetailsSlot,
  onEditField,
  onAddCustomWording,
  onResetField,
  onMoveChecklistPhase,
  onEditQuestionAnswer,
  onUndoDecision,
  onAddQuestion,
}: BriefPanelProps) {
  const [expandedKeys, setExpandedKeys] = useState<Set<DecisionKey>>(() => new Set());
  const [optionsOpenKeys, setOptionsOpenKeys] = useState<Set<DecisionKey>>(() => new Set());
  const [customInputs, setCustomInputs] = useState<Partial<Record<DecisionKey, string>>>({});
  const pendingFocusKey = useRef<DecisionKey | null>(null);
  const pendingOpenFocusKey = useRef<DecisionKey | null>(null);

  useEffect(() => {
    setExpandedKeys(new Set());
    setOptionsOpenKeys(new Set());
    setCustomInputs({});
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
          target.scrollIntoView({ behavior: prefersReducedMotion() ? 'instant' : 'smooth', block: 'center' });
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
  const excluded = excludedText(review, draft);
  const findingsById = new Map(review.findings.map((f) => [f.id, f]));
  // One canonical later list (engine `laterEntries`): the review's later values, minus anything the
  // person moved back to launch, plus checklist items moved to later, each filed under its own decision.
  const laterAll = laterEntries(draft, review);
  const laterChecklist = draft.checklist.filter((c) => !c.open && scopeOf(c) === 'later');
  const launchChecklist = draft.checklist.filter((c) => !c.open && scopeOf(c) === 'launch');
  const laterForField = (key: DecisionKey) =>
    laterAll
      .filter((l) => l.key === key)
      .map((l) => {
        const valNorm = normText(l.value);
        const match = laterChecklist.find(
          (c) => KEY_OF_KIND[c.kind] === key && (normText(c.text) === valNorm || normText(c.original) === valNorm),
        );
        return {
          value: l.value,
          findingId: l.findingIds[0],
          quote: l.findingIds[0] ? findingsById.get(l.findingIds[0])?.spans[0]?.text : undefined,
          checklistId: match?.id,
        };
      });
  const launchForField = (key: DecisionKey) =>
    launchChecklist.filter((c) => KEY_OF_KIND[c.kind] === key);

  const hasRemovedForField = (key: DecisionKey) =>
    Boolean(
      draft.removedChecklist?.some((r) =>
        r.kind === 'exclusion' ? key === 'exclusions' : KEY_OF_KIND[r.kind] === key,
      ),
    );
  const splitByKey = new Map(draft.fields.map((f) => [f.key, splitLaunchField(draft, f, review)]));
  const activeFields = draft.fields.filter((f) => {
    const sp = splitByKey.get(f.key)!;
    return (
      f.key === 'deliverable' ||
      Boolean(sp.combined) ||
      f.edited ||
      expandedKeys.has(f.key) ||
      laterForField(f.key).length > 0 ||
      launchForField(f.key).length > 0 ||
      hasRemovedForField(f.key)
    );
  });
  const openFields = draft.fields.filter((f) => !activeFields.includes(f));

  const openReasonForField = (field: Draft['fields'][number]): string | null => {
    if (isSettledLaunchField(draft, field, review)) return null;
    const sp = splitByKey.get(field.key) ?? splitLaunchField(draft, field, review);
    if (laterForField(field.key).length > 0 && !sp.combined) {
      return 'Moved to Later — nothing confirmed for launch scope.';
    }
    if (hasRemovedForField(field.key) && !sp.combined) {
      return 'Removed from launch scope — confirm what is needed for launch.';
    }
    if (field.edited && !sp.combined) {
      return 'Cleared in your draft — confirm what is needed for launch.';
    }
    if (NON_COMMITTING_ANSWER_RE.test((field.value ?? '').trim())) {
      return 'Marked undecided — confirm with the client.';
    }
    if (sp.assumed && !sp.confirmed) {
      return 'AI assumption only — confirm with the client.';
    }
    return null;
  };

  const reopenedSuggestion = (() => {
    const reopenedField = draft.fields.find((f) => Boolean(openReasonForField(f)));
    if (!reopenedField) return null;
    const existingQ =
      draft.questions.find((q) => q.decision === reopenedField.key && q.text.trim()) ??
      review.questions.find((rq) => rq.decision === reopenedField.key);
    const text = existingQ?.text ?? DEFAULT_MISSING_QUESTIONS[reopenedField.key];
    return {
      id: existingQ?.id ?? `suggested-${reopenedField.key}`,
      decision: reopenedField.key,
      text,
      included: true,
      edited: false,
      added: false,
      tier: null,
      original: text,
    } as DraftQuestion;
  })();

  const firstQuestion = nextQuestion ?? draft.questions.find((q) => q.included && q.text.trim()) ?? reopenedSuggestion;
  const firstQuote = firstQuestion
    ? review.questions.find((rq) => rq.id === firstQuestion.id)?.quotes[0]
      ?? review.laterQuestions?.find((rq) => rq.id === firstQuestion.id)?.quotes[0]
    : undefined;
  const nextQuestionFindingId = firstQuestion?.decision
    ? (firstQuote
      ? review.findings.find(
          (f) => f.decision === firstQuestion.decision && !f.dismissed && f.spans.some((sp) => sp.text === firstQuote),
        )?.id
      : undefined)
      ?? review.findings.find(
        (f) => f.decision === firstQuestion.decision && !f.dismissed && !f.userConfirmed && f.label === 'unclear' && f.spans.length > 0,
      )?.id
      ?? review.findings.find((f) => f.decision === firstQuestion.decision && !f.dismissed && f.spans.length > 0)?.id
    : undefined;

  const handleExpandField = (key: DecisionKey) => {
    pendingFocusKey.current = key;
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
    setOptionsOpenKeys((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  };

  const toggleOptions = (key: DecisionKey) => {
    setOptionsOpenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleReset = (key: DecisionKey, original: string | null) => {
    onResetField(key);
    setCustomInputs((prev) => ({ ...prev, [key]: '' }));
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

  const handleApplyPreset = (key: DecisionKey, currentValue: string | null, preset: string) => {
    const base = currentValue?.trim();
    const next = !base
      ? preset
      : base.toLowerCase().includes(preset.toLowerCase())
        ? base
        : `${base}; ${preset}`;
    onEditField(key, next);
  };

  const handleCustomSubmit = (e: FormEvent, key: DecisionKey) => {
    e.preventDefault();
    const raw = (customInputs[key] ?? '').trim();
    if (!raw) return;
    if (onAddCustomWording) onAddCustomWording(key, raw);
    else handleApplyPreset(key, draft.fields.find((f) => f.key === key)?.value ?? null, raw);
    setCustomInputs((prev) => ({ ...prev, [key]: '' }));
  };

  const settledCount = settledLaunchCount(draft, review);
  const statusOf = (key: DecisionKey): 'confirmed' | 'partial' | 'ai' | 'you' | 'open' => {
    const f = draft.fields.find((x) => x.key === key);
    if (!f) return 'open';
    const sp = splitByKey.get(key) ?? splitLaunchField(draft, f, review);
    if (!isSettledLaunchField(draft, f, review)) return sp.assumed ? 'ai' : 'open';
    if (f.decidedByAi && !sp.confirmed) return 'ai';
    if (f.edited || f.customWording) return 'you';
    return partialByKey.get(key) ? 'partial' : 'confirmed';
  };

  return (
    <section id="brief-section" className="result-section brief-calm" aria-label="Editable draft fields">
      <header className="step-head">
        <div className="step-head__titles">
          <h3 id="decisions-heading" className="step-head__title">Scoping decisions</h3>
          <p className="step-head__meta">
            <strong className="agate">{settledCount}</strong> of 12 settled
          </p>
        </div>
        <ol className="decision-meter" aria-hidden="true">
          {draft.fields.map((f) => (
            <li key={f.key} className={`decision-meter__seg decision-meter__seg--${statusOf(f.key)}`} title={f.title} />
          ))}
        </ol>
      </header>

      <div className="brief-list">
        {activeFields.map((field) => {
          const isPartial = Boolean(partialByKey.get(field.key));
          const fieldSplit = splitByKey.get(field.key) ?? splitLaunchField(draft, field, review);
          const rawVal = field.value ?? '';
          const rawParts = rawVal.split(/\s*;\s*/).map(normText).filter(Boolean);
          const splitParts = fieldSplit.combined.split(/\s*;\s*/).map(normText).filter(Boolean);
          const samePartSet =
            rawParts.length === splitParts.length &&
            rawParts.every((p, idx) => p === splitParts[idx]);
          const displayValue =
            field.edited && (samePartSet || NON_COMMITTING_ANSWER_RE.test(rawVal.trim()))
              ? rawVal
              : fieldSplit.combined;
          const isTbc = displayValue.trim() === '';
          const backingId = briefByKey.get(field.key)?.findingIds[0];
          const srcBtnId = `source-btn-${field.key}`;
          const presets = fieldPresets(field.key, review.request, excluded);
          const customDraft = customInputs[field.key] ?? '';
          const dateMeta =
            field.key === 'deadline' && displayValue && !field.edited
              ? splitInferredDate(displayValue)
              : null;
          const changed = field.edited || field.decidedByAi || Boolean(field.customWording) || hasRemovedForField(field.key);

          return (
            <div
              key={field.key}
              className={`brief-field brief-field--${statusOf(field.key)}${expandedKeys.has(field.key) ? ' brief-field--opened' : ''}`}
            >
              <div className="brief-field__head">
                <div className="brief-field__name">
                  <label htmlFor={`brief-${field.key}`} className="brief-field__label">
                    {field.title}
                  </label>
                  <div className="brief-field__tags">
                    {isTbc ? <span className="tag-inline tag-inline--tbc">{TO_BE_CONFIRMED}</span> : null}
                    {isPartial ? <span className="tag-inline">Partial</span> : null}
                    {field.decidedByAi ? (
                      <span className="tag-inline tag-inline--ai">{decidedTag(field.decidedBy)}</span>
                    ) : null}
                    {field.customWording ? (
                      <span className="tag-inline tag-inline--custom">Custom wording</span>
                    ) : null}
                    {(() => {
                      const fromClientReply =
                        !field.decidedByAi &&
                        (Boolean(field.clientAnswer && field.value === field.clientAnswer.value) ||
                          (replyChangedDecisions.includes(field.key) && !field.edited));
                      return (
                        <>
                          {fromClientReply ? (
                            <span className="tag-inline tag-inline--reply">From client reply</span>
                          ) : null}
                          {field.edited && !field.decidedByAi && !field.customWording && !fromClientReply ? (
                            <span className="tag-inline tag-inline--edited">Edited by you</span>
                          ) : null}
                        </>
                      );
                    })()}
                  </div>
                </div>
                <div className="brief-field__actions">
                  {backingId && onTraceFinding ? (
                    <button
                      id={srcBtnId}
                      type="button"
                      className="btn btn--link btn--small"
                      aria-label={`View source for ${field.title}`}
                      onClick={() => onTraceFinding(backingId, srcBtnId)}
                    >
                      Source
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="btn btn--link btn--small"
                    aria-expanded={optionsOpenKeys.has(field.key)}
                    aria-controls={`field-options-${field.key}`}
                    onClick={() => toggleOptions(field.key)}
                  >
                    Options{' '}<span className="visually-hidden">and custom wording for {field.title}</span>
                  </button>
                  {changed ? (
                    <button
                      type="button"
                      className="btn btn--link btn--small"
                      onClick={() => handleReset(field.key, field.original)}
                    >
                      Reset{' '}<span className="visually-hidden">{field.title}</span>
                    </button>
                  ) : null}
                </div>
              </div>

              <textarea
                id={`brief-${field.key}`}
                name={`brief-${field.key}`}
                className={`field-textarea field-textarea--compact field-textarea--calm${
                  isTbc ? ' field-textarea--tbc' : ''
                }`}
                value={displayValue}
                placeholder={TO_BE_CONFIRMED}
                rows={1}
                onChange={(e) => onEditField(field.key, e.target.value)}
              />

              {(() => {
                const launchItems = launchForField(field.key);
                if (launchItems.length === 0) return null;
                return (
                  <ul className="brief-launch-items" aria-label={`${field.title} launch items`}>
                    {launchItems.map((item) => (
                      <li
                        key={item.id}
                        data-checklist-id={item.id}
                        className={`brief-launch-item${item.done ? ' brief-launch-item--done' : ''}`}
                      >
                        {item.done ? (
                          <>
                            <del className="brief-launch-item__text">{item.text}</del>
                            <span className="tag-inline brief-launch-item__done-label">Completed</span>
                          </>
                        ) : (
                          <span className="brief-launch-item__text">{item.text}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                );
              })()}

              {(() => {
                const reason = openReasonForField(field);
                if (!reason) return null;
                const matchingQ =
                  draft.questions.find((q) => q.decision === field.key && q.included && q.text.trim()) ??
                  review.questions.find((rq) => rq.decision === field.key);
                const suggestedQ = matchingQ?.text ?? DEFAULT_MISSING_QUESTIONS[field.key];
                const hasQuestionInDraft = draft.questions.some(
                  (q) => q.included && (q.decision === field.key || normText(q.text) === normText(suggestedQ)),
                );
                return (
                  <div className="brief-open-note" role="status">
                    <span className="brief-open-note__reason">{reason}</span>
                    <span className="brief-open-note__question">Next question: {suggestedQ}</span>
                    {!hasQuestionInDraft && onAddQuestion ? (
                      <button
                        type="button"
                        className="btn btn--link btn--small"
                        onClick={() => onAddQuestion(suggestedQ)}
                      >
                        + Add to questions
                      </button>
                    ) : null}
                  </div>
                );
              })()}

              {field.customWording ? (
                <p className="field-custom-note">
                  <span className="field-custom-note__label">Custom wording:</span> {field.customWording}
                </p>
              ) : null}

              {dateMeta?.inferredIso ? (
                <p className="inferred-date-note">
                  Calendar reference: <span className="agate">{dateMeta.inferredIso}</span>
                  {/\b(?:19|20)\d{2}\b/.test(dateMeta.primary) ? '' : ' (year inferred from today)'}
                </p>
              ) : null}

              {laterForField(field.key).length > 0 ? (
                <div className="brief-later-row">
                  <span className="brief-later-row__label">Later (phase 2):</span>
                  <ul className="brief-later-row__list">
                    {laterForField(field.key).map((entry, idx) => (
                      <li key={`${entry.value}-${idx}`} className="brief-later-row__item">
                        <span>{entry.value}</span>
                        {entry.quote ? (
                          entry.findingId && onTraceFinding ? (
                            <button
                              id={`source-later-${field.key}-${idx}`}
                              type="button"
                              className="quote-pill-btn"
                              onClick={() => onTraceFinding(entry.findingId!, `source-later-${field.key}-${idx}`)}
                            >
                              “{entry.quote}”
                            </button>
                          ) : (
                            <q className="bp-row__quote">{entry.quote}</q>
                          )
                        ) : null}
                        {entry.checklistId && onMoveChecklistPhase ? (
                          <button
                            type="button"
                            className="btn btn--link btn--small bp-phase-btn"
                            onClick={() => onMoveChecklistPhase(entry.checklistId!, 'launch')}
                          >
                            Move to launch<span className="visually-hidden">{` "${entry.value}"`}</span>
                          </button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {optionsOpenKeys.has(field.key) ? (
                <div id={`field-options-${field.key}`} className="field-options__body">
                  {presets.length > 0 ? (
                    <div className="field-presets" role="group" aria-label={`Preset choices for ${field.title}`}>
                      {presets.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          className="chip-btn"
                          onClick={() => handleApplyPreset(field.key, displayValue, preset)}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {onMoveChecklistPhase && field.key !== 'deliverable' && launchForField(field.key).length > 0 ? (
                    <div className="field-phase-moves">
                      <span className="field-phase-moves__label">Launch scope items:</span>
                      <div className="field-presets" role="group" aria-label={`Move ${field.title} items to later`}>
                        {launchForField(field.key).map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            className="btn btn--link btn--small bp-phase-btn"
                            onClick={() => onMoveChecklistPhase(item.id, 'later')}
                          >
                            Move to later · <span className="field-phase-moves__item">&quot;{item.text}&quot;</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  <form className="field-custom-form" onSubmit={(e) => handleCustomSubmit(e, field.key)}>
                    <label htmlFor={`custom-${field.key}`} className="field-custom-form__label">
                      Custom wording for {field.title}
                    </label>
                    <div className="field-custom-form__row">
                      <input
                        id={`custom-${field.key}`}
                        name={`custom-${field.key}`}
                        type="text"
                        className="field-input"
                        placeholder={`Write custom wording for ${field.title.toLowerCase()}…`}
                        value={customDraft}
                        onChange={(e) => setCustomInputs((prev) => ({ ...prev, [field.key]: e.target.value }))}
                      />
                      <button type="submit" className="btn btn--secondary" disabled={!customDraft.trim()}>
                        Add custom wording
                      </button>
                    </div>
                  </form>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {Object.entries(draft.questionAnswers ?? {}).filter(([, qa]) => qa.answer.trim() && !NON_COMMITTING_ANSWER_RE.test(qa.answer.trim())).length > 0 ? (
        <div className="open-fields-block" aria-label="Answered custom questions">
          <h3 className="checklist-group-title">Answered questions</h3>
          <div className="brief-list">
            {Object.entries(draft.questionAnswers ?? {})
              .filter(([, qa]) => qa.answer.trim() && !NON_COMMITTING_ANSWER_RE.test(qa.answer.trim()))
              .map(([qId, qa]) => (
                <div key={qId} className="brief-field brief-field--you">
                  <div className="brief-field__head">
                    <div className="brief-field__name">
                      <label htmlFor={`qa-field-${qId}`} className="brief-field__label">
                        {qa.text}
                      </label>
                      <div className="brief-field__tags">
                        {qa.by === 'ai' ? <span className="tag-inline tag-inline--ai">{decidedTag(undefined)}</span> : null}
                        {qa.by === 'client' ? <span className="tag-inline tag-inline--reply">From client reply</span> : null}
                        {qa.by === 'person' ? <span className="tag-inline tag-inline--edited">Your answer</span> : null}
                      </div>
                    </div>
                    {onUndoDecision ? (
                      <div className="brief-field__actions">
                        <button
                          type="button"
                          className="btn btn--link btn--small"
                          onClick={() => onUndoDecision(qa.key, qId)}
                        >
                          Undo{' '}<span className="visually-hidden">{qa.text}</span>
                        </button>
                      </div>
                    ) : null}
                  </div>
                  <input
                    id={`qa-field-${qId}`}
                    type="text"
                    className="field-input"
                    value={qa.answer}
                    readOnly={!onEditQuestionAnswer}
                    onChange={(e) => onEditQuestionAnswer?.(qId, e.target.value)}
                  />
                </div>
              ))}
          </div>
        </div>
      ) : null}

      {mobileUtilitySlot}

      {firstQuestion ? (
        <section className="next-question-strip" aria-labelledby="next-question-heading">
          <h4 id="next-question-heading" className="next-question-strip__label">Next client question</h4>
          <p className="next-question-strip__text">{firstQuestion.text}</p>
          <div className="next-question-strip__controls">
              {nextQuestionFindingId && onTraceFinding ? (
                <button
                  id="source-btn-next-question"
                  type="button"
                  className="btn btn--link btn--small"
                  onClick={() => onTraceFinding(nextQuestionFindingId, 'source-btn-next-question')}
                >
                  Source
                </button>
              ) : null}
              {onOpenQuestionsTab ? (
                <button type="button" className="btn btn--link btn--small" onClick={onOpenQuestionsTab}>
                  All questions ({includedQuestionsCount})
                </button>
              ) : null}
          </div>
        </section>
      ) : null}

      {openFields.length > 0 ? (
        <div className="open-fields-block">
          <h3 className="checklist-group-title open-fields-block__title">
            Still open (<span className="agate">{openFields.length}</span>)
          </h3>
          <p className="open-fields-block__hint">Ask the client, or open one to write it yourself.</p>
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
                  className="btn btn--link btn--small"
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

      {finishedReview ? (
        <section id="editor-finish-banner" className="editor-finish-box" aria-labelledby="editor-finish-heading">
          <h3 id="editor-finish-heading" tabIndex={-1} className="editor-finish-box__title">
            Review complete — ready to export
          </h3>
          <p className="editor-finish-box__sub">
            Additional export options and the 12-decision breakdown are open below.
          </p>
        </section>
      ) : null}

      <ScopeHistory appliedReplies={appliedReplies} draft={draft} />

      <div className="brief-calm__extras">
        {moreExportsSlot}
        {reviewDetailsSlot}
      </div>

      {onOpenChecklistTab ? (
        <EditorStepNav
          step={1}
          next={{ label: 'Next: Checklist', onClick: onOpenChecklistTab }}
          hint={checklistCount === 1 ? '1 checklist item' : `${checklistCount} checklist items`}
        />
      ) : null}
    </section>
  );
}
