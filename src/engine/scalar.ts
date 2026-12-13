const DIRECT_REJECTION = /\b(?:not|neither|nor|never|isn['’]?t|wasn['’]?t|won['’]?t|can['’]?t|cannot|don['’]?t|afford|cancel(?:led|ed)?|drop(?:ped)?|skip(?:ped)?|avoid(?:ed)?|instead of|rather than)(?:\s+(?:be|set|spend|pay|afford|launch|deliver|go live|budget|the|it|for|on|by|at|to|around|about|exactly|a)){0,4}[\s,:-]*$/i;
const LIST_JOIN = /(?:,\s*|\b(?:or|nor|and)\s+)(?:(?:on|by|at|for)\s+)?$/i;
const PRICE = /^(?:(?:rs\.?|inr|usd|eur|gbp|[₹$€£])\s*)?\d[\d,]*(?:\.\d+)?(?:\s*(?:k|l|lakhs?|lacs?|crores?|thousand|million))?(?:\s*(?:rupees?|rs\.?|inr|usd|eur|gbp|dollars?|euros?|pounds?))?$/i;
const DATE = /^(?:on\s+|by\s+)?(?:(?:\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?)|(?:\d{1,2}(?:st|nd|rd|th)?\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:\s+\d{1,2}(?:st|nd|rd|th)?)?(?:,?\s+\d{4})?)$/i;

/** A rejection can span coordinated scalar values but cannot cross a new subject or a correction. */
export function isRejectedScalar(text: string, start: number): boolean {
  const lead = text.slice(Math.max(0, start - 160), start);
  if (DIRECT_REJECTION.test(lead)) return true;
  if (!LIST_JOIN.test(lead)) return false;
  // Only carry the negative cue over a list of prices or dates. Do not treat thousands separators as list commas.
  const parts = lead.split(/\s*(?:,\s+(?:(?:or|and|nor)\s+)?|\s+(?:or|and|nor)\s+)\s*/i);
  parts.pop();
  while (parts.length) {
    const prior = parts.pop()!.trim();
    for (const token of prior.matchAll(/\S+/g)) {
      const value = prior.slice(token.index);
      if ((PRICE.test(value) || DATE.test(value)) && DIRECT_REJECTION.test(prior.slice(0, token.index))) return true;
    }
    if (!PRICE.test(prior) && !DATE.test(prior)) return false;
  }
  return false;
}

/** Normalize currency aliases without converting between currencies or assuming a currency for bare figures. */
export function currencyOf(text: string): string {
  if (/₹|\b(?:rs|inr|rupees?)(?=\b|\d)/i.test(text)) return 'INR';
  if (/\$|\b(?:usd|dollars?)(?=\b|\d)/i.test(text)) return 'USD';
  if (/£|\b(?:gbp|pounds?)(?=\b|\d)/i.test(text)) return 'GBP';
  if (/€|\b(?:eur|euros?)(?=\b|\d)/i.test(text)) return 'EUR';
  return '';
}

/** Rejecting or declaring a single amount/date unaffordable or impossible (English or Hinglish) never confirms it. */
export const REJECT_VALUE_RE = /\b(?:can['’]?t\s+(?:afford|do|pay|meet|make|manage)|cannot\s+(?:afford|be|do|pay|meet|make)|won['’]?t\s+(?:work|do|be)|cancel(?:led|ed)?|too\s+(?:high|much|expensive|steep|tight|soon|early)|unaffordable|impossible|out\s+of\s+(?:(?:the|our|my|their)\s+)?(?:budget|reach|question)|nahi\s+ho\s+payega|nahin?\s+ho\s+pa(?:yega|ega)|nahi\s+chalega|mushkil\s+hai)\b/i;
