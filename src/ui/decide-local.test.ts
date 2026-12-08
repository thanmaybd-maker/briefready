/**
 * "Let AI decide" with the gateway down: BriefReady's own on-device models (topic + wording) choose among
 * the answers the rules already checked against the client's words. A point they decide is labelled as
 * theirs; a point the rules answer (one option only, the models abstained, or the models are not there)
 * is labelled as the rules', never as on-device AI.
 */
import { describe, expect, it } from 'vitest';
import { analyze, createDraft } from '../engine';
import type { LocalDecideInput, LocalDecideResult } from '../ai/types';
import { decidable, decidedTag, decideOpenPoints, excludedText, type DecideStage } from './decide';
import { candidateAnswers } from './guide';

const offline = async () => { throw new Error('gateway unreachable'); };
const noBrowser = async () => null;

/** A stand-in for the worker: picks the LAST option of every point (the rules always take the first). */
const pickLast = (seen: LocalDecideInput[] = []) => async (input: LocalDecideInput): Promise<LocalDecideResult> => {
  seen.push(input);
  return {
    answers: input.questions.map((q) => ({ id: q.id, answer: q.options[q.options.length - 1]!, score: 0.4, margin: 0.2, evidence: input.clauses[0] ?? '' })),
    abstained: [],
    ms: 12,
    models: ['Xenova/all-MiniLM-L6-v2', 'Xenova/nli-deberta-v3-xsmall'],
  };
};

const bakery = 'Hi, I run a small bakery in Mysore. Need a simple website asap before Diwali. Modern look please. Budget is tight.';

describe('decideOpenPoints: the on-device models tier', () => {
  it('answers the points it can choose for, labelled On-device AI; the rest stay labelled Rules', async () => {
    const review = analyze(bakery);
    const qs = decidable(createDraft(review).questions);
    const seen: LocalDecideInput[] = [];
    const items = await decideOpenPoints(review, qs, { cloud: true, batch: offline, browser: noBrowser, local: pickLast(seen) });
    expect(items).toHaveLength(qs.length);
    const local = items.filter((i) => i.source === 'On-device AI');
    const rules = items.filter((i) => i.source === 'Rules');
    expect(local.length).toBeGreaterThan(0);
    expect(local.length + rules.length).toBe(items.length);
    const excluded = excludedText(review);
    for (const item of local) {
      const q = qs.find((x) => x.id === item.id)!;
      const options = candidateAnswers(item.key, review.request, excluded, q.text);
      expect(options.length).toBeGreaterThanOrEqual(2);
      expect(item.answer).toBe(options[options.length - 1]);
    }
    // Only points with a real choice reach the models, each with its checked options and the clauses.
    expect(seen).toHaveLength(1);
    expect(seen[0]!.questions.every((q) => q.options.length >= 2)).toBe(true);
    expect(seen[0]!.clauses.length).toBeGreaterThan(0);
    for (const item of rules) expect(seen[0]!.questions.some((q) => q.id === item.id)).toBe(false);
  });

  it('a point the models abstain on goes to the rules and is labelled Rules', async () => {
    const review = analyze(bakery);
    const qs = decidable(createDraft(review).questions);
    const items = await decideOpenPoints(review, qs, {
      cloud: true,
      batch: offline,
      browser: noBrowser,
      local: async (input) => ({ answers: [], abstained: input.questions.map((q) => q.id), ms: 5, models: ['m1', 'm2'] }),
    });
    expect(items.every((i) => i.source === 'Rules')).toBe(true);
  });

  it('models that fail, time out or are missing never produce an On-device AI label', async () => {
    const review = analyze(bakery);
    const qs = decidable(createDraft(review).questions);
    for (const local of [
      async () => { throw new Error('worker crashed'); },
      async () => null,
      undefined,
    ]) {
      const items = await decideOpenPoints(review, qs, { cloud: true, batch: offline, browser: noBrowser, local });
      expect(items).toHaveLength(qs.length);
      expect(items.every((i) => i.source === 'Rules')).toBe(true);
    }
  });

  it('an answer that is not one of the offered options is dropped, and the rules answer that point', async () => {
    const review = analyze(bakery);
    const qs = decidable(createDraft(review).questions);
    const items = await decideOpenPoints(review, qs, {
      cloud: true,
      batch: offline,
      browser: noBrowser,
      local: async (input) => ({ answers: input.questions.map((q) => ({ id: q.id, answer: 'Launch on 14 March for 2 lakh.', score: 0.9, margin: 0.5, evidence: '' })), abstained: [], ms: 1, models: [] }),
    });
    expect(items.some((i) => /14 March|2 lakh/.test(i.answer))).toBe(false);
    expect(items.every((i) => i.source === 'Rules')).toBe(true);
  });

  it('nothing the client ruled out is ever offered to the models', async () => {
    const request = 'Planning a big website for our school. No blog. Parents mostly use phones.';
    const review = analyze(request);
    const qs = decidable(createDraft(review).questions);
    const seen: LocalDecideInput[] = [];
    const items = await decideOpenPoints(review, qs, { cloud: true, batch: offline, browser: noBrowser, local: pickLast(seen) });
    for (const q of seen.flatMap((s) => s.questions)) for (const o of q.options) expect(o).not.toMatch(/\bblog/i);
    for (const i of items) expect(i.answer).not.toMatch(/\bblog/i);
  });

  it('runs after Chrome AI and before the rules, and reports its own stage', async () => {
    const review = analyze(bakery);
    const qs = decidable(createDraft(review).questions);
    const stages: DecideStage[] = [];
    const seen: LocalDecideInput[] = [];
    const items = await decideOpenPoints(review, qs, {
      cloud: true,
      batch: offline,
      browser: async (_r, asked) => [{ id: asked[0]!.id, answer: 'Chosen by the browser model.' }],
      local: pickLast(seen),
      onStage: (s) => stages.push(s),
    });
    expect(stages.indexOf('browser')).toBeLessThan(stages.indexOf('local'));
    expect(items.find((i) => i.id === qs[0]!.id)!.source).toBe('Chrome AI');
    expect(seen[0]!.questions.some((q) => q.id === qs[0]!.id)).toBe(false);
  });

  it('a point the rules answer from the client’s own words (a vague word, a named figure) stays the rules’', async () => {
    const request = 'Make a premium website for my salon. Budget around 40k. Need it soon.';
    const review = analyze(request);
    const qs = decidable(createDraft(review).questions);
    const seen: LocalDecideInput[] = [];
    const items = await decideOpenPoints(review, qs, { cloud: true, batch: offline, browser: noBrowser, local: pickLast(seen) });
    const offered = new Set(seen.flatMap((s) => s.questions.map((q) => q.id)));
    const quoted = qs.filter((q) => /premium|40k|soon/i.test(q.text));
    expect(quoted.length).toBeGreaterThan(0);
    for (const q of quoted) {
      expect(offered.has(q.id)).toBe(false);
      expect(items.find((i) => i.id === q.id)!.source).toBe('Rules');
    }
  });

  it('labels the field so a person can tell the on-device models from the rules', () => {
    expect(decidedTag('On-device AI')).toBe('Chosen by On-device AI · check it');
    expect(decidedTag('Rules')).toBe('Chosen by BriefReady’s rules · check it');
  });
});

describe('candidateAnswers', () => {
  it('starts with the rules’ own pick, holds no placeholder or duplicate, and passes the client check', () => {
    const review = analyze(bakery);
    const excluded = excludedText(review);
    for (const key of ['deadline', 'pages', 'content', 'platform', 'hosting', 'budget', 'assets', 'acceptance'] as const) {
      const options = candidateAnswers(key, bakery, excluded, '');
      expect(options.length).toBeGreaterThan(0);
      expect(options.every((o) => !/\[[^\]]+\]/.test(o) && !o.endsWith('?'))).toBe(true);
      expect(new Set(options.map((o) => o.toLowerCase())).size).toBe(options.length);
    }
    // "asap" offers the urgent reading next to the no-date default; "small" offers the single page.
    expect(candidateAnswers('deadline', bakery, excluded, '')[0]).toMatch(/two to three weeks/);
    expect(candidateAnswers('pages', bakery, excluded, '').some((o) => /single page/i.test(o))).toBe(true);
  });

  it('never offers a vague-word reading the client did not use', () => {
    const options = candidateAnswers('assets', 'Need a website for my shop.', '', '');
    expect(options.some((o) => /premium|playful|professional|modern/i.test(o))).toBe(false);
  });
});
