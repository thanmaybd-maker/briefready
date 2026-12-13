/**
 * "Let AI decide" with the on-device models (main's tier): only a real choice is credited to them.
 * A point with one checked option, or one the rules answer from the client's own words (a vague word
 * read, a figure kept), is never sent to the models and stays labelled as the rules'.
 */
import { describe, expect, it } from 'vitest';
import { analyze, createDraft } from '../engine';
import type { LocalDecideQuestion, LocalDecideResult } from '../ai/types';
import { decidable, decideOpenPoints } from './decide';

/** Stand-in for the worker: picks every point's LAST candidate (the rules always take the first). */
const pickLast = (seen: LocalDecideQuestion[][] = []) => async (_r: unknown, qs: LocalDecideQuestion[]): Promise<LocalDecideResult> => {
  seen.push(qs);
  return {
    answers: qs.map((q) => ({ id: q.id, answer: q.candidates[q.candidates.length - 1]!, similarity: 0.5, nli: { entailment: 0.6, neutral: 0.3, contradiction: 0.1 } })),
    modelsUsed: ['router', 'nli'],
    elapsedMs: 5,
  };
};

describe('on-device decide credits only real choices', () => {
  it('sends only points with two or more checked options; the rest are labelled Rules', async () => {
    const review = analyze('Hi, I run a small bakery in Mysore. Need a simple website asap before Diwali. Modern look please. Budget is tight.');
    const qs = decidable(createDraft(review).questions);
    const seen: LocalDecideQuestion[][] = [];
    const items = await decideOpenPoints(review, qs, { cloud: false, browser: async () => null, local: pickLast(seen) });
    const offered = seen.flat();
    expect(offered.length).toBeGreaterThan(0);
    expect(offered.every((q) => q.candidates.length >= 2)).toBe(true);
    const offeredIds = new Set(offered.map((q) => q.id));
    for (const item of items) {
      if (item.source.startsWith('On-device AI')) {
        expect(offeredIds.has(item.id)).toBe(true);
        expect(item.source).toBe('On-device AI (MiniLM, DeBERTa-v3)');
      } else {
        expect(item.source).toBe('Rules');
      }
    }
  });

  it('keeps the rules’ reading of the client’s own words (premium, a named figure) as the rules’', async () => {
    const review = analyze('Make a premium website for my salon. Budget around 40k. Need it soon.');
    const qs = decidable(createDraft(review).questions);
    const seen: LocalDecideQuestion[][] = [];
    const items = await decideOpenPoints(review, qs, { cloud: false, browser: async () => null, local: pickLast(seen) });
    const offered = new Set(seen.flat().map((q) => q.id));
    const quoted = qs.filter((q) => /premium|40k|soon/i.test(q.text));
    expect(quoted.length).toBeGreaterThan(0);
    for (const q of quoted) {
      expect(offered.has(q.id)).toBe(false);
      expect(items.find((i) => i.id === q.id)!.source).toBe('Rules');
    }
  });
});
