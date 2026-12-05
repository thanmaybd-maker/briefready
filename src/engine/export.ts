/**
 * Copy and download formats. Open fields always print "To be confirmed".
 * Client text is never emitted as live HTML: Markdown escapes angle brackets
 * and the original request sits in a fenced block.
 */
import type { Draft, Review } from './types';
import { TO_BE_CONFIRMED } from './types';

const LABEL: Record<string, string> = { confirmed: 'Confirmed', unclear: 'Unclear', missing: 'Missing' };

/** Escapes characters that could become HTML or Markdown structure. */
export function escapeMd(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/[<>]/g, (c) => `\\${c}`).replace(/([*_`[\]#|])/g, '\\$1');
}

function fence(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const f = '`'.repeat(longest + 1);
  return `${f}text\n${text}\n${f}`;
}

const val = (v: string | null) => (v && v.trim() ? v : TO_BE_CONFIRMED);

export function briefMarkdown(draft: Draft, review: Review): string {
  const lines: string[] = [];
  lines.push(`# ${escapeMd(draft.title)}`, '');
  lines.push(`_Draft made with BriefReady. Readiness: ${review.readiness.confirmed} of 12 decisions confirmed. Check before sending._`, '');
  lines.push('## Original request', '', fence(review.request), '');
  lines.push('## Brief', '');
  for (const f of draft.fields) lines.push(`- **${escapeMd(f.title)}:** ${escapeMd(val(f.value))}${f.edited ? ' _(edited)_' : ''}`);
  lines.push('', checklistMarkdown(draft), '', '## Questions for the client', '');
  draft.questions.filter((q) => q.included).forEach((q, i) => lines.push(`${i + 1}. ${escapeMd(q.text)}`));
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

export function checklistMarkdown(draft: Draft): string {
  const items = draft.checklist.filter((c) => !c.open && c.kind !== 'exclusion');
  const excl = draft.checklist.filter((c) => c.kind === 'exclusion');
  const open = draft.checklist.filter((c) => c.open);
  const lines = ['## Deliverables checklist', ''];
  if (!items.length) lines.push(`- [ ] ${TO_BE_CONFIRMED}`);
  for (const c of items) lines.push(`- [${c.done ? 'x' : ' '}] ${escapeMd(c.text)}`);
  if (excl.length) {
    lines.push('', '### Not included');
    for (const c of excl) lines.push(`- ${escapeMd(c.text.replace(/^Not included:\s*/, ''))}`);
  }
  if (open.length) {
    lines.push('', `### ${TO_BE_CONFIRMED}`);
    for (const c of open) lines.push(`- ${escapeMd(c.text)}`);
  }
  return lines.join('\n');
}

export function briefPlainText(draft: Draft, review: Review): string {
  const lines: string[] = [draft.title.toUpperCase(), '', `Readiness: ${review.readiness.confirmed} of 12 decisions confirmed. Draft - check before sending.`, ''];
  lines.push('ORIGINAL REQUEST', review.request, '', 'BRIEF');
  for (const f of draft.fields) lines.push(`${f.title}: ${val(f.value)}`);
  lines.push('', checklistPlainText(draft), '', 'QUESTIONS FOR THE CLIENT');
  draft.questions.filter((q) => q.included).forEach((q, i) => lines.push(`${i + 1}. ${q.text}`));
  return lines.join('\n').trim() + '\n';
}

export function checklistPlainText(draft: Draft): string {
  const lines = ['DELIVERABLES CHECKLIST'];
  const items = draft.checklist.filter((c) => !c.open && c.kind !== 'exclusion');
  if (!items.length) lines.push(`[ ] ${TO_BE_CONFIRMED}`);
  for (const c of items) lines.push(`[${c.done ? 'x' : ' '}] ${c.text}`);
  for (const c of draft.checklist.filter((x) => x.kind === 'exclusion')) lines.push(c.text);
  for (const c of draft.checklist.filter((x) => x.open)) lines.push(c.text);
  return lines.join('\n');
}

/** A message ready to paste into WhatsApp or email. */
export function questionsMessage(draft: Draft): string {
  const qs = draft.questions.filter((q) => q.included);
  if (!qs.length) return 'Thanks for the details. I have everything I need to prepare a quote.\n';
  const lines = ['Hi, thanks for sharing the project details. Before I prepare a quote, could you confirm a few things?', ''];
  qs.forEach((q, i) => lines.push(`${i + 1}. ${q.text}`));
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
