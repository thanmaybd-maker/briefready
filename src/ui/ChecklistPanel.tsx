import { useState, type FormEvent } from 'react';
import { TO_BE_CONFIRMED, type Draft, type DraftChecklistItem, type Review } from '../engine';
import { formatConstraintWords } from '../utils/formatters';

interface ChecklistPanelProps {
  draft: Draft;
  review?: Review;
  onTraceFinding?: (findingId: string, returnElId: string) => void;
  onToggleChecklist: (id: string) => void;
  onEditChecklist: (id: string, text: string) => void;
  onAddChecklist: (text: string) => void;
  onRemoveChecklist: (id: string) => void;
}

const GROUPED_KINDS = new Set(['exclusion', 'responsibility', 'constraint']);

export function ChecklistPanel({
  draft,
  review,
  onTraceFinding,
  onToggleChecklist,
  onEditChecklist,
  onAddChecklist,
  onRemoveChecklist,
}: ChecklistPanelProps) {
  const [newItemText, setNewItemText] = useState('');

  const deliverableItems = draft.checklist.filter((c) => !c.open && !GROUPED_KINDS.has(c.kind));
  const responsibilityItems = draft.checklist.filter((c) => !c.open && c.kind === 'responsibility');
  const constraintItems = draft.checklist.filter((c) => !c.open && c.kind === 'constraint');
  const exclusionItems = draft.checklist.filter((c) => c.kind === 'exclusion');
  const openItems = draft.checklist.filter((c) => c.open);
  const reviewById = new Map((review?.checklist ?? []).map((item) => [item.id, item]));
  const findingsById = new Map((review?.findings ?? []).map((f) => [f.id, f]));

  const handleAddSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!newItemText.trim()) return;
    onAddChecklist(newItemText);
    setNewItemText('');
  };

  const renderCheckableRow = (item: DraftChecklistItem, kindLabel: string) => {
    const backingId = reviewById.get(item.id)?.findingIds[0];
    const backingFinding = backingId ? findingsById.get(backingId) : undefined;
    const constraintNote =
      item.kind === 'constraint' && backingFinding?.constraint
        ? formatConstraintWords(backingFinding.constraint)
        : null;
    const srcBtnId = `source-chk-${item.id}`;
    return (
      <li key={item.id} className="checklist-row">
        <label className="check-target">
          <input
            id={`chk-${item.id}`}
            type="checkbox"
            className="checklist-row__check"
            checked={item.done}
            aria-label={`Mark "${item.text}" complete`}
            onChange={() => onToggleChecklist(item.id)}
          />
        </label>
        <div className="checklist-row__main">
          <input
            id={`chk-text-${item.id}`}
            name={`chk-text-${item.id}`}
            type="text"
            className={`field-input checklist-row__input${
              item.done ? ' checklist-row__input--done' : ''
            }`}
            aria-label={`Edit ${kindLabel}: ${item.text}`}
            value={item.text}
            onChange={(e) => onEditChecklist(item.id, e.target.value)}
          />
          {constraintNote ? (
            <span className="checklist-row__note">{constraintNote}</span>
          ) : null}
        </div>
        {backingId && onTraceFinding ? (
          <button
            id={srcBtnId}
            type="button"
            className="btn btn--link"
            aria-label={`Source for ${item.text}`}
            onClick={() => onTraceFinding(backingId, srcBtnId)}
          >
            Source
          </button>
        ) : null}
        {item.edited ? <span className="tag-inline tag-inline--edited">Edited by you</span> : null}
        {item.edited ? (
          <button
            type="button"
            className="btn btn--quiet"
            aria-label={`Reset "${item.original}"`}
            onClick={() => onEditChecklist(item.id, item.original)}
          >
            Reset
          </button>
        ) : null}
        <button
          type="button"
          className="btn btn--quiet"
          aria-label={`Remove "${item.text}"`}
          onClick={() => onRemoveChecklist(item.id)}
        >
          Remove
        </button>
      </li>
    );
  };

  return (
    <section id="checklist-section" className="result-section" aria-labelledby="checklist-heading">
      <div className="pane-head">
        <h3 id="checklist-heading">Deliverables</h3>
        <span className="pane-head__meta">{deliverableItems.length} confirmed</span>
      </div>

      {deliverableItems.length === 0 ? (
        <p className="section-intro">{TO_BE_CONFIRMED}: no concrete deliverables confirmed yet.</p>
      ) : (
        <ul className="checklist-list" aria-label="Deliverables">
          {deliverableItems.map((item) => renderCheckableRow(item, 'deliverable'))}
        </ul>
      )}

      {responsibilityItems.length > 0 ? (
        <div id="responsibilities-group">
          <h3 className="checklist-group-title">Responsibilities</h3>
          <ul className="checklist-list" aria-label="Responsibilities">
            {responsibilityItems.map((item) => renderCheckableRow(item, 'responsibility'))}
          </ul>
        </div>
      ) : null}

      {constraintItems.length > 0 ? (
        <div id="constraints-group">
          <h3 className="checklist-group-title">Limits and checks</h3>
          <ul className="checklist-list" aria-label="Limits and checks">
            {constraintItems.map((item) => renderCheckableRow(item, 'limit or check'))}
          </ul>
        </div>
      ) : null}

      {exclusionItems.length > 0 ? (
        <div id="exclusions-group">
          <h3 className="checklist-group-title">Not included</h3>
          <ul className="checklist-list" aria-label="Not included">
            {exclusionItems.map((item) => {
              const displayExclusion = item.text.replace(/^Not included:\s*/i, '');
              const originalExclusion = item.original.replace(/^Not included:\s*/i, '');
              const backingId = reviewById.get(item.id)?.findingIds[0];
              const srcBtnId = `source-excl-${item.id}`;
              return (
                <li key={item.id} className="checklist-row">
                  <span className="exclusion-marker" aria-hidden="true">
                    Excluded
                  </span>
                  <div className="checklist-row__main">
                    <input
                      id={`excl-text-${item.id}`}
                      name={`excl-text-${item.id}`}
                      type="text"
                      className="field-input checklist-row__input"
                      aria-label={`Edit exclusion: ${displayExclusion}`}
                      value={displayExclusion}
                      onChange={(e) => {
                        const raw = e.target.value.replace(/^Not included:\s*/i, '');
                        onEditChecklist(item.id, raw.trim() ? `Not included: ${raw}` : '');
                      }}
                    />
                  </div>
                  {backingId && onTraceFinding ? (
                    <button
                      id={srcBtnId}
                      type="button"
                      className="btn btn--link"
                      aria-label={`Source for exclusion ${displayExclusion}`}
                      onClick={() => onTraceFinding(backingId, srcBtnId)}
                    >
                      Source
                    </button>
                  ) : null}
                  {item.edited ? <span className="tag-inline tag-inline--edited">Edited by you</span> : null}
                  {item.edited ? (
                    <button
                      type="button"
                      className="btn btn--quiet"
                      aria-label={`Reset "${originalExclusion}"`}
                      onClick={() => onEditChecklist(item.id, item.original)}
                    >
                      Reset
                    </button>
                  ) : null}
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
        </div>
      ) : null}

      {openItems.length > 0 ? (
        <>
          <h3 className="checklist-group-title">Still to confirm ({openItems.length})</h3>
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
  );
}
