/**
 * The on-device self-test that the readiness panel shows: each of the three models (topic router, wording
 * NLI, answer QA) gets its own line, a failure is named, and the models that work still report. The model
 * loaders and the sample run are stand-ins here; gates/engine5/local-selftest*.mjs prove the same paths
 * with the real models.
 */
import { describe, expect, it, vi } from 'vitest';
import { NeuralEnsemblePipeline } from '../pipeline';
import type { Review } from '../../engine/types';

const canary = { request: 'Build a modern website quickly for a small bakery. No online shop.', findings: [], clauses: [] } as unknown as Review;

interface FakeStage { load: ReturnType<typeof vi.fn>; run: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn> }
const stage = (fails?: string): FakeStage => ({
  load: vi.fn(async () => { if (fails) throw new Error(fails); }),
  run: vi.fn(async () => ({ diagnostics: [{ bestLogit: 2.1, nullLogit: -1 }] })),
  dispose: vi.fn(async () => {}),
});
const goodRun = (over: Partial<{ ranked: boolean; probs: number[]; answered: boolean }> = {}) => {
  const [e, n, c] = over.probs ?? [0.7, 0.2, 0.1];
  return {
    bundle: { timingsMs: { router: 12, nli: 34, qa: 56 } },
    diagnostics: { clauses: [{ top2Decisions: over.ranked === false ? [] : ['deliverable', 'features'] }] },
    clauseScores: [{ threeWay: { deliverable: { entailment: e, neutral: n, contradiction: c } } }],
    qaDiagnostics: over.answered === false ? [] : [{ bestLogit: 1.5, nullLogit: -0.5 }],
  };
};

function pipeline(profile: 'warm' | 'compact', stages: { router: FakeStage; nli: FakeStage; qa: FakeStage }, run = goodRun()) {
  const pipe = new NeuralEnsemblePipeline({ memoryProfile: profile });
  Object.assign(pipe as unknown as Record<string, unknown>, stages);
  const enhance = vi.spyOn(pipe, 'enhance').mockResolvedValue(run as never);
  return { pipe, enhance };
}
const lines = (r: { checks: { stage: string; state: string; detail?: string }[] }) => r.checks.map((c) => `${c.stage}:${c.state}`);

describe('on-device self-test: three models, each reported on its own line', () => {
  it('warm profile: all three load and work on the sample', async () => {
    const { pipe } = pipeline('warm', { router: stage(), nli: stage(), qa: stage() });
    const r = await pipe.selfTest(canary);
    expect(lines(r)).toEqual(['router:ready', 'nli:ready', 'qa:ready']);
    expect(r.profile).toBe('warm');
  });

  it('QA fails to load: it is named with the reason, and the other two are still proved on the sample', async () => {
    const { pipe, enhance } = pipeline('warm', { router: stage(), nli: stage(), qa: stage('download dropped') });
    const r = await pipe.selfTest(canary);
    expect(lines(r)).toEqual(['router:ready', 'nli:ready', 'qa:failed']);
    expect(r.checks[2]!.detail).toBe('download dropped');
    expect(enhance).toHaveBeenCalledTimes(1);
    expect(r.profile).toBe('warm'); // the temporary compact run does not stick
  });

  it('NLI loads but returns broken probabilities: NLI fails, the router still reports ready', async () => {
    const { pipe } = pipeline('warm', { router: stage(), nli: stage(), qa: stage() }, goodRun({ probs: [0.9, 0.9, 0.9] }));
    const r = await pipe.selfTest(canary);
    expect(lines(r)).toEqual(['router:ready', 'nli:failed', 'qa:ready']);
    expect(r.checks[1]!.detail).toMatch(/no valid probabilities/);
  });

  it('starts both phone loaders before the first settles and delays QA until both finish', async () => {
    const router = stage();
    const nli = stage();
    const qa = stage();
    let release!: () => void;
    router.load.mockReturnValueOnce(new Promise<void>((resolve) => { release = resolve; }));
    const { pipe } = pipeline('compact', { router, nli, qa });
    const pending = pipe.selfTest(canary);
    const started = nli.load.mock.calls.length;
    expect(qa.load).not.toHaveBeenCalled();
    release();
    const report = await pending;
    expect(started).toBe(1);
    expect(lines(report)).toEqual(['router:ready', 'nli:ready', 'qa:verified-unloaded']);
  });

  it('keeps the sequential baseline and reports a failed compact model independently', async () => {
    const nli = stage('network interrupted');
    const { pipe } = pipeline('compact', { router: stage(), nli, qa: stage() });
    const pending = pipe.selfTest(canary, undefined, false);
    expect(nli.load).not.toHaveBeenCalled();
    const report = await pending;
    expect(lines(report)).toEqual(['router:failed', 'nli:failed', 'qa:verified-unloaded']);
    expect(report.checks[1]?.detail).toBe('network interrupted');
  });

  it('phone profile: QA is proved on the sample, then released to save memory', async () => {
    const qa = stage();
    const { pipe } = pipeline('compact', { router: stage(), nli: stage(), qa });
    const r = await pipe.selfTest(canary);
    expect(lines(r)).toEqual(['router:ready', 'nli:ready', 'qa:verified-unloaded']);
    expect(qa.dispose).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid phone QA logits and out-of-range NLI probabilities, releasing QA even on failure', async () => {
    const qa = stage();
    qa.run.mockResolvedValueOnce({ diagnostics: [{ bestLogit: 1, nullLogit: NaN }] });
    const { pipe } = pipeline('compact', { router: stage(), nli: stage(), qa }, goodRun({ probs: [1.1, -0.1, 0] }));
    const report = await pipe.selfTest(canary);
    expect(lines(report)).toEqual(['router:ready', 'nli:failed', 'qa:failed']);
    expect(qa.dispose).toHaveBeenCalledOnce();
  });

  it('the router fails to load: every model still gets a line, so none silently vanishes from the panel', async () => {
    const { pipe } = pipeline('warm', { router: stage('router file missing'), nli: stage(), qa: stage() });
    const r = await pipe.selfTest(canary);
    expect(r.checks.map((c) => c.stage)).toEqual(['router', 'nli', 'qa']);
    expect(r.checks[0]).toMatchObject({ state: 'failed', detail: 'router file missing' });
    expect(r.checks[1]!.detail).toBe('Loaded, but not checked: it needs the topic model, which did not load.');
    expect(r.checks[2]!.detail).toBe('Loaded, but not checked: it needs the topic model, which did not load.');
  });

  it('the wording model fails to load: the router keeps its line too', async () => {
    const { pipe, enhance } = pipeline('warm', { router: stage(), nli: stage('nli file missing'), qa: stage() });
    const r = await pipe.selfTest(canary);
    expect(lines(r)).toEqual(['router:failed', 'nli:failed', 'qa:failed']);
    expect(r.checks[1]!.detail).toBe('nli file missing');
    expect(r.checks[0]!.detail).toMatch(/needs the wording model/);
    expect(enhance).not.toHaveBeenCalled();
  });
});
