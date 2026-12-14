import type { CloudAddition } from '../ai/cloud';
import { proposalAllowed } from '../ai/proposal-audit';
import {
  addCloudItem, addQuestion, editField, META, moveChecklistItem, projectScope, removeChecklistItem, scopeOf,
  type DecisionKey, type Draft, type Review, type ScopeGroup,
} from '../engine';
import { quoteVerdict } from '../engine/policy';
import { excludedText, respectsExclusions } from './decide';
import { fitsClient } from './guide';
import type { AppState } from './state';

const PREFERENCE = 'briefready.cloud-refinement';
let memoryPreference: { enabled: boolean; persisted: boolean } | null = null;

export function readCloudPreference(): boolean {
  if (memoryPreference && !memoryPreference.persisted) return memoryPreference.enabled;
  try {
    return localStorage.getItem(PREFERENCE) !== 'off';
  } catch {
    return memoryPreference ? memoryPreference.enabled : true;
  }
}

export function saveCloudPreference(enabled: boolean): void {
  let persisted = false;
  try {
    localStorage.setItem(PREFERENCE, enabled ? 'on' : 'off');
    persisted = localStorage.getItem(PREFERENCE) === (enabled ? 'on' : 'off');
  } catch {
    persisted = false;
  }
  memoryPreference = { enabled, persisted };
}

export function resetCloudPreferenceMemory(): void {
  memoryPreference = null;
}

type Change =
  | { type: 'move'; row: string; to: ScopeGroup }
  | { type: 'remove'; row: string }
  | { type: 'question' }
  | { type: 'wording' }
  | { type: 'addition'; cloud?: CloudAddition };

export type AiSuggestion = {
  id: string;
  key: DecisionKey;
  current: string;
  proposed: string;
  reason: string;
  affects: string;
  quote: string;
  source: string;
  change: Change;
  version: string;
};
export function dismissalSignature(item: AiSuggestion): string {
  return JSON.stringify([item.proposed, item.quote, item.version]);
}

type EditGroup = { before: Draft; after: Draft; projectId: string; seq: number };
export type AiEditState = { group?: EditGroup; message?: string; dismissed?: Record<string, string> };
export type AiEditAction =
  | { type: 'APPLY_AI_EDITS'; selected: AiSuggestion[]; seq?: number }
  | { type: 'UNDO_AI_EDITS' }
  | { type: 'DISMISS_AI_EDIT'; item: AiSuggestion }
  | { type: 'SHOW_DISMISSED_AI_EDITS' };

const normalize = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const rules = 'BriefReady rules';
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const payment = /\b(?:deposit|down[ -]?payment|upfront(?:\s+payment)?|advance\s+payment|payment\s+(?:terms?|schedule|milestones?|split)|balance\s+(?:due|on\s+(?:delivery|completion|launch))|instalments?|installments?|milestones?\s+payments?|\d+(?:\.\d+)?%\s+(?:upfront|advance|on\s+(?:signing|booking|start|kickoff|delivery|completion|launch|approval)))\b/i;
const visitorPayment = /\b(?:visitors?|customers?|guests?|users?|students?|patients?|members?|buyers?|shoppers?|clients?['’]s?\s+customers?)\b[^.;!?]{0,70}\b(?:pay|paying|deposit|book(?:ing)?|checkout|fee|upfront)\b|\b(?:booking|table|seat|ticket|wheel|appointment|class|rental|security)\s+deposit\b/i;
const deposit = /\b(?:deposit|down[ -]?payment|upfront payment|advance payment)\b/i;
const negative = /\b(?:no|never|without|exclude[ds]?|skip|omit|not|don['’]t|won['’]t|instead of|out of scope)\b/i;
const uncertain = /\b(?:maybe|might|could|possibly|optional|unsure|consider|perhaps|if|example)\b|\?/i;
const amount = /(?:(?:[₹$£€]|rs\.?|inr|usd)\s*\d|\d[\d,.]*\s*(?:%|per\s*cent|k\b|rupees|usd|inr|dollars)|\b(?:half|quarter|one third|\d{3,})\b)/i;

const CLAUSE_ABBR_RE = /(?:^|[\s(])(?:rs|mr|mrs|ms|dr|prof|vs|etc|no|e\.g|i\.e)$/i;

/** Split request sentences/clauses without breaking decimals (12.5%, ₹2,500.50), domains, or Rs. abbreviations. */
function splitRequestClauses(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '\n' || ch === ';' || ch === '!' || ch === '?') {
      const piece = text.slice(start, ch === '\n' || ch === ';' ? i : i + 1).trim();
      if (piece) out.push(piece);
      start = i + 1;
      continue;
    }
    if (ch === '.') {
      const prev = i > 0 ? text[i - 1]! : '';
      const next = i + 1 < text.length ? text[i + 1]! : '';
      if (/\d/.test(prev) && /\d/.test(next)) continue;
      if (/[A-Za-z0-9]/.test(prev) && /[A-Za-z]/.test(next)) continue;
      if (next === ' ' && CLAUSE_ABBR_RE.test(text.slice(start, i))) continue;
      const piece = text.slice(start, i + 1).trim();
      if (piece) out.push(piece);
      start = i + 1;
    }
  }
  const tail = text.slice(start).trim();
  if (tail) out.push(tail);
  return out;
}

function supports(a: CloudAddition, review: Review, draft: Draft) {
  const { item, quote, decision } = a;
  if (!item.trim() || item.length > 160 || quote.length < 4 || !review.request.includes(quote)) return false;
  if (quoteVerdict(review, quote, decision) !== 'ok' || uncertain.test(quote)) return false;
  if (negative.test(quote) !== negative.test(item) || negative.test(quote) !== (decision === 'exclusions')) return false;
  if (/\b(?:later|after launch|phase (?:2|two)|post[- ]launch)\b/i.test(quote)) return false;
  if (!fitsClient(item, quote, excludedText(review, draft), decision)) return false;
  // A sound quote cannot back an arbitrary paraphrase. Require the content words,
  // preserve the numeric tokens and reject any reversal of timing or polarity.
  const digits = (v: string) => v.match(/(?:[₹$£€]\s*)?\d[\d,.]*(?:%|[kKmM])?/g) ?? [];
  if (!same(digits(quote), digits(item))) return false;
  const tokens = (text: string) => normalize(text).split(' ').filter(t => t.length > 1);
  const words = new Set(tokens(quote));
  const neutral = new Set(['the', 'an', 'of', 'for', 'to', 'and', 'with', 'client', 'include', 'add', 'build', 'browsable', 'rotation', 'driven']);
  const content = tokens(item).filter(t => !neutral.has(t));
  if (!content.length || !content.every(t => words.has(t))) return false;
  const at = review.request.indexOf(quote);
  return !review.findings.some(f => !f.dismissed && !f.supersededBy &&
    (f.label === 'confirmed' || f.userConfirmed || f.kind === 'conflict' || f.kind === 'tension') &&
    f.spans.some(s => s.doc === 'request' && s.start < at + quote.length && s.end > at));
}

const CHECKLIST_KIND_OF_DECISION: Partial<Record<DecisionKey, string>> = {
  deliverable: 'deliverable',
  pages: 'page',
  features: 'feature',
  integrations: 'integration',
  exclusions: 'exclusion',
};

export function editTarget(draft: Draft, key: DecisionKey) {
  const kind = CHECKLIST_KIND_OF_DECISION[key];
  return JSON.stringify([
    draft.fields.find(f => f.key === key),
    draft.fields.find(f => f.key === 'exclusions'),
    draft.questions.filter(q => q.decision === key),
    Object.entries(draft.questionAnswers ?? {}).filter(([, qa]) => qa.key === key),
    kind ? draft.checklist.filter(c => !c.open && c.kind === kind).map(c => [c.id, c.text, c.phase ?? 'launch']) : [],
    draft.pendingReplyConflicts?.filter(c => c.decision === key),
  ]);
}

/** Proposals are previews only. The reducer regenerates them against the current draft at approval. */
export function suggestEdits(review: Review, draft: Draft, cloud: CloudAddition[] = []): AiSuggestion[] {
  const allowed = proposalAllowed(review, draft);
  const out: AiSuggestion[] = [];
  const push = (s: Omit<AiSuggestion, 'version'>) => {
    if (out.some(o => o.id === s.id) || draft.pendingReplyConflicts?.some(c => c.decision === s.key)) return;
    out.push({ ...s, version: editTarget(draft, s.key) });
  };
  const field = (key: DecisionKey) => draft.fields.find(f => f.key === key);
  const active = review.findings.filter(f => !f.dismissed && !f.supersededBy && (f.label === 'confirmed' || f.userConfirmed));
  const scope = projectScope(draft, review);
  for (const row of draft.checklist) {
    if (row.open || row.kind === 'exclusion' || row.edited || !row.text.trim()) continue;
    const name = normalize(row.text);
    const excluded = scope.exclusions.find(c => normalize(c.text.replace(/^Not included:\s*/i, '')) === name);
    const exclusion = active.find(f => f.decision === 'exclusions' && normalize(f.relation?.subject ?? f.value) === name);
    if (excluded && exclusion) {
      push({ id: 'exclude:' + row.id, key: 'exclusions', current: row.text + ' · ' + scopeOf(row),
        proposed: row.text + ' · Outside scope', quote: exclusion.spans[0]?.text ?? '',
        reason: 'This checklist entry duplicates an explicit exclusion. Remove it from the work list.',
        affects: 'Checklist, Brief, Exclusions', change: { type: 'remove', row: row.id }, source: rules });
      continue;
    }
    const original = review.checklist.find(c => c.id === row.id);
    const proof = active.find(f => original?.findingIds.includes(f.id) && f.decision !== 'exclusions');
    if (!proof || !original || normalize(original.text) !== name || !respectsExclusions(row.text, review, '', draft)) continue;
    const to = scopeOf(original);
    const quote = proof.spans[0]?.text;
    if (!quote || to === scopeOf(row) || (to === 'launch' && !allowed({ text: row.text }))) continue;
    if (review.findings.some(f => f.decision === proof.decision && !f.dismissed && !f.supersededBy && f.kind === 'conflict')) continue;
    push({ id: 'move:' + row.id, key: proof.decision, current: row.text + (to === 'later' ? ' · Launch' : ' · Later'),
      proposed: row.text + (to === 'later' ? ' · Later' : ' · Launch'), quote,
      reason: to === 'later' ? 'The client places this work after launch.' : 'The request includes this in the original launch scope.',
      affects: 'Brief, Checklist, Client questions', change: { type: 'move', row: row.id, to }, source: rules });
  }

  const rawClauses = splitRequestClauses(review.request);
  const clauses = rawClauses.flatMap(s => {
    const t = s.trim();
    if (t.length <= 160 && !negative.test(t) && !uncertain.test(t)) return [t];
    return t.split(',').map(part => part.trim()).filter(Boolean);
  });
  const terms = clauses.filter(s => s.length <= 160 && payment.test(s) && !visitorPayment.test(s) && !negative.test(s) && !uncertain.test(s));
  const budget = field('budget');
  const questions = [...draft.questions, ...(draft.reserve ?? [])];
  const alreadyAsked = (test: RegExp) => questions.some(q => test.test(q.text)) ||
    Object.values(draft.questionAnswers ?? {}).some(q => test.test(q.text));
  const depositClause = terms.find(s => deposit.test(s));
  if (depositClause && !alreadyAsked(deposit) && !clauses.some(s => deposit.test(s) && amount.test(s) && !negative.test(s) && !uncertain.test(s)) &&
      ![budget?.value ?? '', ...(review.replies ?? []).map(r => r.text)].some(v => deposit.test(v) && amount.test(v))) {
    push({ id: 'ask:deposit', key: 'budget', current: 'Deposit amount missing', proposed: 'What amount or percentage is due as a deposit?',
      reason: 'The payment terms mention a deposit without an amount. Ask before quoting.', quote: depositClause,
      source: rules, affects: 'Payment terms, Client questions', change: { type: 'question' } });
  }
  const deliverable = field('deliverable');
  if (deliverable?.value && !deliverable.decidedByAi && !deliverable.answeredInReview && !deliverable.clientAnswer) {
    const value = deliverable.value.trim();
    const clearer = value.replace(/\s+/g, ' ').replace(/^(website|web app|landing page|mobile app|online store)\b/i, word => 'Build a' + (/^[aeiou]/i.test(word) ? 'n ' : ' ') + word.toLowerCase());
    const proof = active.find(f => f.decision === 'deliverable')?.spans[0];
    if (clearer !== value && allowed({ text: clearer }) && !negative.test(value)) {
      push({ id: 'wording:deliverable', key: 'deliverable', current: value, proposed: clearer, quote: proof?.text ?? '',
        reason: 'Use a direct action in the deliverable description and keep the same scope.',
        affects: 'Brief, Checklist', change: { type: 'wording' }, source: rules });
    }
  }

  const first = terms[0];
  if (first && !payment.test(budget?.value ?? '') && !budget?.clientAnswer && !budget?.decidedByAi && allowed({ text: first })) {
    const backed = cloud.find(a => a.decision === 'budget' && normalize(a.quote) === normalize(first) &&
      normalize(a.item) === normalize(first) && review.request.includes(a.quote));
    push({ id: 'payment:terms', key: 'budget', current: budget?.value ?? 'No payment terms', proposed: first,
      reason: 'Keep the payment condition alongside the fee, separate from the project price.',
      quote: first, affects: 'Brief, Budget · payment terms', change: { type: 'addition', ...(backed ? { cloud: backed } : {}) },
      source: backed?.provider ?? rules });
  }
  for (const a of cloud) {
    const f = field(a.decision);
    if (!f || f.clientAnswer || f.decidedByAi || f.edited || payment.test(a.quote) || payment.test(a.item)) continue;
    if (!allowed({ text: a.item, decision: a.decision }) || !supports(a, review, draft)) continue;
    if (f.value && normalize(f.value).includes(normalize(a.item))) continue;
    if (draft.checklist.some(c => normalize(c.text) === normalize(a.item))) continue;
    if (out.some(o => normalize(o.proposed) === normalize(a.item))) continue;
    push({ id: 'extra:' + a.decision + ':' + normalize(a.quote), key: a.decision,
      current: f.value ?? 'No detail recorded', proposed: a.item, quote: a.quote, source: a.provider ?? 'Cloud AI (route unavailable)',
      reason: 'The request mentions this detail. Keep it as a suggestion to confirm with the client.',
      affects: 'Brief, ' + META[a.decision].title + ', Client questions', change: { type: 'addition', cloud: a } });
  }
  return out;
}

function applyOne(draft: Draft, item: AiSuggestion): Draft {
  const change = item.change;
  if (change.type === 'move') return moveChecklistItem(draft, change.row, change.to);
  if (change.type === 'remove') return removeChecklistItem(draft, change.row);
  if (change.type === 'question') return addQuestion(draft, item.proposed);
  const next = change.type === 'wording' ? editField(draft, item.key, item.proposed)
    : addCloudItem(draft, item.key, item.proposed, item.source);
  return { ...next, fields: next.fields.map(f => f.key !== item.key || !f.value ? f : {
    ...f, decisionEvidence: { value: f.value, quote: item.quote, source: item.source },
  }) };
}

// Revert only the changed rows which still match the accepted group. In particular,
// keep new replies, progress ticks, new questions, publication metadata and unrelated edits.
function undoGroup(current: Draft, { before, after }: EditGroup) {
  let preserved = false;
  function restore<T>(rows: T[], old: T[], applied: T[], key: (row: T) => string): T[] {
    const result = [...rows];
    const previous = new Map(old.map(r => [key(r), r]));
    const saved = new Map(applied.map(r => [key(r), r]));
    for (const id of new Set([...previous.keys(), ...saved.keys()])) {
      const was = previous.get(id);
      const expected = saved.get(id);
      if (same(expected, was)) continue;
      const at = result.findIndex(r => key(r) === id);
      const now = result[at];
      if (current.questionAnswers?.[id] || !same(expected, now)) {
        preserved = true;
        continue;
      }
      if (!was) result.splice(at, 1);
      else if (at === -1) result.splice(old.indexOf(was), 0, was);
      else result[at] = was;
    }
    return result;
  }
  const draft = { ...current, title: current.title === after.title ? before.title : current.title,
    fields: restore(current.fields, before.fields, after.fields, f => f.key),
    checklist: restore(current.checklist, before.checklist, after.checklist, c => c.id),
    questions: restore(current.questions, before.questions, after.questions, q => q.id),
    removedChecklist: restore(current.removedChecklist ?? [], before.removedChecklist ?? [], after.removedChecklist ?? [], c => c.id) };
  if (!draft.removedChecklist.length && !before.removedChecklist) return { draft: { ...draft, removedChecklist: undefined }, preserved };
  return { draft, preserved };
}

export function reduceAiEdits(state: AppState, action: AiEditAction, review: Review | null): AppState {
  if (!review || !state.draft || state.composerText !== review.request) return state;
  const current = state.draft;
  const commit = (draft: Draft, aiEdits: AiEditState | undefined): AppState => ({
    ...state, draft, aiEdits, confirmingClear: false, copyFeedback: { kind: 'idle', targetLabel: '', manualText: '' },
  });
  if (action.type === 'DISMISS_AI_EDIT') {
    const dismissed = { ...(state.aiEdits?.dismissed ?? {}), [action.item.id]: dismissalSignature(action.item) };
    return { ...state, aiEdits: { ...state.aiEdits, dismissed } };
  }
  if (action.type === 'SHOW_DISMISSED_AI_EDITS') {
    if (!state.aiEdits) return state;
    const { dismissed: _removed, ...rest } = state.aiEdits;
    void _removed;
    return { ...state, aiEdits: rest.group || rest.message ? rest : undefined };
  }
  const keptDismissed = state.aiEdits?.dismissed ? { dismissed: state.aiEdits.dismissed } : {};
  if (action.type === 'UNDO_AI_EDITS') {
    const group = state.aiEdits?.group;
    if (!group || group.seq !== state.reviewSeq || group.projectId !== state.projectId) return state;
    const { draft, preserved } = undoGroup(current, group);
    return commit(draft, { ...keptDismissed, message: preserved ? 'Undone where unchanged. Your later edits and replies were kept.' : 'Selected edits undone.' });
  }
  if (!action.selected.length || (action.seq !== undefined && action.seq !== state.reviewSeq)) return state;
  const candidates = action.selected.flatMap(a => a.change.type === 'addition' && a.change.cloud ? [a.change.cloud] : []);
  const valid = suggestEdits(review, current, state.cloudAllowed ? candidates : []);
  const selected = valid.filter(s => action.selected.some(item => same(item, s)));
  if (selected.length !== action.selected.length) {
    return commit(current, { ...state.aiEdits, message: 'The draft changed. Review the suggestions again before applying.' });
  }
  const after = selected.reduce(applyOne, current);
  return commit(after, { ...keptDismissed, group: { before: current, after, seq: state.reviewSeq, projectId: state.projectId },
    message: selected.length === 1 ? 'One edit applied.' : selected.length + ' edits applied.' });
}
