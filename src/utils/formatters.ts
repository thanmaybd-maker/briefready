import type { Draft } from '../engine';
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
