import type { Constraint, Draft } from '../engine';
import type { FindingChange } from './storage';

const INFERRED_DATE_RE = /^(.*?)\s*\((\d{4}-\d{2}-\d{2})\)$/;

export interface FormattedDateValue {
  primary: string;
  inferredIso: string | null;
}

/**
 * Splits engine date values like "12 March (2027-03-12)" into the client's
 * phrasing (primary) and the inferred ISO date (secondary metadata, Part B M7).
 */
export function splitInferredDate(value: string): FormattedDateValue {
  const match = INFERRED_DATE_RE.exec(value.trim());
  if (!match || !match[1] || !match[2]) {
    return { primary: value, inferredIso: null };
  }
  return {
    primary: match[1].trim(),
    inferredIso: match[2],
  };
}

/** Turns a structured constraint comparator into plain words (e.g. "<" 2 MB -> "must be less than 2 MB"). */
export function formatConstraintWords(c: Constraint): string {
  const unit = c.unit ? ` ${c.unit}` : '';
  switch (c.comparator) {
    case '<':
      return `must be less than ${c.value}${unit}`;
    case '<=':
      return `must be at most ${c.value}${unit}`;
    case '>':
      return `must be more than ${c.value}${unit}`;
    case '>=':
      return `must be at least ${c.value}${unit}`;
    case '=':
      return `must equal ${c.value}${unit}`;
    case 'between':
      return `must be between ${c.value} and ${c.max ?? c.value}${unit}`;
  }
}

/** Returns true if the user has edited fields, checklist items, questions, or findings. */
export function hasManualChanges(
  draft: Draft | null,
  findingChanges: FindingChange[],
): boolean {
  if (findingChanges.length > 0) return true;
  if (!draft) return false;
  return (
    draft.fields.some((f) => f.edited) ||
    draft.checklist.some((c) => c.edited || c.added || c.done) ||
    draft.questions.some((q) => q.edited || q.added || !q.included)
  );
}
