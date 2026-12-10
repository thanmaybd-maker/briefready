import { laterEntries, scopeOf, TO_BE_CONFIRMED, type DecisionKey, type Draft, type Review } from '../engine';

function singleLine(text: string): string {
  return text.replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();
}

function safeFence(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const ticks = '`'.repeat(longest + 1);
  return `${ticks}text\n${text}\n${ticks}`;
}

/**
 * Formats the verified BriefReady draft into a structured coding-agent SPEC.md prompt
 * with strict Launch vs Later separation and DO NOT BUILD exclusions.
 */
export function buildAgentSpecMarkdown(draft: Draft, review: Review): string {
  const lines: string[] = [];
  lines.push(`# SPEC — ${singleLine(draft.title || 'Project brief')}`);
  lines.push(
    `> Prepared with BriefReady · ${review.readiness.confirmed} of 12 scoping decisions confirmed · Build only Confirmed Launch scope and ask before assuming any "To be confirmed" item.`,
  );
  lines.push('');

  lines.push('## Confirmed Launch Scope (Build First)');
  const settled = draft.fields.filter((f) => f.value && f.value.trim() && f.value.trim() !== TO_BE_CONFIRMED);
  const later = laterEntries(draft, review);
  const laterByKey = new Map<DecisionKey, string[]>();
  for (const entry of later) {
    const existing = laterByKey.get(entry.key) ?? [];
    existing.push(entry.value);
    laterByKey.set(entry.key, existing);
  }
  if (settled.length === 0) {
    lines.push('- No confirmed launch fields yet — confirm scope with the client before building.');
  } else {
    for (const f of settled) {
      const origin = f.decidedByAi
        ? ` (chosen by ${f.decidedBy?.trim() || 'AI'} — verify)`
        : f.edited
          ? ' (edited)'
          : '';
      lines.push(`- **${singleLine(f.title)}:** ${singleLine(f.value!)}${origin}`);
      const fieldLater = laterByKey.get(f.key);
      if (fieldLater?.length) {
        lines.push(`  - Later (Phase 2): ${fieldLater.map((item) => singleLine(item)).join('; ')}`);
      }
    }
  }
  lines.push('');

  const launchItems = draft.checklist.filter((c) => !c.open && c.kind !== 'exclusion' && scopeOf(c) === 'launch');
  const excludedItems = draft.checklist.filter((c) => c.kind === 'exclusion' && c.text.trim());

  lines.push('## Launch Deliverables Checklist');
  if (launchItems.length === 0) {
    lines.push(`- [ ] ${TO_BE_CONFIRMED}`);
  } else {
    for (const c of launchItems) {
      lines.push(`- [${c.done ? 'x' : ' '}] ${singleLine(c.text)}`);
    }
  }
  lines.push('');

  if (later.length > 0) {
    lines.push('## Phase 2 / Later (Do Not Build for Launch)');
    for (const entry of later) {
      lines.push(`- [ ] ${singleLine(entry.value)}`);
    }
    lines.push('');
  }

  lines.push('## Strict DO NOT BUILD (Client Exclusions)');
  if (excludedItems.length === 0) {
    lines.push('- None stated explicitly — clarify before adding extra features.');
  } else {
    for (const c of excludedItems) {
      lines.push(`- DO NOT BUILD: ${singleLine(c.text.replace(/^Not included:\s*/i, ''))}`);
    }
  }
  lines.push('');

  const openFields = draft.fields.filter((f) => !f.value || !f.value.trim() || f.value.trim() === TO_BE_CONFIRMED);
  lines.push('## Still Open (Ask Before Implementing)');
  if (openFields.length === 0) {
    lines.push('- All 12 scoping fields have an answer.');
  } else {
    lines.push(`- Open fields: ${openFields.map((f) => singleLine(f.title)).join(', ')}`);
  }
  const activeQuestions = draft.questions.filter((q) => q.included && q.text.trim());
  if (activeQuestions.length > 0) {
    lines.push('');
    lines.push('### Client Questions Still Pending');
    activeQuestions.forEach((q, idx) => lines.push(`${idx + 1}. ${singleLine(q.text)}`));
  }
  lines.push('');
  lines.push('## Original Client Request (Reference Only)');
  lines.push(safeFence(review.request));

  return `${lines.join('\n').trim()}\n`;
}
