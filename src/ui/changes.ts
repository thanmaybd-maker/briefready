/**
 * One source of truth for "what changed": everything here is derived from the draft and the review on
 * each render, so an answer saved anywhere (the brief, the one-by-one step, Let AI decide, the editor)
 * shows up at once in the updated request, the updated findings, the client questions and every copy.
 */
import { contradictsExclusion } from './guide';
import { buildSentSnapshot } from '../engine/draft';
import {
  DECISIONS,
  DISPLAY_ORDER,
  isSettledLaunchField,
  laterEntries,
  MAX_QUESTION_OPTIONS,
  NON_COMMITTING_ANSWER_RE,
  presetReplies,
  settledLaunchCount,
  splitLaunchField,
  type DecisionKey,
  type Draft,
  type DraftField,
  type DraftQuestion,
  type Review,
} from '../engine';

const TITLE: Record<string, string> = Object.fromEntries(DECISIONS.map((d) => [d.key, d.title]));

export type NowStatus = 'client' | 'ai' | 'you' | 'open';

export interface DecisionChange {
  key: DecisionKey;
  title: string;
  before: { label: 'confirmed' | 'unclear' | 'missing'; text: string };
  now: { status: NowStatus; text: string; by: string };
}

/** Who settled a field, in words for a tag. */
export function settledBy(field: DraftField): { status: NowStatus; by: string } {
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
    const text = !field || isNonCommitting
      ? ''
      : hasAssumedOnly
        ? split.assumed
        : split.combined;
    return { key, title: TITLE[key] ?? key, before, now: { ...s, text: text.trim() || 'To be confirmed with the client' } };
  });
}

export function settledCount(draft: Draft, review?: Review): number {
  return settledLaunchCount(draft, review);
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
  const open = decisionChanges(draft, review).filter((c) => c.now.status === 'open').map((c) => c.title.toLowerCase());
  const out = [`Original request: “${review.request.trim()}”`, '', 'Updated request:'];
  lines.forEach((l) => out.push(`- ${l.title}: ${l.text}${l.status === 'ai' ? ' (AI pick, to confirm)' : ''}`));
  if (open.length) out.push('', `Still to confirm with the client: ${open.join(', ')}.`);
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

/**
 * A message ready to paste into WhatsApp, email or a chat: numbered questions, each with lettered quick
 * replies, so a busy client can answer "1A, 2C" in seconds.
 */
export function clientMessage(draft: Draft, review?: Review): string {
  const snapshot = buildSentSnapshot(draft, q => clientOptions(q, draft));
  const qs = snapshot.sentQuestions;
  const assumed = draft.fields
    .map((f) => ({ f, text: splitLaunchField(draft, f, review).assumed }))
    .filter((entry) => entry.text.length > 0);
  const assumedQs = Object.values(draft.questionAnswers ?? {}).filter(
    (qa) => qa.by === 'ai' && qa.answer.trim() && !NON_COMMITTING_ANSWER_RE.test(qa.answer.trim()),
  );
  const later = laterEntries(draft, review);
  const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
  const laterLine = later.length
    ? `Planned for a later phase (not in the launch): ${later.map((e) => clean(e.value)).join('; ')}. Tell me if any of these must be in the launch.`
    : '';
  if (!qs.length && !assumed.length && !assumedQs.length) {
    const note = settledCount(draft, review) === 12
      ? 'I have everything I need to prepare a quote.'
      : 'Please check the scope and let me know if anything needs changing.';
    return `Thanks for the details. ${note}\n${laterLine ? `\n${laterLine}\n` : ''}\n[Scope ${snapshot.sentScopeId}]\n`;
  }
  const lines = qs.length
    ? [
      'Hi! Thanks for sharing the project. A few quick questions so I can quote accurately.',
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
  if (assumed.length || assumedQs.length) {
    lines.push('I have assumed the following. Tell me if any of it is wrong:');
    for (const { f, text } of assumed) {
      lines.push(`- ${f.title}: ${clean(text)}`);
    }
    for (const qa of assumedQs) {
      lines.push(`- ${clean(qa.text)}: ${clean(qa.answer)}`);
    }
    lines.push('');
  }
  if (laterLine) {
    lines.push(laterLine, '');
  }
  lines.push(`[Scope ${snapshot.sentScopeId}]`, '');
  lines.push('Thanks!');
  return lines.join('\n') + '\n';
}
