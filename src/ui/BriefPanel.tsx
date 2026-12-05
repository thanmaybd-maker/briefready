import { useEffect, useRef, useState } from 'react';
import { TO_BE_CONFIRMED, type DecisionKey, type Draft, type Review } from '../engine';
import { splitInferredDate } from '../utils/formatters';
import { ChecklistPanel } from './ChecklistPanel';

interface BriefPanelProps {
  draft: Draft;
  review: Review;
  focusFieldDecision?: { key: DecisionKey; seq: number } | null;
  onEditField: (key: DecisionKey, value: string) => void;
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
  onEditField,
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

  const partialByKey = new Map(review.brief.map((b) => [b.key, b.partial]));
  const activeFields = draft.fields.filter(
    (f) => (f.value !== null && f.value.trim() !== '') || f.edited || expandedKeys.has(f.key),
  );
  const openFields = draft.fields.filter(
    (f) => (f.value === null || f.value.trim() === '') && !f.edited && !expandedKeys.has(f.key),
  );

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
      <section id="brief-section" className="result-section" aria-labelledby="brief-heading">
        <div className="pane-head">
          <h2 id="brief-heading">Draft brief</h2>
          <span className="pane-head__meta">
            Settled fields are editable below; open fields stay {TO_BE_CONFIRMED}
          </span>
        </div>

        {activeFields.length === 0 ? (
          <p className="section-intro">
            No brief fields are confirmed yet. Open any field below to enter details by hand.
          </p>
        ) : (
          <div className="brief-list">
            {activeFields.map((field) => {
              const isPartial = Boolean(partialByKey.get(field.key));
              const isTbc = field.value === null || field.value.trim() === '';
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
                </div>
              );
            })}
          </div>
        )}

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
      </section>

      <ChecklistPanel
        draft={draft}
        onToggleChecklist={onToggleChecklist}
        onEditChecklist={onEditChecklist}
        onAddChecklist={onAddChecklist}
        onRemoveChecklist={onRemoveChecklist}
      />
    </>
  );
}
