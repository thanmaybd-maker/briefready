/** A rejected amount/date is evidence of what the client ruled out, never a proposed value. */
export function isRejectedScalar(text: string, start: number): boolean {
  const lead = text.slice(Math.max(0, start - 90), start);
  return /\b(?:not|never|isn['’]?t|wasn['’]?t|won['’]?t|can['’]?t|cannot|don['’]?t|cancel(?:led|ed)?|drop(?:ped)?|skip(?:ped)?|avoid(?:ed)?|instead of|rather than)(?:\s+(?:be|set|spend|pay|launch|deliver|go live|budget|the|it|for|on|by|at|to|around|about|exactly|a)){0,4}[\s,:-]*$/i.test(lead);
}

/** Normalize currency aliases without converting between currencies or assuming a currency for bare figures. */
export function currencyOf(text: string): string {
  if (/₹|\b(?:rs|inr|rupees?)\b/i.test(text)) return 'INR';
  if (/\$|\b(?:usd|dollars?)\b/i.test(text)) return 'USD';
  if (/£|\b(?:gbp|pounds?)\b/i.test(text)) return 'GBP';
  if (/€|\b(?:eur|euros?)\b/i.test(text)) return 'EUR';
  return '';
}

/** Rejecting or declaring a single amount/date unaffordable or impossible (English or Hinglish) never confirms it. */
export const REJECT_VALUE_RE = /\b(?:can['’]?t\s+(?:afford|do|pay|meet|make|manage)|cannot\s+(?:afford|be|do|pay|meet|make)|won['’]?t\s+(?:work|do|be)|cancel(?:led|ed)?|too\s+(?:high|much|expensive|steep|tight|soon|early)|unaffordable|impossible|out\s+of\s+(?:budget|reach|question)|nahi\s+ho\s+payega|nahin?\s+ho\s+pa(?:yega|ega)|nahi\s+chalega|mushkil\s+hai)\b/i;
