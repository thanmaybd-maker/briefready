import { META, type Constraint, type DecisionKey, type Draft, type Finding, type Review } from '../engine';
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

/** Fallback suggested questions when a Missing decision sits outside the top-7 client message cap. */
export const DEFAULT_MISSING_QUESTIONS: Record<DecisionKey, string> = {
  deliverable: 'What exactly should be built: a website, an online store, an app or something else?',
  deadline: 'By what date does this need to be live?',
  pages: 'Which pages do you need at launch (for example Home, About, Services, Contact)?',
  features: 'What should visitors be able to do on it, for example contact you, book, pay or log in?',
  budget: 'What budget have you set for this project?',
  content: 'Who will write the text for the pages, and when will it be ready?',
  integrations: 'Does it need to connect to any other service, such as payments, WhatsApp, maps or a booking tool?',
  platform: 'Do you prefer a platform (for example WordPress, Webflow or custom code), or should I choose?',
  assets: 'Do you have a logo, brand colours and photos, or should I source them?',
  hosting: 'Do you already have a domain and hosting, or should I set them up?',
  acceptance: 'How will you decide the work is finished, who signs it off, and how many rounds of changes are included?',
  exclusions: 'Is there anything you definitely do not want included at this stage?',
};

/** Natural human wording for Missing decision rows (avoids awkward "No out of scope found"). */
export function formatMissingCopy(decision: DecisionKey): string {
  if (decision === 'exclusions') {
    return 'No exclusions or out-of-scope items mentioned in the request.';
  }
  return `No ${META[decision].title.toLowerCase()} found in the request`;
}

/**
 * Product-language polish for finding explanations without mutating engine output:
 *   - replaces internal "the rules do not recognise" phrasing on review items
 *   - interpolates the actual matched urgency quote ("ASAP") instead of hardcoded "soon"
 */
export function formatFindingReason(f: Finding): string {
  if (f.kind === 'review' && /the rules do not recognise/i.test(f.reason)) {
    return 'Unclassified scope detail: check whether this adds a specific deliverable or feature.';
  }
  const quote = f.spans[0]?.text?.trim();
  if (
    f.kind === 'vague' &&
    f.decision === 'deadline' &&
    quote &&
    quote.toLowerCase() !== 'soon' &&
    f.reason.includes('"soon"')
  ) {
    return f.reason.replace('"soon"', `"${quote}"`);
  }
  return f.reason;
}

/** Returns true if the user has edited fields, checklist items, questions, findings, sent records, or merged replies. */
export function hasManualChanges(
  draft: Draft | null,
  findingChanges: FindingChange[],
  review?: Review | null,
  appliedRepliesCount = 0,
): boolean {
  if (findingChanges.length > 0 || appliedRepliesCount > 0) return true;
  if (!draft) return false;
  if (
    draft.confirmedScope ||
    draft.sentScopeId ||
    (draft.sentQuestionIds?.length ?? 0) > 0 ||
    (draft.previousSends?.length ?? 0) > 0 ||
    (draft.removedChecklist?.length ?? 0) > 0
  ) {
    return true;
  }
  if (
    draft.fields.some((f) => f.edited || f.answeredInReview || f.customWording) ||
    Object.keys(draft.questionAnswers ?? {}).length > 0 ||
    draft.checklist.some((c) => c.edited || c.added || c.done || c.movedByPerson) ||
    draft.questions.some((q) => q.edited || q.added || !q.included || (q.customOptions?.length ?? 0) > 0)
  ) {
    return true;
  }
  if (review) {
    const origOrder = review.questions.map((q) => q.id);
    const curOrder = draft.questions.filter((q) => !q.added && origOrder.includes(q.id)).map((q) => q.id);
    const origFiltered = origOrder.filter((id) => curOrder.includes(id));
    if (curOrder.length === origFiltered.length && curOrder.some((id, idx) => id !== origFiltered[idx])) {
      return true;
    }
  }
  return false;
}
