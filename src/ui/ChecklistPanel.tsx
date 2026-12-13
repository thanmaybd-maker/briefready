import { useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { isSettledLaunchField, openChecklistItems, projectScope, scopeOf, splitByScope, TO_BE_CONFIRMED, type ChecklistKind, type DecisionKey, type Draft, type DraftChecklistItem, type Review, type ScopeGroup } from '../engine';
import { DEFAULT_MISSING_QUESTIONS, formatConstraintWords } from '../utils/formatters';
import { EditorStepNav } from './EditorStepNav';

interface ChecklistPanelProps {
  draft: Draft;
  review?: Review;
  onTraceFinding?: (findingId: string, returnElId: string) => void;
  onToggleChecklist: (id: string) => void;
  onEditChecklist: (id: string, text: string) => void;
  onAddChecklist: (text: string) => void;
  onMoveChecklistPhase?: (id: string, to: ScopeGroup) => void;
  onRemoveChecklist: (id: string) => void;
  /** Step navigation when the checklist is its own Full Editor step. */
  onBackToBrief?: () => void;
  onNextToQuestions?: () => void;
  includedQuestionsCount?: number;
  /** Phones: View original and Edit request, under the checklist. */
  mobileUtilitySlot?: ReactNode;
}

const GROUPED_KINDS = new Set(['exclusion', 'responsibility', 'constraint']);
const KEY_OF_KIND: Partial<Record<ChecklistKind, DecisionKey>> = {
  deliverable: 'deliverable',
  page: 'pages',
  feature: 'features',
  integration: 'integrations',
  exclusion: 'exclusions',
};

/** A quiet remove control: one small cross per row instead of a bordered "Remove" button on every line. */
function RemoveIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
      <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" fill="none" />
    </svg>
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Each item is one line of text that wraps to show every word (a phone no longer cuts "People can order
 * cakes on WhatsApp" short). Enter adds no line break, and pasted line breaks become spaces.
 */
const oneLine = (value: string) => value.replace(/[ \t]*[\r\n]+[ \t]*/g, ' ');
const keepOneLine = (e: KeyboardEvent<HTMLTextAreaElement>) => {
  if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.preventDefault();
};

export function ChecklistPanel({
  draft,
  review,
  onTraceFinding,
  onToggleChecklist,
  onEditChecklist,
  onAddChecklist,
  onMoveChecklistPhase,
  onRemoveChecklist,
  onBackToBrief,
  onNextToQuestions,
  includedQuestionsCount = 0,
  mobileUtilitySlot,
}: ChecklistPanelProps) {
  const [newItemText, setNewItemText] = useState('');
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const scope = projectScope(draft, review);
  const deliverableItems = draft.checklist.filter((c) => !c.open && !GROUPED_KINDS.has(c.kind));
  const { later: laterDeliverables } = splitByScope(deliverableItems);
  const editingRow = editingRowId ? draft.checklist.find((c) => c.id === editingRowId && !c.open && !c.text.trim()) : undefined;
  const launchDeliverables =
    editingRow && !GROUPED_KINDS.has(editingRow.kind) && scopeOf(editingRow) === 'launch' && !scope.launch.some((c) => c.id === editingRow.id)
      ? [...scope.launch, editingRow]
      : scope.launch;
  const responsibilityItems = draft.checklist.filter((c) => !c.open && c.kind === 'responsibility');
  const constraintItems = draft.checklist.filter((c) => !c.open && c.kind === 'constraint');
  const exclusionItems =
    editingRow && editingRow.kind === 'exclusion' && !scope.exclusions.some((c) => c.id === editingRow.id)
      ? [...scope.exclusions, editingRow]
      : scope.exclusions;
  const openItems = openChecklistItems(draft, review);
  const openDecisionKeys = new Set(
    openItems
      .filter((c) => c.id.startsWith('check-open-'))
      .map((c) => c.id.slice('check-open-'.length)),
  );
  const reopenedOpenNotes = draft.fields
    .filter((f) => {
      if (openDecisionKeys.has(f.key)) return false;
      if (isSettledLaunchField(draft, f, review)) return false;
      const movedLater = draft.checklist.some(
        (c) => !c.open && c.movedByPerson && scopeOf(c) === 'later' && KEY_OF_KIND[c.kind] === f.key,
      );
      const removedItem = draft.removedChecklist?.some((r) => KEY_OF_KIND[r.kind] === f.key);
      return Boolean(movedLater || removedItem || f.edited);
    })
    .map((f) => {
      const movedLater = draft.checklist.some(
        (c) => !c.open && c.movedByPerson && scopeOf(c) === 'later' && KEY_OF_KIND[c.kind] === f.key,
      );
      const removedItem = draft.removedChecklist?.some((r) => KEY_OF_KIND[r.kind] === f.key);
      const reason = movedLater
        ? 'Moved to Later — nothing confirmed for launch'
        : removedItem
          ? 'Removed from launch scope'
          : 'Cleared in draft';
      return {
        key: f.key,
        title: f.title,
        reason,
        question: DEFAULT_MISSING_QUESTIONS[f.key],
      };
    });
  const reviewById = new Map((review?.checklist ?? []).map((item) => [item.id, item]));
  const findingsById = new Map((review?.findings ?? []).map((f) => [f.id, f]));
  const summary = [
    launchDeliverables.length ? plural(launchDeliverables.length, 'launch item', 'launch items') : '',
    laterDeliverables.length ? plural(laterDeliverables.length, 'phase 2 item', 'phase 2 items') : '',
    responsibilityItems.length ? plural(responsibilityItems.length, 'responsibility', 'responsibilities') : '',
    constraintItems.length ? plural(constraintItems.length, 'limit', 'limits') : '',
    exclusionItems.length ? `${exclusionItems.length} not included` : '',
  ].filter(Boolean);
  const checkable = [...launchDeliverables, ...responsibilityItems, ...constraintItems];
  const doneCount = checkable.filter((c) => c.done).length;

  const handleAddSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!newItemText.trim()) return;
    onAddChecklist(newItemText);
    setNewItemText('');
  };

  /** Edited tag, Reset, Source and the remove cross: the same quiet strip on every row. */
  const rowActions = (
    item: DraftChecklistItem,
    removeName: string,
    resetName: string,
    srcBtnId: string,
    srcLabel: string,
    phaseTarget?: ScopeGroup,
  ) => {
    const backingId = reviewById.get(item.id)?.findingIds[0];
    return (
      <div className="checklist-row__actions">
        {item.edited ? <span className="tag-inline tag-inline--edited">Edited by you</span> : null}
        {item.edited ? (
          <button
            type="button"
            className="btn btn--link btn--small"
            aria-label={`Reset "${resetName}"`}
            onClick={() => onEditChecklist(item.id, item.original)}
          >
            Reset
          </button>
        ) : null}
        {phaseTarget && onMoveChecklistPhase ? (
          <button
            type="button"
            className="btn btn--link btn--small"
            onClick={() => onMoveChecklistPhase(item.id, phaseTarget)}
          >
            {phaseTarget === 'later' ? 'Move to later' : 'Move to launch'}
            <span className="visually-hidden">{` "${item.text}"`}</span>
          </button>
        ) : null}
        {backingId && onTraceFinding ? (
          <button
            id={srcBtnId}
            type="button"
            className="btn btn--link btn--small"
            aria-label={srcLabel}
            onClick={() => onTraceFinding(backingId, srcBtnId)}
          >
            Source
          </button>
        ) : null}
        <button
          type="button"
          className="btn btn--icon"
          aria-label={`Remove "${removeName}"`}
          title="Remove"
          onClick={() => onRemoveChecklist(item.id)}
        >
          <RemoveIcon />
        </button>
      </div>
    );
  };

  const renderCheckableRow = (item: DraftChecklistItem, kindLabel: string, moveTarget?: ScopeGroup) => {
    const backingId = reviewById.get(item.id)?.findingIds[0];
    const backingFinding = backingId ? findingsById.get(backingId) : undefined;
    const constraintNote =
      item.kind === 'constraint' && backingFinding?.constraint
        ? formatConstraintWords(backingFinding.constraint)
        : null;

    return (
      <li key={item.id} className={`checklist-row${item.done ? ' checklist-row--done' : ''}`}>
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
          <textarea
            id={`chk-text-${item.id}`}
            name={`chk-text-${item.id}`}
            rows={1}
            className={`field-input checklist-row__input${item.done ? ' checklist-row__input--done' : ''}`}
            aria-label={`Edit ${kindLabel}: ${item.text}`}
            value={item.text}
            onFocus={() => setEditingRowId(item.id)}
            onBlur={() => setEditingRowId((cur) => (cur === item.id ? null : cur))}
            onKeyDown={keepOneLine}
            onChange={(e) => {
              setEditingRowId(item.id);
              onEditChecklist(item.id, oneLine(e.target.value));
            }}
          />
          {item.done ? <span className="tag-inline checklist-row__done-label">Completed</span> : null}
          {constraintNote ? <span className="checklist-row__note">{constraintNote}</span> : null}
        </div>
        {rowActions(item, item.text, item.original, `source-chk-${item.id}`, `Source for ${item.text}`, moveTarget)}
      </li>
    );
  };

  const group = (id: string, title: string, items: DraftChecklistItem[], kindLabel: string) =>
    items.length > 0 ? (
      <div id={id} className="checklist-group">
        <h4 className="checklist-group-title">
          {title} <span className="agate checklist-group-title__count">{items.length}</span>
        </h4>
        <ul className="checklist-list" aria-label={title}>
          {items.map((item) => renderCheckableRow(item, kindLabel))}
        </ul>
      </div>
    ) : null;

  return (
    <section id="checklist-section" className="result-section checklist-calm" aria-labelledby="checklist-heading">
      <header className="step-head">
        <div className="step-head__titles">
          <h3 id="checklist-heading" tabIndex={-1} className="step-head__title">Checklist</h3>
          <p className="step-head__meta">
            {summary.length ? summary.join(' · ') : 'Nothing to check yet'}
            {checkable.length > 0 ? (
              <>
                {' '}· <strong className="agate">{doneCount}</strong> of {checkable.length} done
              </>
            ) : null}
          </p>
        </div>
      </header>

      <div id="deliverables-group" className="checklist-group">
        <h4 className="checklist-group-title">
          Launch scope <span className="agate checklist-group-title__count">{launchDeliverables.length}</span>
        </h4>
        {launchDeliverables.length === 0 ? (
          <p className="section-intro">{TO_BE_CONFIRMED}: no concrete launch deliverables confirmed yet.</p>
        ) : (
          <ul className="checklist-list" aria-label="Deliverables">
            {launchDeliverables.map((item) =>
              renderCheckableRow(item, 'deliverable', item.kind === 'deliverable' ? undefined : 'later'),
            )}
          </ul>
        )}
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
      </div>

      {laterDeliverables.length > 0 ? (
        <div id="later-group" className="checklist-group">
          <h4 className="checklist-group-title">
            Later (phase 2) <span className="agate checklist-group-title__count">{laterDeliverables.length}</span>
          </h4>
          <ul className="checklist-list" aria-label="Later (phase 2)">
            {laterDeliverables.map((item) => renderCheckableRow(item, 'later item', 'launch'))}
          </ul>
        </div>
      ) : null}

      {group('responsibilities-group', 'Responsibilities', responsibilityItems, 'responsibility')}
      {group('constraints-group', 'Limits and checks', constraintItems, 'limit or check')}

      {exclusionItems.length > 0 ? (
        <div id="exclusions-group" className="checklist-group">
          <h4 className="checklist-group-title">
            Not included <span className="agate checklist-group-title__count">{exclusionItems.length}</span>
          </h4>
          <ul className="checklist-list" aria-label="Not included">
            {exclusionItems.map((item) => {
              const displayExclusion = item.text.replace(/^Not included:\s*/i, '');
              const originalExclusion = item.original.replace(/^Not included:\s*/i, '');
              return (
                <li key={item.id} className="checklist-row checklist-row--excluded">
                  <span className="exclusion-marker" aria-hidden="true">
                    Excluded
                  </span>
                  <div className="checklist-row__main">
                    <textarea
                      id={`excl-text-${item.id}`}
                      name={`excl-text-${item.id}`}
                      rows={1}
                      className="field-input checklist-row__input"
                      aria-label={`Edit exclusion: ${displayExclusion}`}
                      value={displayExclusion}
                      onFocus={() => setEditingRowId(item.id)}
                      onBlur={() => setEditingRowId((cur) => (cur === item.id ? null : cur))}
                      onKeyDown={keepOneLine}
                      onChange={(e) => {
                        setEditingRowId(item.id);
                        const raw = oneLine(e.target.value).replace(/^Not included:\s*/i, '');
                        onEditChecklist(item.id, raw.trim() ? `Not included: ${raw}` : '');
                      }}
                    />
                  </div>
                  {rowActions(item, displayExclusion, originalExclusion, `source-excl-${item.id}`, `Source for exclusion ${displayExclusion}`)}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {openItems.length > 0 || reopenedOpenNotes.length > 0 ? (
        <div id="open-checklist-group" className="checklist-group">
          <h4 className="checklist-group-title">
            Still to confirm ({openItems.length + reopenedOpenNotes.length})
          </h4>
          <ul className="open-checklist-list">
            {openItems.map((item) => (
              <li key={item.id} className="open-checklist-tag">
                {item.text}
              </li>
            ))}
            {reopenedOpenNotes.map((note) => (
              <li key={`reopened-${note.key}`} className="open-checklist-tag open-checklist-tag--reopened">
                <strong>{note.title}:</strong> {note.reason}. Next question: {note.question}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {mobileUtilitySlot}

      {onNextToQuestions ? (
        <EditorStepNav
          step={2}
          back={onBackToBrief ? { label: 'Back to brief', onClick: onBackToBrief } : undefined}
          next={{ label: 'Next: Client questions', onClick: onNextToQuestions }}
          hint={includedQuestionsCount === 1 ? '1 question to send' : `${includedQuestionsCount} questions to send`}
        />
      ) : null}
    </section>
  );
}
