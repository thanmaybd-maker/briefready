import { escapeMd, exportQuestions } from '../engine/export';
import {
  NON_COMMITTING_ANSWER_RE,
  projectScope,
  TO_BE_CONFIRMED,
  type DecisionKey,
  type Draft,
  type Review,
} from '../engine';

function singleLine(text: string): string {
  return text.replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();
}

function cleanMd(text: string): string {
  return escapeMd(singleLine(text));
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
  const scope = projectScope(draft, review);
  const confirmedCount = scope.settledDecisions.length;
  lines.push(`# SPEC — ${cleanMd(draft.title || 'Project brief')}`);
  lines.push(
    `> Prepared with BriefReady · ${confirmedCount} of 12 scoping decisions confirmed · Build only Confirmed Launch scope and ask before assuming any "To be confirmed" item.`,
  );
  if (draft.confirmedScope) {
    lines.push(`> Client confirmed scope ${cleanMd(draft.confirmedScope.scopeId)} in Reply ${draft.confirmedScope.replyIndex}.`);
  }
  lines.push('');

  const later = scope.later;
  const laterByKey = new Map<DecisionKey, string[]>();
  for (const entry of later) {
    const existing = laterByKey.get(entry.key) ?? [];
    existing.push(entry.value);
    laterByKey.set(entry.key, existing);
  }

  const splits = scope.fields;
  const confirmedFields = splits.filter((s) => s.settled);
  const assumedFields = splits.filter((s) => s.assumed.length > 0);
  const extraPersonal = Object.values(draft.questionAnswers ?? {}).filter(
    (qa) => qa.by !== 'ai' && qa.answer.trim() && !NON_COMMITTING_ANSWER_RE.test(qa.answer.trim()),
  );
  const extraAi = Object.values(draft.questionAnswers ?? {}).filter(
    (qa) => qa.by === 'ai' && qa.answer.trim() && !NON_COMMITTING_ANSWER_RE.test(qa.answer.trim()),
  );

  lines.push('## Confirmed Launch Scope (Build First)');
  if (confirmedFields.length === 0 && extraPersonal.length === 0) {
    lines.push('- No confirmed launch fields yet — confirm scope with the client before building.');
  } else {
    for (const s of confirmedFields) {
      const origin = s.field.edited && !s.field.decidedByAi ? ' (edited)' : '';
      lines.push(`- **${cleanMd(s.field.title)}:** ${cleanMd(s.confirmed)}${origin}`);
      const fieldLater = laterByKey.get(s.field.key);
      if (fieldLater?.length) {
        lines.push(`  - Later (Phase 2): ${fieldLater.map((item) => cleanMd(item)).join('; ')}`);
      }
    }
    for (const qa of extraPersonal) {
      const tag = qa.by === 'client' ? 'from client reply' : 'added during review';
      lines.push(`- **${cleanMd(qa.text)}:** ${cleanMd(qa.answer)} (${tag})`);
    }
  }
  lines.push('');

  if (assumedFields.length > 0 || extraAi.length > 0) {
    lines.push('## Assumed by AI — Verify Before Building');
    for (const s of assumedFields) {
      const tag = s.field.decidedBy?.trim() || 'AI';
      lines.push(`- **${cleanMd(s.field.title)}:** ${cleanMd(s.assumed)} (chosen by ${cleanMd(tag)} — verify)`);
    }
    for (const qa of extraAi) {
      lines.push(`- **${cleanMd(qa.text)}:** ${cleanMd(qa.answer)} (chosen by AI — verify)`);
    }
    lines.push('');
  }

  const launchItems = scope.launch;
  const excludedItems = scope.exclusions;

  lines.push('## Launch Deliverables Checklist');
  if (launchItems.length === 0) {
    lines.push(`- [ ] ${TO_BE_CONFIRMED}`);
  } else {
    for (const c of launchItems) {
      lines.push(`- [${c.done ? 'x' : ' '}] ${cleanMd(c.text)}`);
    }
  }
  lines.push('');

  if (later.length > 0) {
    lines.push('## Phase 2 / Later (Do Not Build for Launch)');
    for (const entry of later) {
      lines.push(`- [ ] ${cleanMd(entry.value)}`);
    }
    lines.push('');
  }

  const responsibilityItems = draft.checklist.filter((c) => !c.open && c.kind === 'responsibility' && c.text.trim());
  const constraintItems = draft.checklist.filter((c) => !c.open && c.kind === 'constraint' && c.text.trim());
  if (responsibilityItems.length > 0) {
    lines.push('## Responsibilities');
    for (const c of responsibilityItems) {
      lines.push(`- [${c.done ? 'x' : ' '}] ${cleanMd(c.text)}`);
    }
    lines.push('');
  }
  if (constraintItems.length > 0) {
    lines.push('## Limits and Checks');
    for (const c of constraintItems) {
      lines.push(`- [${c.done ? 'x' : ' '}] ${cleanMd(c.text)}`);
    }
    lines.push('');
  }

  lines.push('## Strict DO NOT BUILD (Client Exclusions)');
  if (excludedItems.length === 0) {
    lines.push('- None stated explicitly — clarify before adding extra features.');
  } else {
    for (const c of excludedItems) {
      lines.push(`- DO NOT BUILD: ${cleanMd(c.text.replace(/^Not included:\s*/i, ''))}`);
    }
  }
  lines.push('');

  const openFields = splits.filter((s) => !s.settled).map((s) => s.field);
  lines.push('## Still Open (Ask Before Implementing)');
  if (openFields.length === 0) {
    lines.push('- All 12 scoping fields have an answer.');
  } else {
    lines.push(`- Open fields: ${openFields.map((f) => cleanMd(f.title)).join(', ')}`);
  }
  const { sent, pending } = exportQuestions(draft, true);
  if (pending.length) lines.push('', '### Client Questions Still Pending', ...pending);
  if (sent.length) lines.push('', '## Last Client Questions', '', ...sent);
  lines.push('');
  lines.push('## Original Client Request (Reference Only)');
  lines.push(safeFence(review.request.replace(/\r\n?/g, '\n').replace(/[<>]/g, (c) => `\\${c}`)));
  if (review.replies?.length) {
    for (const r of review.replies) {
      lines.push('', `### Client Reply ${r.index} (Reference Only)`);
      lines.push(safeFence(r.text.replace(/\r\n?/g, '\n').replace(/[<>]/g, (c) => `\\${c}`)));
    }
  }

  return `${lines.join('\n').trim()}\n`;
}
