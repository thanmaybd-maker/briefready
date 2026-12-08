/**
 * The on-device "Let AI decide" step: the topic model picks the clauses closest to each question, the
 * wording model scores every option against them, and the best-supported option wins. Stand-in model
 * outputs here; gates/overnight/local-decide.mjs runs the same path with the real models.
 */
import { describe, expect, it, vi } from 'vitest';
import { DECIDE_ABSTAIN_BELOW, DECIDE_CLAIM_MIN, NeuralEnsemblePipeline } from '../pipeline';
import type { LocalDecideInput, NliThreeWay } from '../types';

/** Unit vectors on a few axes, so the closest clauses are known exactly. */
const axis = (i: number) => {
  const v = new Float32Array(4);
  v[i % 4] = 1;
  return v;
};

function pipelineWith(embed: (texts: string[]) => Float32Array[], score: (premise: string, option: string) => NliThreeWay) {
  const pipe = new NeuralEnsemblePipeline({ memoryProfile: 'compact' });
  const router = { embed: vi.fn(async (texts: string[]) => embed(texts)), dispose: vi.fn() };
  const nli = { scorePairs: vi.fn(async (ps: string[], hs: string[]) => ps.map((p, i) => score(p, hs[i]!))), dispose: vi.fn() };
  Object.assign(pipe as unknown as Record<string, unknown>, { router, nli });
  return { pipe, router, nli };
}

const tw = (entailment: number, contradiction: number): NliThreeWay => ({ entailment, contradiction, neutral: 1 - entailment - contradiction });

const input: LocalDecideInput = {
  request: 'We run a bakery. Need it asap. Parents use phones. Budget is tight.',
  clauses: ['We run a bakery', 'Need it asap', 'Parents use phones', 'Budget is tight'],
  questions: [
    { id: 'q-deadline', decision: 'deadline', question: 'When should it go live?', options: ['No fixed date yet.', 'Launch within two to three weeks.'] },
    { id: 'q-hosting', decision: 'hosting', question: 'Who sets up hosting?', options: ['The client already has hosting.', 'Set up hosting and a domain.'] },
    { id: 'q-pages', decision: 'pages', question: 'Which pages?', options: ['Home, About, Services, Contact.'] },
  ],
};

describe('NeuralEnsemblePipeline.decide', () => {
  it('picks the option with the most entailment over contradiction, and abstains when every option is argued against', async () => {
    const { pipe, nli } = pipelineWith(
      (texts) => texts.map((t) => (t.includes('live') || t.includes('asap') ? axis(1) : t.includes('hosting') ? axis(2) : axis(0))),
      (_premise, option) => {
        if (option.startsWith('Launch')) return tw(0.7, 0.1);
        if (option.startsWith('No fixed')) return tw(0.2, 0.5);
        return tw(0.05, 0.9); // every hosting option is contradicted
      },
    );
    const out = await pipe.decide(input);
    expect(out.answers).toHaveLength(1);
    expect(out.answers[0]).toMatchObject({ id: 'q-deadline', answer: 'Launch within two to three weeks.' });
    expect(out.answers[0]!.score).toBeCloseTo(0.6, 5);
    expect(out.answers[0]!.margin).toBeCloseTo(0.9, 5);
    expect(out.abstained.sort()).toEqual(['q-hosting', 'q-pages']);
    expect(out.models).toEqual(['Xenova/all-MiniLM-L6-v2', 'Xenova/nli-deberta-v3-xsmall']);
    // A point with one option never reaches the wording model: 2 + 2 option pairs, not 5.
    expect(nli.scorePairs.mock.calls[0]![0]).toHaveLength(4);
    expect(0.05 - 0.9).toBeLessThan(DECIDE_ABSTAIN_BELOW);
  });

  it('compares the options with the three clauses closest to the question, in the client’s own order', async () => {
    const { pipe, nli } = pipelineWith(
      (texts) => texts.map((t) => {
        if (t === 'When should it go live?') return axis(1);
        if (t === 'Need it asap') return axis(1);
        if (t === 'Budget is tight') return new Float32Array([0, 0.9, 0.1, 0]);
        if (t === 'We run a bakery') return new Float32Array([0, 0.5, 0.5, 0]);
        return axis(3);
      }),
      () => tw(0.6, 0.1),
    );
    const out = await pipe.decide({ ...input, questions: [input.questions[0]!] });
    const premises = nli.scorePairs.mock.calls[0]![0] as string[];
    expect(premises[0]).toBe('We run a bakery Need it asap Budget is tight');
    expect(out.answers[0]!.evidence).toBe(premises[0]);
  });

  it('falls back to the request’s sentences when the rules gave no clauses, and asks nothing with no choice to make', async () => {
    const { pipe, router, nli } = pipelineWith((texts) => texts.map(() => axis(0)), () => tw(0.5, 0.2));
    const out = await pipe.decide({ ...input, clauses: [] });
    expect(router.embed.mock.calls[0]![0]).toContain('Need it asap.');
    expect(out.answers.map((a) => a.id).sort()).toEqual(['q-deadline', 'q-hosting']);

    const none = await pipe.decide({ ...input, questions: [input.questions[2]!] });
    expect(none).toMatchObject({ answers: [], abstained: ['q-pages'], ms: 0 });
    expect(nli.scorePairs).toHaveBeenCalledTimes(1);
  });

  it('picks a claim about the client ("The client already has hosting") only when the client’s words support it', async () => {
    const hosting = { ...input, questions: [input.questions[1]!] };
    const weak = pipelineWith((texts) => texts.map(() => axis(0)), (_p, option) => (option.startsWith('The client') ? tw(0.45, 0.2) : tw(0.3, 0.2)));
    const a = await weak.pipe.decide(hosting);
    expect(a.answers[0]!.answer).toBe('Set up hosting and a domain.'); // the claim scored higher (0.25) but below the bar
    expect(0.45 - 0.2).toBeLessThan(DECIDE_CLAIM_MIN);

    const strong = pipelineWith((texts) => texts.map(() => axis(0)), (_p, option) => (option.startsWith('The client') ? tw(0.8, 0.05) : tw(0.3, 0.2)));
    const b = await strong.pipe.decide(hosting);
    expect(b.answers[0]!.answer).toBe('The client already has hosting.');

    const onlyClaims = pipelineWith((texts) => texts.map(() => axis(0)), () => tw(0.3, 0.2));
    const c = await onlyClaims.pipe.decide({ ...input, questions: [{ id: 'q-content', decision: 'content', question: 'Who writes?', options: ['The client writes and sends all text.', 'The client supplies all text before build.'] }] });
    expect(c.answers).toEqual([]);
    expect(c.abstained).toEqual(['q-content']);
  });
});
