import { describe, expect, it } from 'vitest';
import { analyze } from '../../engine/index';
import type { Review } from '../../engine/types';
import { assertAiSafetyInvariants, mergeNeuralIntoReview } from '../merge';
import type { NeuralBundle } from '../types';

const NOW = new Date('2026-12-05T12:00:00+05:30');

function emptyBundle(): NeuralBundle {
  return {
    routes: [],
    demotions: [],
    exclusions: [],
    rescues: [],
    conflicts: [],
    extractions: [],
    timingsMs: { router: 10, nli: 20, qa: 15, total: 45 },
    memoryProfile: 'compact',
  };
}

describe('src/ai/merge safety invariants (coordination/AI_LAYER_PLAN.md)', () => {
  it('Rule 1: AI never creates a Confirmed finding and never raises confirmed readiness', () => {
    const text = 'We run a ceramics studio in Jaipur and need a website. Pocket limit is forty grand. Leave out email blasts.';
    const base = analyze(text, { now: NOW });

    const fortyStart = text.indexOf('forty grand');
    const exclStart = text.indexOf('Leave out email blasts');
    const bundle: NeuralBundle = {
      ...emptyBundle(),
      extractions: [
        {
          decision: 'budget',
          span: { doc: 'request', start: fortyStart, end: fortyStart + 'forty grand'.length, text: 'forty grand' },
          score: 0.99,
          nullMargin: 5.0,
          question: 'What is the budget?',
        },
      ],
      exclusions: [
        {
          clauseIndex: 2,
          span: { doc: 'request', start: exclStart, end: exclStart + 'Leave out email blasts'.length, text: 'Leave out email blasts' },
          score: 0.99,
        },
      ],
    };

    const merged = mergeNeuralIntoReview(base, bundle);

    // Zero AI findings may ever be confirmed.
    expect(merged.findings.filter((f) => f.source === 'ai' && f.label === 'confirmed')).toHaveLength(0);
    // Readiness confirmed count cannot rise above Stage 0 baseline.
    expect(merged.readiness.confirmed).toBeLessThanOrEqual(base.readiness.confirmed);
    // Budget became Unclear (not Confirmed!) with the exact quote.
    const budgetDec = merged.decisions.find((d) => d.key === 'budget');
    expect(budgetDec?.label).toBe('unclear');
    const budgetBrief = merged.brief.find((b) => b.key === 'budget');
    expect(budgetBrief?.value).toBeNull();
    expect(merged.grounding.ok).toBe(true);
  });

  it('Rule 2: Stage 2 NLI may only demote Confirmed -> Unclear and never override userConfirmed or explicit exclusions', () => {
    const text = 'We need a website with a contact form. No online payments.';
    const base = analyze(text, { now: NOW });

    const confirmedFeature = base.findings.find((f) => f.decision === 'features' && f.label === 'confirmed');
    const confirmedExclusion = base.findings.find((f) => f.kind === 'exclusion' && f.label === 'confirmed');
    expect(confirmedFeature).toBeDefined();
    expect(confirmedExclusion).toBeDefined();

    const bundle: NeuralBundle = {
      ...emptyBundle(),
      demotions: [
        { findingId: confirmedFeature!.id, suggestedRole: 'tentative', score: 0.98, hypothesis: 'tentative' },
        { findingId: confirmedExclusion!.id, suggestedRole: 'context', score: 0.99, hypothesis: 'context' },
      ],
    };

    const merged = mergeNeuralIntoReview(base, bundle);
    const afterFeature = merged.findings.find((f) => f.id === confirmedFeature!.id);
    const afterExclusion = merged.findings.find((f) => f.id === confirmedExclusion!.id);

    expect(afterFeature?.label).toBe('unclear');
    expect(afterFeature?.kind).toBe('hedge');
    expect(afterFeature?.source).toBe('ai');
    // Explicit exclusion stays untouched by demotion (Rule 4).
    expect(afterExclusion?.label).toBe('confirmed');
    expect(afterExclusion?.kind).toBe('exclusion');
    expect(merged.readiness.confirmed).toBeLessThan(base.readiness.confirmed);
    expect(merged.grounding.ok).toBe(true);
  });

  it('Rule 3: drops any AI span that is not an exact slice of request', () => {
    const text = 'We need a brochure for our bakery.';
    const base = analyze(text, { now: NOW });

    const bundle: NeuralBundle = {
      ...emptyBundle(),
      extractions: [
        {
          decision: 'budget',
          // Hallucinated text that does not match request.slice(start, end)
          span: { doc: 'request', start: 0, end: 8, text: '50,000!!' },
          score: 0.99,
          nullMargin: 4.0,
          question: 'What is the budget?',
        },
      ],
      conflicts: [
        {
          decision: 'features',
          spanA: { doc: 'request', start: 0, end: 5, text: 'WRONG' },
          spanB: { doc: 'request', start: 10, end: 18, text: 'brochure' },
          score: 0.99,
          summary: 'Fake conflict',
        },
      ],
    };

    const merged = mergeNeuralIntoReview(base, bundle);
    expect(merged.findings.filter((f) => f.source === 'ai')).toHaveLength(0);
    expect(merged.grounding.ok).toBe(true);
  });

  it('Rule 4: never extracts QA spans or rescues requirements from Stage 0 context or tentative clauses', () => {
    const text = 'We need a 60 second video. Our current site cost 50,000 rupees last year, mentioned for reference only. Maybe later we can add subtitles.';
    const base = analyze(text, { now: NOW });

    const refStart = text.indexOf('50,000 rupees');
    const tentStart = text.indexOf('Maybe later we can add subtitles');
    const bundle: NeuralBundle = {
      ...emptyBundle(),
      extractions: [
        {
          decision: 'budget',
          span: { doc: 'request', start: refStart, end: refStart + '50,000 rupees'.length, text: '50,000 rupees' },
          score: 0.95,
          nullMargin: 3.0,
          question: 'What is the budget?',
        },
      ],
      rescues: [
        {
          clauseIndex: 2,
          span: { doc: 'request', start: tentStart, end: tentStart + 'Maybe later we can add subtitles'.length, text: 'Maybe later we can add subtitles' },
          decision: 'features',
          requirementScore: 0.99,
          contextScore: 0.01,
          routeScore: 0.8,
        },
      ],
    };

    const merged = mergeNeuralIntoReview(base, bundle);
    expect(merged.findings.filter((f) => f.source === 'ai')).toHaveLength(0);
    expect(merged.grounding.ok).toBe(true);
  });

  it('adds semantic Conflict findings with both exact quotes as Unclear and raises a P0/top question', () => {
    const text = 'Need a booking website. We do not want online payment. Customers must pay a 20% deposit online when booking.';
    const base = analyze(text, { now: NOW });

    const aText = 'We do not want online payment';
    const bText = 'Customers must pay a 20% deposit online when booking';
    const aStart = text.indexOf(aText);
    const bStart = text.indexOf(bText);

    const bundle: NeuralBundle = {
      ...emptyBundle(),
      conflicts: [
        {
          decision: 'integrations',
          spanA: { doc: 'request', start: aStart, end: aStart + aText.length, text: aText },
          spanB: { doc: 'request', start: bStart, end: bStart + bText.length, text: bText },
          score: 0.98,
          summary: 'Conflicting statements about integrations',
        },
      ],
    };

    const merged = mergeNeuralIntoReview(base, bundle);
    const conflict = merged.findings.find((f) => f.kind === 'conflict' && f.source === 'ai');
    expect(conflict).toBeDefined();
    expect(conflict?.label).toBe('unclear');
    expect(conflict?.spans).toHaveLength(2);
    expect(merged.questions.some((q) => q.decision === 'integrations' && q.quotes.length === 2)).toBe(true);
    expect(merged.grounding.ok).toBe(true);
  });

  it('assertAiSafetyInvariants throws immediately if an AI-confirmed finding is ever constructed', () => {
    const base = analyze('We need a website.', { now: NOW });
    const illegal: Review = {
      ...base,
      findings: [
        ...base.findings,
        {
          id: 'ai-illegal',
          decision: 'budget',
          kind: 'item',
          label: 'confirmed',
          value: '50k',
          spans: [{ doc: 'request', start: 0, end: 2, text: 'We' }],
          reason: 'illegal',
          source: 'ai',
        },
      ],
    };
    expect(() => assertAiSafetyInvariants(base, illegal)).toThrow(/AI safety violation/);
  });
});
