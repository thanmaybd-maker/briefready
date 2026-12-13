import { afterAll, describe, expect, it } from 'vitest';
import { analyze, createDraft } from '../../engine';
import { NeuralEnsemblePipeline } from '../pipeline';
import { decidable, decideOpenPoints, excludedText } from '../../ui/decide';
import { REAL_MODELS } from './real-models';

describe.skipIf(!REAL_MODELS)('real on-device ONNX inference for "Let AI decide" (cloud disabled)', () => {
  const pipe = new NeuralEnsemblePipeline({ memoryProfile: 'warm' });

  afterAll(async () => {
    await pipe.dispose();
  });

  it('runs MiniLM + DeBERTa-v3 + RoBERTa SQuAD2 on open points with cloud off, honors exclusions, and credits On-device AI', async () => {
    const request = 'Build a big website for our pottery cafe. No blog. No online payments.';
    const review = analyze(request);
    const draft = createDraft(review);
    const qs = decidable(draft.questions).slice(0, 4);
    const excluded = excludedText(review);

    const direct = await pipe.decide(
      review,
      qs.map((q) => ({
        id: q.id,
        decision: q.decision ?? 'features',
        question: q.text,
        candidates: q.decision === 'pages'
          ? ['Home, Menu, Blog and Contact pages.', 'Home, Menu, About and Contact.']
          : ['Confirm scope at kickoff.', 'Agree exact details before starting build.'],
      })),
      excluded,
    );

    expect(direct.modelsUsed).toContain('router');
    expect(direct.modelsUsed).toContain('nli');
    // A point whose options the request argues against is left to the rules (abstained), never guessed.
    expect(direct.answers.length).toBeGreaterThan(0);
    expect(direct.answers.length).toBeLessThanOrEqual(qs.length);
    for (const a of direct.answers) {
      expect(Number.isFinite(a.similarity)).toBe(true);
      const sum = a.nli.entailment + a.nli.neutral + a.nli.contradiction;
      expect(Math.abs(sum - 1)).toBeLessThan(0.02);
    }

    // End-to-end decideOpenPoints with cloud disabled uses real ONNX inference and credits 'On-device AI'.
    const decided = await decideOpenPoints(review, qs, {
      cloud: false,
      local: (rev, localQs, excl) => pipe.decide(rev, localQs, excl),
      browser: async () => null,
    });

    expect(decided).toHaveLength(qs.length);
    // The models are credited only where they chose among two or more checked options; the rest are the rules'.
    expect(decided.some((item) => item.source.startsWith('On-device AI'))).toBe(true);
    for (const item of decided) {
      expect([
        'On-device AI (MiniLM, DeBERTa-v3)',
        'On-device AI (MiniLM, DeBERTa-v3, RoBERTa-SQuAD2)',
        'Rules',
      ]).toContain(item.source);
      expect(item.answer).not.toMatch(/\bblog\b/i);
      expect(item.answer).not.toMatch(/\b(?:stripe|razorpay|paypal|online payments?)\b/i);
    }
  }, 30_000);

  it('never counts rules-only fallback as On-device AI when local inference fails or returns no models', async () => {
    const request = 'Build a big website for our pottery cafe. No blog.';
    const review = analyze(request);
    const draft = createDraft(review);
    const qs = decidable(draft.questions).slice(0, 2);

    const failedLocal = await decideOpenPoints(review, qs, {
      cloud: false,
      local: async () => null,
      browser: async () => null,
    });
    expect(failedLocal).toHaveLength(qs.length);
    for (const item of failedLocal) {
      expect(item.source).toBe('Rules');
      expect(item.answer).not.toMatch(/\bblog\b/i);
    }

    const emptyModels = await decideOpenPoints(review, qs, {
      cloud: false,
      local: async () => ({
        answers: qs.map((q) => ({ id: q.id, answer: 'Fake answer', similarity: 0, nli: { entailment: 0, neutral: 1, contradiction: 0 } })),
        modelsUsed: [],
        elapsedMs: 1,
      }),
      browser: async () => null,
    });
    for (const item of emptyModels) {
      expect(item.source).toBe('Rules');
    }
  });
});
