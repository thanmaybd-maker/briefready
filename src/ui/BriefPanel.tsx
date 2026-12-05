import { useEffect, useRef, useState, type FormEvent } from 'react';
import { TO_BE_CONFIRMED, type DecisionKey, type Draft, type Review } from '../engine';
import { splitInferredDate } from '../utils/formatters';

interface BriefPanelProps {
  draft: Draft;
  review: Review;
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
  onEditField,
  onResetField,
  onToggleChecklist,
  onEditChecklist,
  onAddChecklist,
  onRemoveChecklist,
}: BriefPanelProps) {
  const [newItemText, setNewItemText] = useState('');
  const [expandedKeys, setExpandedKeys] = useState<Set<DecisionKey>>(() => new Set());
  const pendingFocusKey = useRef<DecisionKey | null>(null);

  useEffect(() => {
    setExpandedKeys(new Set());
  }, [review.request]);

  useEffect(() => {
    if (!pendingFocusKey.current) return;
    const target = document.getElementById(`brief-${pendingFocusKey.current}`);
    if (target) {
      target.focus();
      pendingFocusKey.current = null;
    }
  }, [expandedKeys]);

  const partialByKey = new Map(review.brief.map((b) => [b.key, b.partial]));
  const activeFields = draft.fields.filter(
    (f) => (f.value !== null && f.value.trim() !== '') || f.edited || expandedKeys.has(f.key),
  );
  const openFields = draft.fields.filter(
    (f) => (f.value === null || f.value.trim() === '') && !f.edited && !expandedKeys.has(f.key),
  );

  const confirmedItems = draft.checklist.filter((c) => !c.open && c.kind !== 'exclusion');
  const exclusionItems = draft.checklist.filter((c) => c.kind === 'exclusion');
  const openItems = draft.checklist.filter((c) => c.open);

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
      setExpandedKeys((prev) => {
        if (!prev.has(key)) return prev;
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  const handleAddSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!newItemText.trim()) return;
    onAddChecklist(newItemText);
    setNewItemText('');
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
                <div key={field.key} className="brief-field">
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

      <section id="checklist-section" className="result-section" aria-labelledby="checklist-heading">
        <div className="pane-head">
          <h2 id="checklist-heading">Deliverables checklist</h2>
          <span className="pane-head__meta">
            <span className="agate">{confirmedItems.length}</span> confirmed
          </span>
        </div>

        <h3 className="checklist-group-title">Confirmed scope items</h3>
        {confirmedItems.length === 0 ? (
          <p className="section-intro">{TO_BE_CONFIRMED}: no concrete deliverables confirmed yet.</p>
        ) : (
          <ul className="checklist-list">
            {confirmedItems.map((item) => (
              <li key={item.id} className="checklist-row">
                <input
                  id={`chk-${item.id}`}
                  type="checkbox"
                  className="checklist-row__check"
                  checked={item.done}
                  aria-label={`Mark "${item.text}" complete`}
                  onChange={() => onToggleChecklist(item.id)}
                />
                <input
                  type="text"
                  className={`field-input checklist-row__input${
                    item.done ? ' checklist-row__input--done' : ''
                  }`}
                  aria-label={`Edit deliverable: ${item.text}`}
                  value={item.text}
                  onChange={(e) => onEditChecklist(item.id, e.target.value)}
                />
                {item.edited ? <span className="tag-inline tag-inline--edited">Edited by you</span> : null}
                <button
                  type="button"
                  className="btn btn--quiet"
                  aria-label={`Remove "${item.text}"`}
                  onClick={() => onRemoveChecklist(item.id)}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}

        {exclusionItems.length > 0 ? (
          <>
            <h3 className="checklist-group-title">Not included</h3>
            <ul className="checklist-list">
              {exclusionItems.map((item) => {
                const displayExclusion = item.text.replace(/^Not included:\s*/i, '');
                return (
                  <li key={item.id} className="checklist-row">
                    <input
                      id={`chk-${item.id}`}
                      type="checkbox"
                      className="checklist-row__check"
                      checked={item.done}
                      aria-label={`Acknowledge exclusion "${displayExclusion}"`}
                      onChange={() => onToggleChecklist(item.id)}
                    />
                    <input
                      type="text"
                      className={`field-input checklist-row__input${
                        item.done ? ' checklist-row__input--done' : ''
                      }`}
                      aria-label={`Edit exclusion: ${displayExclusion}`}
                      value={displayExclusion}
                      onChange={(e) => {
                        const raw = e.target.value;
                        onEditChecklist(item.id, raw.trim() ? `Not included: ${raw}` : '');
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn--quiet"
                      aria-label={`Remove "${displayExclusion}"`}
                      onClick={() => onRemoveChecklist(item.id)}
                    >
                      Remove
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        ) : null}

        {openItems.length > 0 ? (
          <>
            <h3 className="checklist-group-title">
              Still to confirm (<span className="agate">{openItems.length}</span>)
            </h3>
            <ul className="open-checklist-list">
              {openItems.map((item) => (
                <li key={item.id} className="open-checklist-tag">
                  {item.text}
                </li>
              ))}
            </ul>
          </>
        ) : null}

        <form className="add-form" onSubmit={handleAddSubmit}>
          <label htmlFor="add-checklist-input" className="visually-hidden">
            Add deliverable item
          </label>
          <input
            id="add-checklist-input"
            type="text"
            className="field-input"
            placeholder="Add a deliverable or task…"
            value={newItemText}
            onChange={(e) => setNewItemText(e.target.value)}
          />
          <button type="submit" className="btn btn--secondary">
            Add item
          </button>
        </form>
      </section>
    </>
  );
}
