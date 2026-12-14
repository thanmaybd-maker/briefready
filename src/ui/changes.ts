/**
 * One source of truth for "what changed": everything here is derived from the draft and the review on
 * each render, so an answer saved anywhere (the brief, the one-by-one step, Let AI decide, the editor)
 * shows up at once in the updated request, the updated findings, the client questions and every copy.
 */
import { contradictsExclusion } from './guide';
import { buildSentSnapshot, decidedLaunchCount } from '../engine/draft';
import { reviewIssues } from '../engine/reviewIssues';
import { approvalHistory, issueSection } from '../engine/export';
import {
  DECISIONS,
  DISPLAY_ORDER,
  isSettledLaunchField,
  laterEntries,
  launchFieldValue,
  MAX_QUESTION_OPTIONS,
  NON_COMMITTING_ANSWER_RE,
  presetReplies,
  scopeOf,
  settledLaunchCount,
  splitLaunchField,
  type ChecklistKind,
  type DecisionKey,
  type Draft,
  type DraftField,
  type DraftQuestion,
  type Review,
} from '../engine';

const TITLE: Record<string, string> = Object.fromEntries(DECISIONS.map((d) => [d.key, d.title]));

const KEY_OF_KIND: Partial<Record<ChecklistKind, DecisionKey>> = {
  deliverable: 'deliverable',
  page: 'pages',
  feature: 'features',
  integration: 'integrations',
  exclusion: 'exclusions',
};

const normPart = (s: string) => s.trim().toLowerCase();
const stripExclusionPrefix = (s: string) => s.replace(/^Not included:\s*/i, '').trim();
const splitParts = (s?: string | null) => (s ?? '').split(/;\s*/).map((p) => p.trim()).filter(Boolean);

export type NowStatus = 'client' | 'ai' | 'you' | 'open';

export type ChangeStatusLabel =
  | 'Added'
  | 'Removed'
  | 'Edited'
  | 'Moved to later'
  | 'Excluded'
  | 'Still open'
  | 'Unchanged';

export interface DecisionChange {
  key: DecisionKey;
  title: string;
  before: { label: 'confirmed' | 'unclear' | 'missing'; text: string };
  now: { status: NowStatus; text: string; by: string };
  statusLabel: ChangeStatusLabel;
  sourceLabel: string;
}

export interface ScopeChangeEntry {
  id: string;
  kind: 'added' | 'removed' | 'edited' | 'moved-later' | 'moved-launch' | 'excluded';
  badge: 'Added' | 'Removed' | 'Edited' | 'Moved to later' | 'Moved to launch' | 'Excluded';
  decision: DecisionKey;
  decisionTitle: string;
  text: string;
  beforeText?: string;
  source: string;
}

/** Who settled a field, in words for a tag. */
export function settledBy(field: DraftField): { status: NowStatus; by: string } {
  if (field.clientAnswer && field.reviewAnswer === field.clientAnswer.value && !field.decidedByAi) {
    return { status: 'client', by: 'From client reply' };
  }
  if (!field.decidedByAi && NON_COMMITTING_ANSWER_RE.test((field.value ?? '').trim())) {
    return { status: 'open', by: 'Still open' };
  }
  if (field.decidedByAi) {
    const aiLabel = field.decidedBy && field.decidedBy !== 'Rules' ? `Chosen by ${field.decidedBy}` : field.decidedBy === 'Rules' ? 'Chosen by BriefReady’s rules' : 'Chosen by AI';
    return { status: 'ai', by: field.customWording ? `${aiLabel} + custom wording` : aiLabel };
  }
  if (field.customWording) return { status: 'you', by: 'Custom wording' };
  if (field.answeredInReview || field.edited) return { status: 'you', by: 'Your answer' };
  return field.value?.trim() ? { status: 'client', by: 'The client said' } : { status: 'open', by: 'Still open' };
}

/** Before (what the rules read in the client's words) and now (what the brief says), per decision. */
export function decisionChanges(draft: Draft, review: Review): DecisionChange[] {
  return DISPLAY_ORDER.map((key) => {
    const decision = review.decisions.find((d) => d.key === key);
    const field = draft.fields.find((f) => f.key === key);
    const findings = review.findings.filter((f) => f.decision === key && !f.dismissed);
    const label = (decision?.label ?? 'missing') as 'confirmed' | 'unclear' | 'missing';
    const unclearQuote = findings.find((f) => f.label === 'unclear')?.spans[0]?.text;
    const before = label === 'confirmed'
      ? { label, text: findings.find((f) => f.label === 'confirmed' || f.userConfirmed)?.value ?? field?.original ?? 'Confirmed' }
      : label === 'unclear'
        ? { label, text: unclearQuote ? `“${unclearQuote}” is unclear` : 'Unclear' }
        : { label, text: 'Not mentioned' };
    const split = field ? splitLaunchField(draft, field, review) : { confirmed: '', assumed: '', combined: '' };
    const settled = field ? isSettledLaunchField(draft, field, review) : false;
    const isNonCommitting = NON_COMMITTING_ANSWER_RE.test((field?.value ?? '').trim());
    const hasAssumedOnly = Boolean(field?.decidedByAi && split.assumed && !settled);
    const s = !field || isNonCommitting || (!settled && !hasAssumedOnly)
      ? { status: 'open' as const, by: 'Still open' }
      : settled && !(field.value?.trim())
        ? { status: 'you' as const, by: 'Moved to launch' }
        : settledBy(field);
    const rawNowText = !field || isNonCommitting
      ? ''
      : hasAssumedOnly
        ? split.assumed
        : split.combined;
    const trimmedNow = rawNowText.trim();

    const movedLaterForKey = draft.checklist.filter(
      (c) => !c.open && c.movedByPerson && scopeOf(c) === 'later' && KEY_OF_KIND[c.kind] === key,
    );
    const removedForKey = (draft.removedChecklist ?? []).filter(
      (r) => KEY_OF_KIND[r.kind] === key,
    );
    const checklistEditedForKey = draft.checklist.some(
      (c) => !c.open && (c.edited || c.added || c.movedByPerson) && KEY_OF_KIND[c.kind] === key,
    );

    let statusLabel: ChangeStatusLabel;
    if (key === 'exclusions' && s.status !== 'open' && (label !== 'confirmed' || before.text !== trimmedNow || field?.edited)) {
      statusLabel = 'Excluded';
    } else if (s.status === 'open') {
      if (movedLaterForKey.length > 0 && label === 'confirmed' && !trimmedNow) {
        statusLabel = 'Moved to later';
      } else if ((removedForKey.length > 0 || field?.edited) && label === 'confirmed' && !trimmedNow) {
        statusLabel = 'Removed';
      } else {
        statusLabel = 'Still open';
      }
    } else if (label === 'missing') {
      statusLabel = 'Added';
    } else if (movedLaterForKey.length > 0 && before.text !== trimmedNow) {
      statusLabel = 'Moved to later';
    } else if (before.text !== trimmedNow || field?.edited || field?.customWording || field?.answeredInReview || checklistEditedForKey) {
      statusLabel = 'Edited';
    } else {
      statusLabel = 'Unchanged';
    }

    const sourceLabel = field?.clientAnswer && field.reviewAnswer === field.clientAnswer.value && !field.decidedByAi
      ? 'Client reply'
      : s.status === 'open'
        ? (statusLabel === 'Moved to later' || statusLabel === 'Removed' ? 'Your edit' : 'Ask the client')
        : s.by;

    return {
      key,
      title: TITLE[key] ?? key,
      before,
      now: { ...s, text: trimmedNow || 'To be confirmed with the client' },
      statusLabel,
      sourceLabel,
    };
  });
}

function fieldSourceLabel(field: DraftField): string {
  if (field.clientAnswer && field.reviewAnswer === field.clientAnswer.value && !field.decidedByAi) {
    return 'Client reply';
  }
  if (field.decidedByAi) {
    return field.decidedBy && field.decidedBy !== 'Rules'
      ? `Chosen by ${field.decidedBy}`
      : field.decidedBy === 'Rules'
        ? 'Chosen by BriefReady’s rules'
        : 'Chosen by AI';
  }
  if (field.customWording) return 'Custom wording';
  if (field.answeredInReview) return 'Your answer';
  if (field.edited) return 'Your edit';
  return 'From client request';
}

/** Explicit item-level scope changes (additions, removals, edits, phase moves, exclusions) with source attribution. */
export function scopeChangeEntries(draft: Draft, review: Review): ScopeChangeEntry[] {
  const entries: ScopeChangeEntry[] = [];
  const handledAdded = new Set<string>();
  const handledRemoved = new Set<string>();
  const handledEdited = new Set<string>();

  for (const r of draft.removedChecklist ?? []) {
    const key = KEY_OF_KIND[r.kind] ?? 'features';
    const cleanText = stripExclusionPrefix(r.text);
    const cleanOrig = stripExclusionPrefix(r.original);
    handledRemoved.add(`${key}|${normPart(cleanText)}`);
    handledRemoved.add(`${key}|${normPart(cleanOrig)}`);
    entries.push({
      id: `removed-${r.id}`,
      kind: 'removed',
      badge: 'Removed',
      decision: key,
      decisionTitle: TITLE[key] ?? key,
      text: cleanText,
      source: 'Your edit',
    });
  }

  for (const c of draft.checklist) {
    if (c.open) continue;
    const key = KEY_OF_KIND[c.kind] ?? 'features';
    const cleanText = stripExclusionPrefix(c.text);
    const cleanOrig = stripExclusionPrefix(c.original);
    if (c.movedByPerson) {
      const toLater = scopeOf(c) === 'later';
      if (toLater) {
        handledRemoved.add(`${key}|${normPart(cleanText)}`);
        handledRemoved.add(`${key}|${normPart(cleanOrig)}`);
      } else {
        handledAdded.add(`${key}|${normPart(cleanText)}`);
      }
      entries.push({
        id: `moved-${c.id}`,
        kind: toLater ? 'moved-later' : 'moved-launch',
        badge: toLater ? 'Moved to later' : 'Moved to launch',
        decision: key,
        decisionTitle: TITLE[key] ?? key,
        text: cleanText,
        source: 'Your edit',
      });
    } else if (c.added && cleanText) {
      handledAdded.add(`${key}|${normPart(cleanText)}`);
      entries.push({
        id: `added-${c.id}`,
        kind: c.kind === 'exclusion' ? 'excluded' : 'added',
        badge: c.kind === 'exclusion' ? 'Excluded' : 'Added',
        decision: key,
        decisionTitle: TITLE[key] ?? key,
        text: cleanText,
        source: 'Your edit',
      });
    } else if (c.edited && normPart(cleanText) !== normPart(cleanOrig)) {
      handledEdited.add(`${key}|${normPart(cleanText)}`);
      handledEdited.add(`${key}|${normPart(cleanOrig)}`);
      entries.push({
        id: `edited-${c.id}`,
        kind: 'edited',
        badge: 'Edited',
        decision: key,
        decisionTitle: TITLE[key] ?? key,
        text: cleanText,
        beforeText: cleanOrig,
        source: 'Your edit',
      });
    }
  }

  const scopeKeys: DecisionKey[] = ['deliverable', 'pages', 'features', 'integrations', 'exclusions'];
  for (const key of scopeKeys) {
    const field = draft.fields.find((f) => f.key === key);
    if (!field) continue;
    const origParts = splitParts(field.original).map(stripExclusionPrefix);
    const nowValue = launchFieldValue(draft, field, review);
    const nowParts = splitParts(nowValue).map(stripExclusionPrefix);
    const origNorms = new Set(origParts.map(normPart));
    const nowNorms = new Set(nowParts.map(normPart));
    const src = fieldSourceLabel(field);

    for (const part of nowParts) {
      const pn = normPart(part);
      if (!pn || origNorms.has(pn)) continue;
      if (handledAdded.has(`${key}|${pn}`) || handledEdited.has(`${key}|${pn}`)) continue;
      handledAdded.add(`${key}|${pn}`);
      entries.push({
        id: `field-add-${key}-${pn}`,
        kind: key === 'exclusions' ? 'excluded' : 'added',
        badge: key === 'exclusions' ? 'Excluded' : 'Added',
        decision: key,
        decisionTitle: TITLE[key] ?? key,
        text: part,
        source: src,
      });
    }

    for (const part of origParts) {
      const pn = normPart(part);
      if (!pn || nowNorms.has(pn)) continue;
      if (handledRemoved.has(`${key}|${pn}`) || handledEdited.has(`${key}|${pn}`)) continue;
      handledRemoved.add(`${key}|${pn}`);
      entries.push({
        id: `field-rem-${key}-${pn}`,
        kind: 'removed',
        badge: 'Removed',
        decision: key,
        decisionTitle: TITLE[key] ?? key,
        text: part,
        source: src,
      });
    }
  }

  return entries;
}

export function settledCount(draft: Draft, review?: Review): number {
  return settledLaunchCount(draft, review);
}

/** Count of launch decisions settled by client/person OR carrying an AI default (0..12). */
export function decidedCount(draft: Draft, review?: Review): number {
  return decidedLaunchCount(draft, review);
}

/** Count of truly open points (unsettled fields without AI defaults, open independent/clarification questions, or pending reply conflicts). */
export function stillOpenPointCount(draft: Draft, review?: Review): number {
  return reviewIssues(draft, review, false).length;
}

/** The request as it reads now: the client's words, plus every decision since, each with who made it. */
export function updatedRequestLines(draft: Draft, review: Review): { title: string; text: string; by: string; status: NowStatus }[] {
  const rows = decisionChanges(draft, review)
    .filter((c) => c.now.status !== 'open')
    .map((c) => ({ title: c.title, text: c.now.text, by: c.now.by, status: c.now.status }));
  for (const qa of Object.values(draft.questionAnswers ?? {})) {
    const ans = qa.answer.trim();
    if (!ans || NON_COMMITTING_ANSWER_RE.test(ans)) continue;
    const status: NowStatus = qa.by === 'ai' ? 'ai' : qa.by === 'client' ? 'client' : 'you';
    const by = qa.by === 'ai' ? 'Chosen by AI' : qa.by === 'client' ? 'From client reply' : 'Your answer';
    rows.push({ title: qa.text.trim(), text: ans, by, status });
  }
  return rows;
}

export function updatedRequestText(draft: Draft, review: Review): string {
  const lines = updatedRequestLines(draft, review);
  const issues = issueSection(draft, review);
  const out = [`Original request: “${review.request.trim()}”`, '', 'Updated request:'];
  lines.forEach((l) => out.push(`- ${l.title}: ${l.text}${l.status === 'ai' ? ' (AI pick, to confirm)' : ''}`));
  for (const approval of approvalHistory(draft)) out.push('', approval);
  if (issues) out.push('', issues);
  return out.join('\n') + '\n';
}

/* ---------- client questions ---------- */

/**
 * Up to three built-in short replies the client can pick, in the client's own voice, plus any custom reply
 * choices added on Step 3. The built-in replies come from the engine (presetReplies), which picks them to fit the
 * question's form, so the reply engine can read "2B" with the same meaning. With the draft given, a built-in reply
 * that names something the client ruled out ("Online payments" after "No online payments") is left out; a custom
 * choice the freelancer typed stays.
 */
export function clientOptions(q: DraftQuestion, draft?: Draft): string[] {
  const all = presetReplies(q);
  const ruledOut = draft?.fields.find((f) => f.key === 'exclusions')?.value?.trim() ?? '';
  const base = !ruledOut || q.decision === 'exclusions' ? all : all.filter((o) => !contradictsExclusion(o, ruledOut));
  const custom = q.customOptions ?? [];
  if (!custom.length) return base;
  const out = [...base];
  const seen = new Set(out.map((s) => s.toLowerCase()));
  for (const c of custom) {
    if (out.length >= MAX_QUESTION_OPTIONS) break;
    const t = c.trim();
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
  }
  return out.slice(0, MAX_QUESTION_OPTIONS);
}

export function openQuestions(draft: Draft): DraftQuestion[] {
  return draft.questions.filter((q) => q.included && q.text.trim());
}

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

/** Proposals are shared in the same order in messages, previews and live links. */
export function sharedAssumptions(draft: Draft, review?: Review): string[] {
  const assumed = draft.fields
    .map((f) => ({ f, text: splitLaunchField(draft, f, review).assumed }))
    .filter((entry) => entry.text.length > 0);
  const assumedQs = Object.values(draft.questionAnswers ?? {}).filter(
    (qa) => qa.by === 'ai' && qa.answer.trim() && !NON_COMMITTING_ANSWER_RE.test(qa.answer.trim()),
  );
  return [
    ...assumed.map(({ f, text }) => f.title + ': ' + text),
    ...assumedQs.map(qa => qa.text + ': ' + qa.answer),
  ].map(line => line.replace(/\s+/g, ' ').trim());
}

export function clientMessage(draft: Draft, review?: Review, includeReference = true): string {
  const snapshot = buildSentSnapshot(draft, q => clientOptions(q, draft));
  const qs = snapshot.sentQuestions;
  const assumed = sharedAssumptions(draft, review);
  const later = laterEntries(draft, review);
  const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
  const laterLine = later.length
    ? `Planned for a later phase (not in the launch): ${later.map((e) => clean(e.value)).join('; ')}. Tell me if any of these must be in the launch.`
    : '';
  if (!qs.length && !assumed.length) {
    const note = settledCount(draft, review) === 12
      ? 'I have everything I need to prepare a quote.'
      : 'Please check the scope and let me know if anything needs changing.';
    return ['Thanks for the details. ' + note, laterLine, includeReference ? '[Scope ' + snapshot.sentScopeId + ']' : ''].filter(Boolean).join('\n\n') + '\n';
  }
  const lines = qs.length === 1
    ? [
      'Hi! Thanks for sharing the project. One quick question so I can quote accurately.',
      '',
      'Reply with the number and a letter, like “1A”, or just write your own answer.',
      '',
    ]
    : qs.length > 1
      ? [
        'Hi! Thanks for sharing the project. A few quick questions so I can quote accurately.',
        '',
        'Reply with the number and a letter, like “1A, 2C”, or just write your own answer.',
        '',
      ]
      : [
        'Hi! Thanks for sharing the project. Before I prepare a quote, could you check what I have assumed?',
        '',
      ];
  qs.forEach((q, i) => {
    lines.push(`${i + 1}. ${clean(q.text)}`);
    snapshot.sentOptions[q.id]!.forEach((o, j) => lines.push(`   ${LETTERS[j] ?? String(j + 1)}) ${o}`));
    lines.push('');
  });
  if (assumed.length) {
    lines.push('I have assumed the following. Tell me if any of it is wrong:');
    for (const line of assumed) lines.push('- ' + line);
    lines.push('');
  }
  if (laterLine) {
    lines.push(laterLine, '');
  }
  if (includeReference) lines.push(`[Scope ${snapshot.sentScopeId}]`, '');
  lines.push('Thanks!');
  return lines.join('\n') + '\n';
}
