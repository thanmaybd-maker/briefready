/**
 * Threads (12 Dec, inside the Round 3 window, Improvement 3 on phones). ONNX Runtime Web runs on several threads only
 * when the page is cross-origin isolated (COOP and COEP headers). The Round 2 site on GitHub Pages cannot send those
 * headers, so it ran every model on one thread; the Round 3 site sends them. The Device check's Round 2 settings
 * therefore run on one thread, its Round 3 settings on what the page allows, and the result records both, so a phone
 * shows the difference on the same build.
 */
import { describe, expect, it, vi } from 'vitest';
import { analyze } from '../../engine/index';
import { benchSummary, runBenchmark, type BenchClient, type BenchDeps } from '../bench';
import { onnxThreads } from '../threads';

const NOW = new Date('2026-12-12T09:00:00+05:30');

function client(): BenchClient {
  return {
    onProgress: () => () => {},
    async warmup() {
      return { profile: 'compact', totalMs: 10, checks: [{ stage: 'router', model: 'MiniLM', state: 'ready', ms: 5 }] };
    },
    async enhance(review) { return { review }; },
    dispose() {},
  };
}

function deps(isolated: boolean, cores = 8): BenchDeps & { created: number[] } {
  const created: number[] = [];
  let t = 0;
  return {
    created,
    build: 'test',
    available: () => true,
    profileFor: () => 'compact',
    threadsFor: (settings) => (settings === 'round2' ? 1 : onnxThreads(isolated, cores)),
    createClient: (_profile, threads) => { created.push(threads); return client(); },
    analyze: (text) => analyze(text, { now: NOW }),
    now: () => (t += 100),
    clearModelCache: vi.fn(async () => {}),
    cacheBytes: async () => ({ models: 0, runtime: 0 }),
    device: () => ({ userAgent: 'test', cores, webgpu: false, online: true, crossOriginIsolated: isolated }),
    heap: () => ({}),
    sha256: async (text) => `h${text.length}`,
  };
}

describe('threads', () => {
  it('uses up to four threads only on a cross-origin isolated page', () => {
    expect(onnxThreads(false, 8)).toBe(1);
    expect(onnxThreads(true, 8)).toBe(4);
    expect(onnxThreads(true, 2)).toBe(2);
    expect(onnxThreads(true, 1)).toBe(1);
    expect(onnxThreads(true, Number.NaN)).toBe(1);
  });

  it('Round 2 settings run the models on one thread, as the Round 2 site could', async () => {
    const d = deps(true);
    const r = await runBenchmark('round2', {}, d);
    expect(d.created).toEqual([1]);
    expect(r.threads).toBe(1);
  });

  it('Round 3 settings use the threads the page allows', async () => {
    const d = deps(true);
    const r = await runBenchmark('round3', {}, d);
    expect(d.created).toEqual([4]);
    expect(r.threads).toBe(4);
    expect(r.device.crossOriginIsolated).toBe(true);
  });

  it('without isolation Round 3 also runs on one thread, and the result says why', async () => {
    const r = await runBenchmark('round3', {}, deps(false));
    expect(r.threads).toBe(1);
    expect(r.device.crossOriginIsolated).toBe(false);
  });

  it('the summary names the thread count and isolation', async () => {
    const text = benchSummary(await runBenchmark('round3', {}, deps(true)));
    expect(text).toMatch(/4 threads/);
    expect(text).toMatch(/cross-origin isolated yes/);
  });
});
