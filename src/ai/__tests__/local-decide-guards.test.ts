/**
 * Guards on the on-device "Let AI decide" choice (stand-in model outputs; the real models run in
 * local-decide.test.ts). A claim about the client ("The client already has hosting") or a new exclusion
 * ("No online shop…") is only picked when the client's words support it, and a point where the client's
 * words argue against every option is left to the rules instead of guessing.
 */
import { describe, expect, it, vi } from 'vitest';
import { analyze } from '../../engine';
import { NeuralEnsemblePipeline } from '../pipeline';
import type { LocalDecideQuestion, NliThreeWay } from '../types';

const tw = (entailment: number, contradiction: number): NliThreeWay => ({ entailment, contradiction, neutral: 1 - entailment - contradiction });

function pipelineWith(score: (option: string) => NliThreeWay) {
  const pipe = new NeuralEnsemblePipeline({ memoryProfile: 'compact' });
  const unit = () => { const v = new Float32Array(4); v[0] = 1; return v; };
  Object.assign(pipe as unknown as Record<string, unknown>, {
    router: { load: vi.fn(async () => undefined), embedTexts: vi.fn(async (texts: string[]) => texts.map(unit)), dispose: vi.fn() },
    nli: { load: vi.fn(async () => undefined), scorePairs: vi.fn(async (pairs: { premise: string; hypothesis: string }[]) => pairs.map((p) => score(p.hypothesis))), dispose: vi.fn() },
  });
  return pipe;
}

const review = analyze('Build a website for my bakery. Need it soon.');
const hosting: LocalDecideQuestion = { id: 'q-hosting', decision: 'hosting', question: 'Who sets up hosting?', candidates: ['The client already has hosting and a domain', 'Set up hosting and domain under the client’s account'] };
const exclusions: LocalDecideQuestion = { id: 'q-excl', decision: 'exclusions', question: 'Anything out of scope?', candidates: ['No online shop or checkout in phase one', 'Anything not listed in this brief is out of scope'] };

describe('NeuralEnsemblePipeline.decide guards', () => {
  it('passes over an unsupported claim about the client, even when it scores highest', async () => {
    const pipe = pipelineWith((o) => (o.startsWith('The client') ? tw(0.45, 0.2) : tw(0.3, 0.25)));
    const out = await pipe.decide(review, [hosting], '');
    expect(out.answers[0]!.answer).toBe('Set up hosting and domain under the client’s account');
  });

  it('picks the claim when the client’s words clearly support it', async () => {
    const pipe = pipelineWith((o) => (o.startsWith('The client') ? tw(0.85, 0.05) : tw(0.3, 0.25)));
    const out = await pipe.decide(review, [hosting], '');
    expect(out.answers[0]!.answer).toBe('The client already has hosting and a domain');
  });

  it('never adds an exclusion the client did not support', async () => {
    const pipe = pipelineWith((o) => (o.startsWith('No ') ? tw(0.5, 0.3) : tw(0.2, 0.3)));
    const out = await pipe.decide(review, [exclusions], '');
    expect(out.answers[0]!.answer).toBe('Anything not listed in this brief is out of scope');
  });

  it('leaves a point to the rules when the client’s words argue against every option', async () => {
    const pipe = pipelineWith(() => tw(0.05, 0.9));
    const out = await pipe.decide(review, [hosting, exclusions], '');
    expect(out.answers).toEqual([]);
    expect(out.modelsUsed).toEqual(['router', 'nli']);
  });
});
