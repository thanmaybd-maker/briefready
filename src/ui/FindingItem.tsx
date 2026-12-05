import { META, type DecisionKey, type Finding, type Label } from '../engine';
import { splitInferredDate } from '../utils/formatters';
import { StatusIcon } from './Icons';

interface FindingItemProps {
  finding: Finding;
  isSelected: boolean;
  openQuestionText?: string;
  onSelectQuote: (findingId: string) => void;
  onConfirmFinding: (findingId: string) => void;
  onDismissFinding: (findingId: string) => void;
  onUndoFinding: (findingId: string) => void;
  onEditInBrief: (decision: DecisionKey) => void;
  onPointToIt?: (decision: DecisionKey) => void;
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
  openQuestionText,
  onSelectQuote,
  onConfirmFinding,
  onDismissFinding,
  onUndoFinding,
  onEditInBrief,
  onPointToIt,
}: FindingItemProps) {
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

  const missingCopy = `No ${META[f.decision].title.toLowerCase()} found in the request`;

  return (
    <li
      id={`finding-${f.id}`}
      tabIndex={-1}
      className={`finding-row finding-row--${eff}${isSelected ? ' finding-row--selected' : ''}`}
    >
      <div className="finding-row__badges">
        <span className={`status-badge status-badge--${eff}`}>
          <StatusIcon label={eff} />
          <span>{LABEL_WORD[eff]}</span>
        </span>
        {f.userConfirmed ? <span className="tag-inline tag-inline--edited">Confirmed by you</span> : null}
        {f.kind === 'review' && !f.userConfirmed ? <span className="tag-inline">Needs your review</span> : null}
        {f.isExclusion ? <span className="tag-inline">Exclusion</span> : null}
      </div>

      <p className="finding-row__value">{primaryValue}</p>
      {dateMeta?.inferredIso ? (
        <p className="inferred-date-note">
          Inferred calendar date: <span className="agate">{dateMeta.inferredIso}</span>
        </p>
      ) : null}

      <p className="finding-row__reason">
        {f.kind === 'missing' ? missingCopy : f.reason}
      </p>

      {f.kind === 'missing' && openQuestionText ? (
        <p className="finding-row__reason">Suggested question: {openQuestionText}</p>
      ) : null}

      {f.spans.length > 0 ? (
        <div className="finding-quotes">
          {f.spans.map((span, idx) => (
            <button
              key={`${f.id}-sp-${idx}`}
              type="button"
              className="quote-pill-btn"
              onClick={() => onSelectQuote(f.id)}
            >
              &ldquo;{span.text}&rdquo;
            </button>
          ))}
        </div>
      ) : null}

      {f.kind === 'missing' && onPointToIt ? (
        <div className="finding-row__actions">
          <button
            type="button"
            className="btn btn--quiet"
            onClick={() => onPointToIt(f.decision)}
          >
            Point to it
          </button>
        </div>
      ) : null}

      {f.kind !== 'missing' ? (
        <div className="finding-row__actions">
          {canConfirmDirectly(f) ? (
            <button type="button" className="btn btn--quiet" onClick={() => onConfirmFinding(f.id)}>
              Confirm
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
