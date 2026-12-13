/**
 * Copy and download formats. Open fields always print "To be confirmed".
 * Client text is never emitted as live HTML: Markdown escapes angle brackets
 * and the original request sits in a fenced block.
 */
import type { Draft, DraftField, Review } from './types';
import { TO_BE_CONFIRMED } from './types';
import { NON_COMMITTING_ANSWER_RE, sentQuestionRows } from './draft';
import { isSettledLaunchField, laterEntries, launchFieldValue, openChecklistItems, projectScope, settledLaunchCount, splitLaunchField, type LaterEntry } from './phase';

const LABEL: Record<string, string> = { confirmed: 'Confirmed', unclear: 'Unclear', missing: 'Missing' };

/** Escapes characters that could become HTML or Markdown structure. */
export function escapeMd(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/[<>]/g, (c) => `\\${c}`).replace(/([*_`[\]#|])/g, '\\$1');
}

/** Escapes single-line list/field text so user-edited newlines or leading markers cannot create Markdown structure. */
function escapeMdInline(s: string): string {
  const flat = s.replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();
  return escapeMd(flat).replace(/^([-+>])(?=\s)/, '\\$1');
}

function fence(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const f = '`'.repeat(longest + 1);
  return `${f}text\n${text}\n${f}`;
}

const val = (v: string | null) => (v && v.trim() ? v : TO_BE_CONFIRMED);

/** Who picked a field's answer, for the tag after it. */
const pickedBy = (f: DraftField) => (f.decidedBy === 'Rules' ? 'BriefReady’s rules' : f.decidedBy?.trim() || 'AI');

/**
 * A field's text with each part tagged by where it came from. When an AI pick was added after the client's
 * own words ("Online ordering; Order status by SMS"), the client's part and the AI's part are tagged
 * separately, so an export never presents the client's words as an AI guess or the guess as theirs.
 */
function taggedValue(draft: Draft, f: DraftField, wrap: (s: string) => string, clean: (s: string) => string, review?: Review): string {
  const lv = launchFieldValue(draft, f, review);
  if (!lv) return clean(TO_BE_CONFIRMED);
  const text = val(lv);
  const partsOf = (s: string | undefined) => new Set((s ?? '').split(/;\s*/).map((p) => p.trim().toLowerCase()).filter(Boolean));
  const custom = partsOf(f.customWording);
  const manualAns = f.decidedByAi ? partsOf(f.manualAnswer) : new Set<string>();
  const answered = f.answeredInReview || f.decidedByAi ? partsOf(f.reviewAnswer) : new Set<string>();
  if (!custom.size && !answered.size && !manualAns.size) return clean(text);
  // Each part of the value says where it came from: the client, an AI pick, a review answer or the
  // freelancer's own wording. Neighbouring parts from the same place share one tag.
  const tagOf = (part: string): string => {
    const k = part.trim().toLowerCase();
    if (custom.has(k)) return 'custom wording';
    if (manualAns.has(k)) return 'added during review';
    if (answered.has(k)) return f.decidedByAi ? `chosen by ${pickedBy(f)}, check it` : 'added during review';
    return 'from the client';
  };
  const groups: { tag: string; parts: string[] }[] = [];
  for (const part of text.split(/;\s*/).map((p) => p.trim()).filter(Boolean)) {
    const tag = tagOf(part);
    const last = groups[groups.length - 1];
    if (last && last.tag === tag) last.parts.push(part);
    else groups.push({ tag, parts: [part] });
  }
  if (groups.length === 1 && groups[0]!.tag === 'from the client') return clean(text);
  return groups.map((g) => `${clean(g.parts.join('; '))} ${wrap(g.tag)}`).join('; ');
}
const singleLine = (s: string) => s.replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();

/** Later entries grouped by the decision they belong to, in the order the decisions appear in the draft. */
function laterGroups(draft: Draft, entries: LaterEntry[]): { title: string; values: string[] }[] {
  const order = draft.fields.map((f) => f.key as string);
  const keys = [...new Set(entries.map((e) => e.key as string))].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return keys.map((k) => ({
    title: draft.fields.find((f) => f.key === k)?.title ?? k,
    values: entries.filter((e) => e.key === k).map((e) => e.value),
  }));
}

/** Keep the last message’s numbering distinct from newly drafted follow-ups. */
export function exportQuestions(draft: Draft, markdown: boolean): { sent: string[]; pending: string[] } {
  const clean = markdown ? escapeMdInline : singleLine;
  const rows = sentQuestionRows(draft);
  const sent = rows.map(q => `${draft.sentQuestionIds!.indexOf(q.id) + 1}. ${q.answered ? 'Answered' : 'Still open'} — ${clean(q.text)}`);
  const pending = draft.questions
    .filter(q => q.included && q.text.trim() && !rows.some(row => row.id === q.id && row.text === q.text))
    .map((q, i) => `${i + 1}. ${clean(q.text)}`);
  return { sent, pending };
}

function briefQuestions(draft: Draft, markdown: boolean): string[] {
  const { sent, pending } = exportQuestions(draft, markdown);
  const heading = (title: string) => markdown ? [`## ${title}`, ''] : [title.toUpperCase()];
  const lines = sent.length ? [...heading('Last client questions'), ...sent] : [];
  if (pending.length || !sent.length) {
    if (sent.length) lines.push('');
    lines.push(...heading('Questions for the client'), ...pending);
  }
  return lines;
}

export function briefMarkdown(draft: Draft, review: Review): string {
  const lines: string[] = [];
  lines.push(`# ${escapeMdInline(draft.title)}`, '');
  lines.push(`_Draft made with BriefReady. Readiness: ${settledLaunchCount(draft, review)} of 12 decisions confirmed. Check before sending._`, '');
  if (draft.confirmedScope) {
    lines.push(`_Client confirmed scope ${escapeMdInline(draft.confirmedScope.scopeId)} in Reply ${draft.confirmedScope.replyIndex}._`, '');
  }
  lines.push('## Original request', '', fence(review.request.replace(/\r\n?/g, '\n')), '');
  if (review.replies?.length) {
    for (const r of review.replies) {
      lines.push(`### Client reply ${r.index}`, '', fence(r.text.replace(/\r\n?/g, '\n')), '');
    }
  }
  lines.push('## Brief', '');
  const scope = projectScope(draft, review);
  const later = scope.later;
  if (later.length) lines.push('### Launch scope', '');
  for (const f of draft.fields) {
    const body = taggedValue(draft, f, (s) => `_(${s})_`, escapeMdInline, review);
    const extra = !f.customWording && !f.decidedByAi && !f.answeredInReview && f.edited ? ' _(edited)_' : '';
    lines.push(`- **${escapeMdInline(f.title)}:** ${body}${extra}`);
  }
  const extraAnswers = Object.values(draft.questionAnswers ?? {}).filter(
    (qa) => qa.answer.trim() && !NON_COMMITTING_ANSWER_RE.test(qa.answer.trim()),
  );
  for (const qa of extraAnswers) {
    const tag = qa.by === 'ai' ? 'chosen by AI, check it' : qa.by === 'client' ? 'from client reply' : 'added during review';
    lines.push(`- **${escapeMdInline(qa.text)}:** ${escapeMdInline(qa.answer)} _(${tag})_`);
  }
  if (later.length) {
    lines.push('', '### Later (phase 2)', '');
    for (const g of laterGroups(draft, later)) lines.push(`- **${escapeMdInline(g.title)}:** ${g.values.map(escapeMdInline).join('; ')}`);
  }
  lines.push('', checklistBody(draft, later, false, review), '', ...briefQuestions(draft, true));
  return lines.join('\n').replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

const SIDE_SECTIONS: [string, string, string][] = [
  ['responsibility', 'Responsibilities', 'RESPONSIBILITIES'],
  ['constraint', 'Limits and checks', 'LIMITS AND CHECKS'],
];

export function checklistMarkdown(draft: Draft, review?: Review): string {
  return checklistBody(draft, laterEntries(draft, review), true, review);
}

/** The checklist section. Launch items never include later ones; the later group is printed only when asked. */
function checklistBody(draft: Draft, later: LaterEntry[], withLater: boolean, review?: Review): string {
  const scope = projectScope(draft, review);
  const items = scope.launch;
  const excl = scope.exclusions.filter((c) => c.text.replace(/^Not included:\s*/i, '').trim());
  const open = openChecklistItems(draft, review);
  const lines = ['## Deliverables checklist', ''];
  if (later.length && withLater) lines.push('### Launch scope', '');
  if (!items.length) lines.push(`- [ ] ${TO_BE_CONFIRMED}`);
  for (const c of items) lines.push(`- [${c.done ? 'x' : ' '}] ${escapeMdInline(c.text)}`);
  if (later.length && withLater) {
    lines.push('', '### Later (phase 2)');
    for (const e of later) lines.push(`- [ ] ${escapeMdInline(e.value)}`);
  }
  for (const [kind, title] of SIDE_SECTIONS) {
    const rows = draft.checklist.filter((c) => c.kind === kind && c.text.trim());
    if (!rows.length) continue;
    lines.push('', `### ${title}`);
    for (const c of rows) lines.push(`- [${c.done ? 'x' : ' '}] ${escapeMdInline(c.text)}`);
  }
  if (excl.length) {
    lines.push('', '### Not included');
    for (const c of excl) lines.push(`- ${escapeMdInline(c.text.replace(/^Not included:\s*/i, ''))}`);
  }
  if (open.length) {
    lines.push('', `### ${TO_BE_CONFIRMED}`);
    for (const c of open) lines.push(`- ${escapeMdInline(c.text)}`);
  }
  return lines.join('\n');
}

export function briefPlainText(draft: Draft, review: Review): string {
  const lines: string[] = [draft.title.toUpperCase(), '', `Readiness: ${settledLaunchCount(draft, review)} of 12 decisions confirmed. Draft - check before sending.`, ''];
  if (draft.confirmedScope) {
    lines.push(`Client confirmed scope ${draft.confirmedScope.scopeId} in Reply ${draft.confirmedScope.replyIndex}.`, '');
  }
  const later = laterEntries(draft, review);
  lines.push('ORIGINAL REQUEST', review.request);
  if (review.replies?.length) {
    for (const r of review.replies) {
      lines.push('', `CLIENT REPLY ${r.index}`, r.text);
    }
  }
  lines.push('', later.length ? 'BRIEF - LAUNCH SCOPE' : 'BRIEF');
  for (const f of draft.fields) lines.push(`${f.title}: ${taggedValue(draft, f, (s) => `(${s})`, singleLine, review)}`);
  const extraAnswers = Object.values(draft.questionAnswers ?? {}).filter(
    (qa) => qa.answer.trim() && !NON_COMMITTING_ANSWER_RE.test(qa.answer.trim()),
  );
  for (const qa of extraAnswers) {
    const tag = qa.by === 'ai' ? 'chosen by AI, check it' : qa.by === 'client' ? 'from client reply' : 'added during review';
    lines.push(`${singleLine(qa.text)}: ${singleLine(qa.answer)} (${tag})`);
  }
  if (later.length) {
    lines.push('', 'LATER (PHASE 2)');
    for (const g of laterGroups(draft, later)) lines.push(`${g.title}: ${g.values.map(singleLine).join('; ')}`);
  }
  lines.push('', plainChecklist(draft, later, false, review), '', ...briefQuestions(draft, false));
  return lines.join('\n').trim() + '\n';
}

export function checklistPlainText(draft: Draft, review?: Review): string {
  return plainChecklist(draft, laterEntries(draft, review), true, review);
}

function plainChecklist(draft: Draft, later: LaterEntry[], withLater: boolean, review?: Review): string {
  const lines = ['DELIVERABLES CHECKLIST'];
  const scope = projectScope(draft, review);
  const items = scope.launch;
  if (later.length && withLater) lines.push('LAUNCH SCOPE');
  if (!items.length) lines.push(`[ ] ${TO_BE_CONFIRMED}`);
  for (const c of items) lines.push(`[${c.done ? 'x' : ' '}] ${singleLine(c.text)}`);
  if (later.length && withLater) {
    lines.push('LATER (PHASE 2)');
    for (const e of later) lines.push(`[ ] ${singleLine(e.value)}`);
  }
  for (const [kind, , heading] of SIDE_SECTIONS) {
    const rows = draft.checklist.filter((c) => c.kind === kind && c.text.trim());
    if (!rows.length) continue;
    lines.push(heading);
    for (const c of rows) lines.push(`[${c.done ? 'x' : ' '}] ${singleLine(c.text)}`);
  }
  for (const c of scope.exclusions.filter((x) => x.text.replace(/^Not included:\s*/i, '').trim())) lines.push(singleLine(c.text));
  for (const c of openChecklistItems(draft, review)) lines.push(singleLine(c.text));
  return lines.join('\n');
}

/**
 * A build prompt for an AI app builder (Lovable, Cursor, Bolt...), for people who know what the client
 * wants but not how to ask a coding tool for it. Settled points are instructions; open points become
 * choices the tool must make simply and report back, so nothing open is passed off as decided.
 */
const NOTHING_EXCLUDED_RE = /^nothing(?: is)? (?:ruled out|excluded)\b/i;

export function briefPrompt(draft: Draft, review: Review): string {
  const has = (v: string | null | undefined): v is string => Boolean(v && v.trim());
  const field = (key: string) => draft.fields.find((f) => f.key === key);
  const what = field('deliverable');
  const whatVal = what ? launchFieldValue(draft, what, review) : '';
  const lines: string[] = [];
  lines.push(`Build ${has(whatVal) ? `a ${singleLine(whatVal).toLowerCase()}` : 'this project'} for my client. Follow the requirements below exactly.`, '');
  const later = laterEntries(draft, review);
  lines.push(later.length ? 'Launch scope:' : 'Requirements:');
  for (const f of draft.fields) {
    if (f.key === 'deliverable' || f.key === 'exclusions') continue;
    const { confirmed, assumed } = splitLaunchField(draft, f, review);
    if (has(confirmed)) lines.push(`- ${f.title}: ${singleLine(confirmed)}`);
    if (has(assumed)) lines.push(`- ${f.title}: ${singleLine(assumed)} (my best guess; keep it easy to change)`);
  }
  for (const qa of Object.values(draft.questionAnswers ?? {})) {
    if (!has(qa.answer) || NON_COMMITTING_ANSWER_RE.test(qa.answer.trim())) continue;
    lines.push(`- ${singleLine(qa.text)}: ${singleLine(qa.answer)}${qa.by === 'ai' ? ' (my best guess; keep it easy to change)' : ''}`);
  }
  const responsibilities = draft.checklist.filter((c) => !c.open && c.kind === 'responsibility' && c.text.trim());
  const constraints = draft.checklist.filter((c) => !c.open && c.kind === 'constraint' && c.text.trim());
  if (responsibilities.length) {
    lines.push('', 'Responsibilities:');
    for (const c of responsibilities) lines.push(`- ${singleLine(c.text)}`);
  }
  if (constraints.length) {
    lines.push('', 'Limits and checks:');
    for (const c of constraints) lines.push(`- ${singleLine(c.text)}`);
  }
  const out = field('exclusions');
  const outVal = out ? splitLaunchField(draft, out, review).confirmed : '';
  // "Nothing is ruled out yet" is a decision, but not an instruction to leave anything out.
  if (has(outVal) && !NOTHING_EXCLUDED_RE.test(outVal.trim())) lines.push('', `Do not build: ${singleLine(outVal)}.`);
  if (later.length) {
    lines.push('', 'Later (phase 2):');
    for (const g of laterGroups(draft, later)) lines.push(`- ${g.title}: ${g.values.map(singleLine).join('; ')}`);
    lines.push('', 'Build only the launch scope. Do not build the Later (phase 2) items yet; keep the structure easy to extend for them.');
  }
  const qs = draft.questions.filter((q) => q.included && q.text.trim());
  const asked = new Set(qs.map((q) => q.decision));
  const fieldSettledOrAssumed = (f: DraftField | undefined): boolean => {
    if (!f) return false;
    return isSettledLaunchField(draft, f, review) || Boolean(splitLaunchField(draft, f, review).assumed);
  };
  // Open points: the client questions, then the ranked points still waiting past the message cap. A draft
  // from before the reserve existed lists its empty fields instead.
  const waiting = draft.reserve
    ? draft.reserve.filter((q) => q.decision && !asked.has(q.decision) && !fieldSettledOrAssumed(field(q.decision)) && (asked.add(q.decision), true)).map((q) => q.text)
    : draft.fields.filter((f) => f.key !== 'exclusions' && f.key !== 'deliverable' && !fieldSettledOrAssumed(f) && !asked.has(f.key)).map((f) => f.title);
  if (qs.length || waiting.length) {
    lines.push('', 'Not decided yet. Choose the simplest sensible option for each, and list what you chose at the end so I can check it with the client:');
    for (const q of qs) lines.push(`- ${singleLine(q.text)}`);
    for (const w of waiting) lines.push(`- ${singleLine(w)}`);
  }
  const replyBlocks = (review.replies ?? []).flatMap((r) => ['', `Client reply ${r.index}:`, fence(r.text.replace(/\r\n?/g, '\n').trim())]);
  lines.push('', 'Keep it simple, mobile-friendly and easy for me to edit later.', '', "The client's original message, for context:", fence(review.request.replace(/\r\n?/g, '\n').trim()), ...replyBlocks);
  return lines.join('\n') + '\n';
}

/**
 * A message ready to paste into WhatsApp or email. Points an AI (or BriefReady's rules) chose for the client
 * are listed as assumptions to confirm, so a model's guess reaches the client as a proposal, never as settled.
 */
export function questionsMessage(draft: Draft, review?: Review): string {
  const qs = draft.questions.filter((q) => q.included && q.text.trim());
  const assumed = draft.fields
    .map((f) => ({ f, text: splitLaunchField(draft, f, review).assumed }))
    .filter((entry) => entry.text.length > 0);
  const assumedQs = Object.values(draft.questionAnswers ?? {}).filter(
    (qa) => qa.by === 'ai' && qa.answer.trim() && !NON_COMMITTING_ANSWER_RE.test(qa.answer.trim()),
  );
  const later = laterEntries(draft, review);
  const laterLine = `Planned for a later phase (not in the launch): ${later.map((e) => singleLine(e.value)).join('; ')}. Tell me if any of these must be in the launch.`;
  if (!qs.length && !assumed.length && !assumedQs.length) {
    const note = settledLaunchCount(draft, review) === 12
      ? 'I have everything I need to prepare a quote.'
      : 'Please check the scope below and let me know if anything needs changing.';
    return `Thanks for the details. ${note}\n${later.length ? `\n${laterLine}\n` : ''}`;
  }
  const lines = [qs.length
    ? 'Hi, thanks for sharing the project details. Before I prepare a quote, could you confirm a few things?'
    : 'Hi, thanks for sharing the project details. Before I prepare a quote, could you check what I have assumed?', ''];
  qs.forEach((q, i) => lines.push(`${i + 1}. ${singleLine(q.text)}`));
  if (assumed.length || assumedQs.length) {
    if (qs.length) lines.push('');
    lines.push('I have assumed the following. Tell me if any of it is wrong:');
    for (const { f, text } of assumed) lines.push(`- ${f.title}: ${singleLine(text)}`);
    for (const qa of assumedQs) lines.push(`- ${singleLine(qa.text)}: ${singleLine(qa.answer)}`);
  }
  if (later.length) lines.push('', laterLine);
  lines.push('', 'Thanks!');
  return lines.join('\n') + '\n';
}

/** Everything: brief, checklist, questions and the evidence table. */
export function reviewPackMarkdown(draft: Draft, review: Review): string {
  const lines = [briefMarkdown(draft, review).trimEnd(), '', '## Evidence', '', '| Decision | Label | Finding | Client\'s words | Why |', '| --- | --- | --- | --- | --- |'];
  const laterIds = new Set(laterEntries(draft, review).flatMap((e) => e.findingIds));
  for (const d of review.decisions) {
    const fs = review.findings.filter((f) => f.decision === d.key && !f.dismissed);
    for (const f of fs) {
      const quotes = f.spans.map((s) => `"${escapeMdInline(s.text)}"`).join(' / ') || '-';
      lines.push(`| ${escapeMdInline(d.title)} | ${LABEL[f.userConfirmed ? 'confirmed' : f.label]}${f.supersededBy ? ' - settled by a later reply' : laterIds.has(f.id) ? ' - Later (phase 2)' : ''} | ${escapeMdInline(f.value)} | ${quotes} | ${escapeMdInline(f.reason)} |`);
    }
  }
  lines.push('', `Grounding: ${review.grounding.matched} of ${review.grounding.checked} quotes match the request exactly; ${review.grounding.invented} brief fields without support.`);
  return lines.join('\n') + '\n';
}

export function fileName(draft: Draft): string {
  const slug = draft.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'brief';
  return `${slug}.md`;
}
