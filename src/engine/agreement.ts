import { NON_COMMITTING_ANSWER_RE } from './draft';
import { projectScope } from './phase';
import type { Draft, Review } from './types';

const months = 'january february march april may june july august september october november december'.split(' ');
const month = (word: string) => months.find(m => m === word || m.slice(0, 3) === word) ?? word;
const counts = 'zero one two three four five six seven eight nine ten eleven twelve'.split(' ');

// Limit spelling repair to common terms and mechanical typos. Fuzzy matching entire
// descriptions could hide a small but meaningful change such as "no" becoming "now".
const spelling = new Map<string, string>();
for (const word of ('website landing contact design platform features project launch budget deadline deliverable ' +
  'ecommerce development integration payment gallery booking calendar online business portfolio ' +
  'newsletter responsive dashboard mobile hubspot wordpress shopify checkout').split(' ')) {
  for (let i = 0; i < word.length; i++) {
    const head = word.slice(0, i), tail = word.slice(i + 1);
    spelling.set(head + word[i] + word[i] + tail, word);
    if (i > 0 && tail) spelling.set(head + tail, word);
    if (tail) spelling.set(head + tail[0] + word[i] + tail.slice(1), word);
  }
}

function amount(_all: string, digits: string, unit: string | undefined) {
  if (!unit && !/[,.]/.test(digits)) return digits;
  const multiplier = unit === 'k' ? 1000 : unit?.startsWith('lakh') ? 100000 : unit === 'million' ? 1000000 : 1;
  const value = Number(digits.replaceAll(',', '')) * multiplier;
  return Number.isSafeInteger(value) ? String(value) : _all;
}

/** Canonicalize unambiguous equivalents only. The original wording always supplies the exports. */
function terms(value: string) {
  return value.normalize('NFKC').toLowerCase()
    .replace(/\b(?:inr|rs\.?)\s*(?=\d)/g, '₹').replace(/([₹$€£])\s+/g, '$1')
    .replace(/\b(\d+(?:,\d{2,3})*(?:\.\d+)?)(?:\s*(k|lakhs?|million))?\b/g, amount)
    .replace(/\b([a-z]+)\b/g, word => spelling.get(word) ?? month(word))
    .replace(/\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?=[ -]+(?:pages?|screens?|days?|weeks?|months?|rounds?|years?)\b)/g, word => String(counts.indexOf(word)))
    .replace(/\b(\d{1,2})(?:st|nd|rd|th)\b/g, '$1')
    .replace(/\b([a-z]+)\s+(\d{1,2})\b/g, (match, m, d) => months.includes(m) ? d + ' ' + m : match)
    .replace(/\b(\d{1,2}) (January|February|March|April|May|June|July|August|September|October|November|December)\b,?\s*(?:\((\d{4})-(\d\d)-(\d\d)\)|(\d{4})\b)?/gi,
      (match, d, m, year, mm, dd, writtenYear) => {
        const index = months.indexOf(m) + 1;
        if (year && (Number(mm) !== index || Number(dd) !== Number(d))) return match;
        return [year || writtenYear, String(index).padStart(2, '0'), d.padStart(2, '0')].filter(Boolean).join('-') + ' ';
      })
    .replace(/\s+/g, ' ').trim().replace(/[.!]+$/, '')
    .replace(/^(?:a|an|the)\s+/, '')
    .split(/\s*;\s*/).filter(Boolean).sort().join('; ');
}

function agreement(draft: Draft, review: Review): Record<string, string> {
  const scope = projectScope(draft, review);
  const values: Record<string, string> = {};
  for (const { field, confirmed, assumed } of scope.fields) {
    let value = terms(confirmed);
    if (field.key === 'deadline' && /^\d{2}-\d{2}$/.test(value)) {
      const original = terms(field.original ?? '');
      if (/^\d{4}-\d{2}-\d{2}$/.test(original) && original.endsWith('-' + value)) value = original;
    }
    values[field.title] = value;
    if (assumed) values[field.title + ' (assumed)'] = terms(assumed);
  }
  const list = (entries: string[]) => entries.map(terms).filter(Boolean).sort().join('; ');
  values['Launch scope'] = list(scope.launch.map(c => c.text));
  values.Later = list(scope.later.map(c => c.value));
  values['Not included'] = list(scope.exclusions.map(c => c.text.replace(/^Not included:\s*/i, '')));
  for (const kind of ['responsibility', 'constraint']) {
    values[kind === 'responsibility' ? 'Responsibilities' : 'Limits and checks'] =
      list(draft.checklist.filter(c => !c.open && c.kind === kind).map(c => c.text));
  }
  values['Other answers'] = list(Object.values(draft.questionAnswers ?? {})
    .filter(qa => qa.answer.trim() && !NON_COMMITTING_ANSWER_RE.test(qa.answer.trim()))
    .map(qa => qa.text + ' ' + qa.answer + (qa.by === 'ai' ? ' (assumed)' : '')));
  return values;
}

/** Snapshot of the agreement only. No navigation, sent versions, task progress or preview state. */
export function agreementKey(draft: Draft, review: Review): string {
  return JSON.stringify(agreement(draft, review));
}

function differences(previousKey: string, draft: Draft, review: Review) {
  const current = agreement(draft, review);
  let previous: Record<string, string>;
  try {
    previous = JSON.parse(previousKey);
    if (!previous || typeof previous !== 'object' || Object.values(previous).some(value => typeof value !== 'string')) return null;
  } catch {
    return null;
  }
  const keys = new Set([...Object.keys(current), ...Object.keys(previous)]);
  return [...keys].filter(key => current[key] !== previous[key]).map(key => ({
    key, before: previous[key] ?? '', after: current[key] ?? '',
  }));
}

export function agreementChanges(previousKey: string, draft: Draft, review: Review): string[] {
  const changes = differences(previousKey, draft, review);
  if (!changes) return ['The previous review could not be compared. Please check the agreement again.'];
  return changes.map(({ key, before, after }) => key + ' — ' + (before || 'Open') + ' → ' + (after || 'Open'));
}

/** Only offer a wording confirmation for a rewrite, never for a phase, amount or quantity change. */
export function canConfirmWording(previousKey: string, draft: Draft, review: Review) {
  const changes = differences(previousKey, draft, review);
  const fixed = (text: string) => text.match(/[\d.,]+|[₹$€£%<>;]|\b(?:no|not|never|without|exclude\w*|include\w*|only|later|launch|before|after|less|more|under|over|up to|minimum|maximum)\b/g)?.join('|');
  return Boolean(changes?.length && changes.every(({ key, before, after }) =>
    !/^(?:Budget|Deadline|Later|Not included|Out of scope|Other answers)\b/.test(key) &&
    before && after && fixed(before) === fixed(after) &&
    before.split(/\s+/).some(word => word.length > 3 && after.split(/\s+/).includes(word))));
}
