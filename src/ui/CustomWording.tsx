import type { DecisionKey } from '../engine';

/**
 * The person's own wording for one brief field, a separate entry beside the preset choices (owner's acceptance
 * change, 8 Dec 2026). It never replaces the client's quoted words or an AI pick, and the brief and every
 * export show it labelled as theirs.
 */
export function CustomWording({ fieldKey, title, value, onChange, idPrefix = 'custom' }: {
  fieldKey: DecisionKey;
  title: string;
  value: string;
  onChange: (text: string) => void;
  idPrefix?: string;
}) {
  const id = `${idPrefix}-${fieldKey}`;
  return (
    <div className="custom-wording">
      <label htmlFor={id} className="custom-wording__label">
        Your own wording<span className="visually-hidden"> for {title}</span>
      </label>
      <input
        id={id}
        name={id}
        type="text"
        className="field-input custom-wording__input"
        value={value}
        placeholder="Kept apart from the client’s words and AI picks"
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
