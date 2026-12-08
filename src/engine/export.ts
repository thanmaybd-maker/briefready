/**
 * Copy and download formats. Open fields always print "To be confirmed".
 * Client text is never emitted as live HTML: Markdown escapes angle brackets
 * and the original request sits in a fenced block.
 */
import type { Draft, DraftField, Review } from './types';
import { TO_BE_CONFIRMED } from './types';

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
function taggedValue(f: DraftField, wrap: (s: string) => string, clean: (s: string) => string): string {
  const text = val(f.value);
  if (f.decidedByAi) {
    const ai = f.reviewAnswer?.trim();
    const own = ai && text.endsWith(`; ${ai}`) ? text.slice(0, -(ai.length + 2)).trim() : '';
    if (own) return `${clean(own)} ${wrap('from the client')}; ${clean(ai!)} ${wrap(`chosen by ${pickedBy(f)}, check it`)}`;
    return `${clean(text)} ${wrap(`chosen by ${pickedBy(f)}, check it`)}`;
  }
  if (f.answeredInReview) return `${clean(text)} ${wrap('added during review')}`;
  return clean(text);
}
const singleLine = (s: string) => s.replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();

export function briefMarkdown(draft: Draft, review: Review): string {
  const lines: string[] = [];
  lines.push(`# ${escapeMdInline(draft.title)}`, '');
  lines.push(`_Draft made with BriefReady. Readiness: ${review.readiness.confirmed} of 12 decisions confirmed. Check before sending._`, '');
  lines.push('## Original request', '', fence(review.request), '');
  lines.push('## Brief', '');
  for (const f of draft.fields) {
    const body = taggedValue(f, (s) => `_(${s})_`, escapeMdInline);
    lines.push(`- **${escapeMdInline(f.title)}:** ${body}${!f.decidedByAi && !f.answeredInReview && f.edited ? ' _(edited)_' : ''}`);
    if (f.custom?.trim()) lines.push(`  - _Your wording:_ ${escapeMdInline(singleLine(f.custom))}`);
  }
  lines.push('', checklistMarkdown(draft), '', '## Questions for the client', '');
  draft.questions.filter((q) => q.included && q.text.trim()).forEach((q, i) => lines.push(`${i + 1}. ${escapeMdInline(q.text)}`));
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

/** Rows printed in their own sections rather than as deliverables. */
const SIDE_KINDS = new Set(['exclusion', 'responsibility', 'constraint']);
const SIDE_SECTIONS: [string, string, string][] = [
  ['responsibility', 'Responsibilities', 'RESPONSIBILITIES'],
  ['constraint', 'Limits and checks', 'LIMITS AND CHECKS'],
];

export function checklistMarkdown(draft: Draft): string {
  const items = draft.checklist.filter((c) => !c.open && !SIDE_KINDS.has(c.kind) && c.text.trim());
  const excl = draft.checklist.filter((c) => c.kind === 'exclusion' && c.text.replace(/^Not included:\s*/, '').trim());
  const open = draft.checklist.filter((c) => c.open && c.text.trim());
  const lines = ['## Deliverables checklist', ''];
  if (!items.length) lines.push(`- [ ] ${TO_BE_CONFIRMED}`);
  for (const c of items) lines.push(`- [${c.done ? 'x' : ' '}] ${escapeMdInline(c.text)}`);
  for (const [kind, title] of SIDE_SECTIONS) {
    const rows = draft.checklist.filter((c) => c.kind === kind && c.text.trim());
    if (!rows.length) continue;
    lines.push('', `### ${title}`);
    for (const c of rows) lines.push(`- [${c.done ? 'x' : ' '}] ${escapeMdInline(c.text)}`);
  }
  if (excl.length) {
    lines.push('', '### Not included');
    for (const c of excl) lines.push(`- ${escapeMdInline(c.text.replace(/^Not included:\s*/, ''))}`);
  }
  if (open.length) {
    lines.push('', `### ${TO_BE_CONFIRMED}`);
    for (const c of open) lines.push(`- ${escapeMdInline(c.text)}`);
  }
  return lines.join('\n');
}

export function briefPlainText(draft: Draft, review: Review): string {
  const lines: string[] = [draft.title.toUpperCase(), '', `Readiness: ${review.readiness.confirmed} of 12 decisions confirmed. Draft - check before sending.`, ''];
  lines.push('ORIGINAL REQUEST', review.request, '', 'BRIEF');
  for (const f of draft.fields) {
    lines.push(`${f.title}: ${taggedValue(f, (s) => `(${s})`, singleLine)}`);
    if (f.custom?.trim()) lines.push(`  Your wording: ${singleLine(f.custom)}`);
  }
  lines.push('', checklistPlainText(draft), '', 'QUESTIONS FOR THE CLIENT');
  draft.questions.filter((q) => q.included && q.text.trim()).forEach((q, i) => lines.push(`${i + 1}. ${singleLine(q.text)}`));
  return lines.join('\n').trim() + '\n';
}

export function checklistPlainText(draft: Draft): string {
  const lines = ['DELIVERABLES CHECKLIST'];
  const items = draft.checklist.filter((c) => !c.open && !SIDE_KINDS.has(c.kind) && c.text.trim());
  if (!items.length) lines.push(`[ ] ${TO_BE_CONFIRMED}`);
  for (const c of items) lines.push(`[${c.done ? 'x' : ' '}] ${singleLine(c.text)}`);
  for (const [kind, , heading] of SIDE_SECTIONS) {
    const rows = draft.checklist.filter((c) => c.kind === kind && c.text.trim());
    if (!rows.length) continue;
    lines.push(heading);
    for (const c of rows) lines.push(`[${c.done ? 'x' : ' '}] ${singleLine(c.text)}`);
  }
  for (const c of draft.checklist.filter((x) => x.kind === 'exclusion' && x.text.replace(/^Not included:\s*/, '').trim())) lines.push(singleLine(c.text));
  for (const c of draft.checklist.filter((x) => x.open && x.text.trim())) lines.push(singleLine(c.text));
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
  const lines: string[] = [];
  lines.push(`Build ${has(what?.value) ? `a ${singleLine(what!.value!).toLowerCase()}` : 'this project'} for my client. Follow the requirements below exactly.`, '');
  lines.push('Requirements:');
  for (const f of draft.fields) {
    if (f.key === 'deliverable' || f.key === 'exclusions') continue;
    if (has(f.value)) lines.push(`- ${f.title}: ${singleLine(f.value!)}${f.decidedByAi ? ' (my best guess; keep it easy to change)' : ''}`);
    if (has(f.custom)) lines.push(`- ${f.title} (my own wording): ${singleLine(f.custom)}`);
  }
  const out = field('exclusions');
  // "Nothing is ruled out yet" is a decision, but not an instruction to leave anything out.
  if (has(out?.value) && !NOTHING_EXCLUDED_RE.test(out!.value!.trim())) lines.push('', `Do not build: ${singleLine(out!.value!)}.`);
  const qs = draft.questions.filter((q) => q.included && q.text.trim());
  const asked = new Set(qs.map((q) => q.decision));
  // Open points: the client questions, then the ranked points still waiting past the message cap. A draft
  // from before the reserve existed lists its empty fields instead.
  const waiting = draft.reserve
    ? draft.reserve.filter((q) => q.decision && !asked.has(q.decision) && !has(field(q.decision)?.value) && (asked.add(q.decision), true)).map((q) => q.text)
    : draft.fields.filter((f) => f.key !== 'exclusions' && f.key !== 'deliverable' && !has(f.value) && !asked.has(f.key)).map((f) => f.title);
  if (qs.length || waiting.length) {
    lines.push('', 'Not decided yet. Choose the simplest sensible option for each, and list what you chose at the end so I can check it with the client:');
    for (const q of qs) lines.push(`- ${singleLine(q.text)}`);
    for (const w of waiting) lines.push(`- ${singleLine(w)}`);
  }
  lines.push('', 'Keep it simple, mobile-friendly and easy for me to edit later.', '', "The client's original message, for context:", '"""', review.request.trim(), '"""');
  return lines.join('\n') + '\n';
}

/**
 * A message ready to paste into WhatsApp or email. Points an AI (or BriefReady's rules) chose for the client
 * are listed as assumptions to confirm, so a model's guess reaches the client as a proposal, never as settled.
 */
export function questionsMessage(draft: Draft): string {
  const qs = draft.questions.filter((q) => q.included && q.text.trim());
  const assumed = draft.fields.filter((f) => f.decidedByAi && f.value && f.value.trim());
  if (!qs.length && !assumed.length) return 'Thanks for the details. I have everything I need to prepare a quote.\n';
  const lines = [qs.length
    ? 'Hi, thanks for sharing the project details. Before I prepare a quote, could you confirm a few things?'
    : 'Hi, thanks for sharing the project details. Before I prepare a quote, could you check what I have assumed?', ''];
  qs.forEach((q, i) => lines.push(`${i + 1}. ${singleLine(q.text)}`));
  if (assumed.length) {
    if (qs.length) lines.push('');
    lines.push('I have assumed the following. Tell me if any of it is wrong:');
    for (const f of assumed) lines.push(`- ${f.title}: ${singleLine(f.reviewAnswer ?? f.value!)}`);
  }
  lines.push('', 'Thanks!');
  return lines.join('\n') + '\n';
}

/** Everything: brief, checklist, questions and the evidence table. */
export function reviewPackMarkdown(draft: Draft, review: Review): string {
  const lines = [briefMarkdown(draft, review).trimEnd(), '', '## Evidence', '', '| Decision | Label | Finding | Client\'s words | Why |', '| --- | --- | --- | --- | --- |'];
  for (const d of review.decisions) {
    const fs = review.findings.filter((f) => f.decision === d.key && !f.dismissed);
    for (const f of fs) {
      const quotes = f.spans.map((s) => `"${escapeMd(s.text.replace(/\s+/g, ' '))}"`).join(' / ') || '-';
      lines.push(`| ${escapeMd(d.title)} | ${LABEL[f.userConfirmed ? 'confirmed' : f.label]} | ${escapeMd(f.value.replace(/\s+/g, ' '))} | ${quotes} | ${escapeMd(f.reason)} |`);
    }
  }
  lines.push('', `Grounding: ${review.grounding.matched} of ${review.grounding.checked} quotes match the request exactly; ${review.grounding.invented} brief fields without support.`);
  return lines.join('\n') + '\n';
}

export function fileName(draft: Draft): string {
  const slug = draft.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'brief';
  return `${slug}.md`;
}
