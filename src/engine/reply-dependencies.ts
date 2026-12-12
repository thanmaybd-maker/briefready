import { blankChatNotices } from './chat-notices';
import { DEPENDENCIES, dependencyTensions } from './dependencies';
import { buildClauseContexts, preliminaryRoles } from './interpret';
import { laterEntries } from './phase';
import { segment } from './segment';
import type { Draft, Finding, Review, SourceSpan } from './types';

/**
 * Run the existing dependency rules over the request and accepted current-scope
 * evidence only. Keep an offset for every excerpt so each side still points into
 * its own original message. No pasted reply is implicitly accepted.
 */
export function checkReplyDependencies(review: Review, draft: Draft, findings: Finding[]): Finding[] {
  const request = review.request;
  const later = new Set(laterEntries(draft, review).flatMap(e => e.findingIds));
  const previous = findings.filter(f => f.dependency && f.spans.some(s => s.doc !== 'request') && f.source === 'rules');
  const base = findings.filter(f => !previous.includes(f));
  const excerpts = new Map<string, SourceSpan>();
  const retired: SourceSpan[] = [];
  for (const f of base) {
    if (f.dismissed || f.supersededBy || f.relation?.phase === 'later' || later.has(f.id)) {
      if (f.kind === 'item' || f.kind === 'exclusion') retired.push(...f.spans.filter(s => s.doc === 'request'));
      continue;
    }
    if (f.label !== 'confirmed' || (f.kind !== 'item' && f.kind !== 'exclusion')) continue;
    // The accepted value can be just "40k" or "15 March" even when its evidence
    // quotes the whole sentence. That does not approve other work in the sentence.
    if (f.decision === 'budget' || f.decision === 'deadline') continue;
    for (const s of f.spans) if (s.doc !== 'request') excerpts.set(s.doc + ':' + s.start + ':' + s.end, s);
  }
  // Most replies concern dates or prices. Skip the full comparison on those.
  const replies = [...excerpts.values()];
  if (!replies.some(s => DEPENDENCIES.some(rule => rule.want.test(s.text) || rule.rulesOut.test(s.text)))) return base;
  const masked = blankChatNotices(request).split('');
  for (const s of retired) masked.fill(' ', s.start, s.end);
  let text = masked.join('');
  const offsets = replies.map(source => {
    const at = text.length + 2;
    text += '\n\n' + source.text;
    return { source, at };
  });
  const original = (span: SourceSpan): SourceSpan | undefined => {
    if (span.end <= request.length) return request.slice(span.start, span.end) === span.text ? span : undefined;
    const copy = offsets.find(({ source, at }) => span.start >= at && span.end <= at + source.text.length);
    if (!copy) return undefined;
    const start = copy.source.start + span.start - copy.at;
    return { doc: copy.source.doc, start, end: start + span.text.length, text: span.text };
  };
  const structure = segment(text);
  const roles = preliminaryRoles(structure);
  const contexts = buildClauseContexts(structure, roles);
  for (const tension of dependencyTensions(text, structure, roles, contexts, [])) {
    const [want, out] = tension.spans.map(original);
    if (!want || !out || (want.doc === 'request' && out.doc === 'request') || base.some(f => f.dependency === tension.dependency)) continue;
    const id = 'turn-' + tension.dependency + '-' + want.doc + '-' + want.start + '-' + out.doc + '-' + out.start;
    base.push(previous.find(f => f.id === id) ?? { ...tension, id, spans: [want, out] });
  }
  return base;
}
