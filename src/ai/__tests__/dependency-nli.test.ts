import { describe, expect, it } from 'vitest';
import { analyze } from '../../engine/analyze';
import { DEPENDENCIES } from '../../engine/dependencies';
import type { SourceSpan } from '../../engine/types';
import { DEPENDENCY_HYPOTHESES, findDependencyConflicts } from '../dependency-nli';
import { assertAiSafetyInvariants, mergeNeuralIntoReview } from '../merge';
import type { NeuralBundle } from '../types';

const NOW = new Date('2026-12-11T10:00:00+05:30');
const empty = (): NeuralBundle => ({ routes: [], demotions: [], exclusions: [], rescues: [], conflicts: [], extractions: [], timingsMs: { router: 0, nli: 0, qa: 0, total: 0 }, memoryProfile: 'compact' });
const span = (text: string, part: string): SourceSpan => {
  const at = text.indexOf(part);
  return { doc: 'request', start: at, end: at + part.length, text: part };
};

// Paraphrases the rule table does not read: the AI is the only path that can raise this one.
const TEXT = 'Regulars should be able to pull up what they bought last month. Sign-ups scare our buyers away, so keep it open for everyone.';

describe('dependency NLI candidates in the merge', () => {
  it('every rule has hypotheses for both sides', () => {
    for (const r of DEPENDENCIES) {
      expect(DEPENDENCY_HYPOTHESES[r.id]?.want.length ?? 0).toBeGreaterThan(0);
      expect(DEPENDENCY_HYPOTHESES[r.id]?.needs.length ?? 0).toBeGreaterThan(0);
    }
  });
  it('turns a candidate into one Unclear AI tension quoting both clauses, never Confirmed', () => {
    const base = analyze(TEXT, { now: NOW });
    expect(base.findings.some((f) => f.kind === 'tension' && f.dependency)).toBe(false);
    const merged = mergeNeuralIntoReview(base, {
      ...empty(),
      dependencies: [{ rule: 'accounts', decision: 'features', want: span(TEXT, 'Regulars should be able to pull up what they bought last month'), out: span(TEXT, 'Sign-ups scare our buyers away'), wantEntailment: 0.98, outContradiction: 0.97 }],
    });
    const t = merged.findings.filter((f) => f.kind === 'tension' && f.source === 'ai');
    expect(t).toHaveLength(1);
    expect(t[0]!.label).toBe('unclear');
    expect(t[0]!.dependency).toBe('accounts');
    expect(t[0]!.spans.map((s) => s.text)).toEqual(['Regulars should be able to pull up what they bought last month', 'Sign-ups scare our buyers away']);
    expect(merged.questions.some((q) => /magic\) link/.test(q.text) && q.text.includes('Sign-ups scare our buyers away'))).toBe(true);
    assertAiSafetyInvariants(base, merged);
  });
  it('drops a candidate whose rule the rules already raised, an unknown rule, or forged spans', () => {
    const ruled = 'Customers should be able to see their past orders. No login.';
    const base = analyze(ruled, { now: NOW });
    const merged = mergeNeuralIntoReview(base, {
      ...empty(),
      dependencies: [
        { rule: 'accounts', decision: 'features', want: span(ruled, 'Customers should be able to see their past orders'), out: span(ruled, 'No login'), wantEntailment: 0.99, outContradiction: 0.99 },
        { rule: 'nope', decision: 'features', want: span(ruled, 'Customers'), out: span(ruled, 'No login'), wantEntailment: 0.99, outContradiction: 0.99 },
        { rule: 'email-list', decision: 'features', want: { doc: 'request', start: 0, end: 5, text: 'forge' }, out: span(ruled, 'No login'), wantEntailment: 0.99, outContradiction: 0.99 },
      ],
    });
    expect(merged.findings.filter((f) => f.kind === 'tension' && f.source === 'ai')).toHaveLength(0);
    expect(merged.findings.filter((f) => f.kind === 'tension' && f.dependency === 'accounts')).toHaveLength(1);
  });
  it('asks nothing of the models when every rule is already raised or answered, or the request is one clause', async () => {
    const calls: string[] = [];
    const embed = async (t: string[]) => { calls.push('embed'); return t.map(() => new Float32Array(4)); };
    const score = async (p: { premise: string; hypothesis: string }[]) => { calls.push('score'); return p.map(() => ({ entailment: 1, neutral: 0, contradiction: 1 })); };
    const one = analyze('A bakery website.', { now: NOW });
    expect(await findDependencyConflicts({ review: one, cleanSpans: new Map(), clauseEmbeddings: new Map(), embed, score })).toEqual([]);
    expect(calls).toEqual([]);
  });
});
