import { describe, expect, it, vi } from 'vitest';
import { analyze } from '../../engine/index';
import type { Review } from '../../engine/types';
import { BENCH_REQUESTS, BenchUnavailableError, benchSummary, runBenchmark, type BenchClient, type BenchDeps, type BenchResult } from '../bench';
import type { LocalReadiness, NeuralProgressEvent } from '../types';

const RESULT: BenchResult = {
  harness: 'r3-device-check-1', build: 'test', settings: 'round3', profile: 'compact', threads: 1,
  device: { userAgent: 'test', deviceMemoryGb: 4, cores: 8, webgpu: false, online: true, crossOriginIsolated: false },
  download: { modelBytes: 115_800_000, runtimeBytes: 26_860_000, cachedModelBytes: 115_800_000, fromCache: false },
  timings: { coldLoadMs: 14_190, perModelLoadMs: { minilm: 2_000, deberta: 9_000 }, requestMs: [400, 410, 420] },
  memory: { jsHeapUsedMb: 212.4, jsHeapLimitMb: 4096 },
  outputHash: 'a'.repeat(64), ok: true, lastStep: 'done', startedAt: '2026-12-10T00:00:00Z', finishedAt: '2026-12-10T00:01:00Z',
};

const NOW = new Date('2026-12-10T12:00:00+05:30');

/** A fake client: warm-up reports per-model times and download progress; enhance returns the review unchanged. */
function fakeClient(opts: { failModel?: string; throwOnWarmup?: string; progressBytes?: number } = {}): BenchClient & { disposed: boolean; listeners: Set<(ev: NeuralProgressEvent) => void> } {
  const listeners = new Set<(ev: NeuralProgressEvent) => void>();
  const c = {
    disposed: false,
    listeners,
    onProgress(l: (ev: NeuralProgressEvent) => void) { listeners.add(l); return () => listeners.delete(l); },
    async warmup(): Promise<LocalReadiness | null> {
      if (opts.throwOnWarmup) throw new Error(opts.throwOnWarmup);
      if (opts.progressBytes) for (const l of listeners) l({ stage: 'router', modelId: 'minilm', status: 'dl', file: 'model.onnx', loadedBytes: opts.progressBytes, totalBytes: opts.progressBytes });
      return { profile: 'compact', totalMs: 3000, checks: [
        { stage: 'router', model: 'MiniLM', state: 'ready', ms: 1000.4 },
        { stage: 'nli', model: 'DeBERTa-v3', state: opts.failModel === 'DeBERTa-v3' ? 'failed' : 'ready', ms: 2000, ...(opts.failModel ? { detail: 'boom' } : {}) },
      ] };
    },
    async enhance(review: Review) { return { review }; },
    dispose() { c.disposed = true; },
  };
  return c;
}

function deps(over: Partial<BenchDeps> & { cache?: number[]; client?: BenchClient } = {}): BenchDeps {
  const sizes = [...(over.cache ?? [0, 115_800_000])];
  let t = 0;
  return {
    build: 'test',
    available: () => true,
    profileFor: () => 'compact',
    threadsFor: () => 1,
    createClient: () => over.client ?? fakeClient(),
    analyze: (text) => analyze(text, { now: NOW }),
    now: () => (t += 500),
    clearModelCache: vi.fn(async () => {}),
    cacheBytes: async () => ({ models: sizes.length > 1 ? sizes.shift()! : sizes[0] ?? null, runtime: 0 }),
    device: () => ({ userAgent: 'test', cores: 8, webgpu: false, online: true }),
    heap: () => ({ jsHeapUsedMb: 100 }),
    sha256: async (text) => `h${text.length}`,
    ...over,
  };
}

describe('device check', () => {
  it('overlaps model loading only on the Round 3 compact path, even with one thread', async () => {
    const createClient = vi.fn(() => fakeClient());
    const d = deps({ createClient });
    await runBenchmark('round2', {}, d);
    await runBenchmark('round3', {}, d);
    await runBenchmark('round3', {}, { ...d, profileFor: () => 'warm' });
    expect(createClient.mock.calls).toEqual([
      ['compact', 1, false],
      ['compact', 1, true],
      ['warm', 1, false],
    ]);
  });

  it('counts only live model files when old cache generations still contribute to storage usage', async () => {
    const { browserBenchDeps } = await import('../bench');
    const match = async (key: string) => key === 'router'
      ? new Response(new Uint8Array(120))
      : new Response(null, { headers: { 'content-length': '250' } });
    vi.stubGlobal('caches', { has: async () => true, open: async () => ({ keys: async () => ['router', 'nli'], match }) });
    vi.stubGlobal('navigator', { storage: { estimate: async () => ({ usage: 9000, usageDetails: { caches: 7000 } }) } });
    try {
      expect(await browserBenchDeps().cacheBytes()).toEqual({ models: 370, runtime: 0 });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('separates the WASM runtime and loader from model bytes across cold and warm runs', async () => {
    const { browserBenchDeps } = await import('../bench');
    const files = ['model.onnx', 'ort-wasm-simd.wasm', 'ort-wasm-simd.mjs'].map(name => new Request('https://local.test/' + name));
    const cache = { keys: async () => files, match: async () => new Response(new Uint8Array(100)) };
    const has = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    vi.stubGlobal('caches', { has, open: async () => cache });
    try {
      const d = deps({ cacheBytes: browserBenchDeps().cacheBytes });
      const cold = await runBenchmark('round3', {}, d);
      expect(cold.download).toEqual({ modelBytes: 100, runtimeBytes: 200, cachedModelBytes: 100, fromCache: false });
      const warm = await runBenchmark('round3', {}, d);
      expect(warm.download).toEqual({ modelBytes: 0, runtimeBytes: 0, cachedModelBytes: 100, fromCache: true });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('a cold run measures the download from cache growth, load time, per-model times and three requests', async () => {
    const d = deps();
    const steps: string[] = [];
    const r = await runBenchmark('round3', { clearCache: true, onProgress: (s) => steps.push(s) }, d);
    expect(d.clearModelCache).toHaveBeenCalledTimes(1);
    expect(r.ok).toBe(true);
    expect(r.download).toEqual({ modelBytes: 115_800_000, runtimeBytes: 0, cachedModelBytes: 115_800_000, fromCache: false });
    expect(r.timings.coldLoadMs).toBeGreaterThan(0);
    expect(r.timings.warmLoadMs).toBeUndefined();
    expect(r.timings.perModelLoadMs).toEqual({ MiniLM: 1000, 'DeBERTa-v3': 2000 });
    expect(r.timings.requestMs).toHaveLength(BENCH_REQUESTS.length);
    expect(r.outputHash).not.toBe('');
    expect(steps[0]).toBe('Checking the model cache');
    expect(steps.at(-1)).toBe('Done');
  });
  it('a warm run (nothing new cached) reports warm load and fromCache', async () => {
    const r = await runBenchmark('round2', {}, deps({ cache: [115_800_000, 115_800_000] }));
    expect(r.download.fromCache).toBe(true);
    expect(r.download.modelBytes).toBe(0);
    expect(r.timings.warmLoadMs).toBeGreaterThan(0);
    expect(r.timings.coldLoadMs).toBeUndefined();
    expect(r.settings).toBe('round2');
  });
  it('falls back to download progress when the browser hides cached file sizes', async () => {
    const r = await runBenchmark('round3', {}, deps({ client: fakeClient({ progressBytes: 23_000_000 }), cacheBytes: async () => ({ models: null, runtime: 0 }) }));
    expect(r.download.modelBytes).toBe(23_000_000);
    expect(r.download.fromCache).toBe(false);
  });
  it('the output hash is the same for the same answers', async () => {
    const a = await runBenchmark('round3', {}, deps());
    const b = await runBenchmark('round3', {}, deps());
    expect(a.outputHash).toBe(b.outputHash);
  });
  it('a model that fails to load gives ok:false, names the model, and still disposes the client', async () => {
    const client = fakeClient({ failModel: 'DeBERTa-v3' });
    const r = await runBenchmark('round3', {}, deps({ client }));
    expect(r.ok).toBe(false);
    expect(r.error).toContain('DeBERTa-v3 failed to load: boom');
    expect(r.lastStep).toBe('Loading the on-device models');
    expect(r.outputHash).toBe('');
    expect(client.disposed).toBe(true);
    expect(client.listeners.size).toBe(0);
  });
  it('an out-of-memory error is reported in plain words', async () => {
    const r = await runBenchmark('round3', {}, deps({ client: fakeClient({ throwOnWarmup: 'RangeError: Array buffer allocation failed' }) }));
    expect(r.ok).toBe(false);
    expect(r.error).toBe('Ran out of memory while loading the on-device models');
  });
  it('stopping the run rejects with AbortError and disposes the client', async () => {
    const ctrl = new AbortController();
    const client = fakeClient();
    const d = deps({ client, analyze: (text) => { ctrl.abort(); return analyze(text, { now: NOW }); } });
    await expect(runBenchmark('round3', { signal: ctrl.signal }, d)).rejects.toMatchObject({ name: 'AbortError' });
    expect(client.disposed).toBe(true);
  });
  it.each(['warmup', 'enhance'] as const)('cancel releases the client even if %s never returns', async operation => {
    const ctrl = new AbortController();
    const client = fakeClient();
    let started!: () => void;
    const running = new Promise<void>(resolve => { started = resolve; });
    client[operation] = () => new Promise<never>(() => started());
    const outcome = runBenchmark('round3', { signal: ctrl.signal }, deps({ client }))
      .then(() => 'completed', (error: Error) => error.name);
    await running;
    ctrl.abort();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(client.disposed).toBe(true);
    expect(client.listeners.size).toBe(0);
    expect(await outcome).toBe('AbortError');
  });
  it('a browser without workers is told plainly', async () => {
    await expect(runBenchmark('round3', {}, deps({ available: () => false }))).rejects.toBeInstanceOf(BenchUnavailableError);
    await expect(runBenchmark('round3')).rejects.toBeInstanceOf(BenchUnavailableError); // Node test run: no Worker
  });
  it('benchSummary states every measurement in plain words', () => {
    const s = benchSummary(RESULT);
    expect(s).toContain('round3 settings, compact profile');
    expect(s).toContain('models 115.8 MB, runtime 26.9 MB');
    expect(s).toContain('cold 14.2 s, warm not measured');
    expect(s).toContain('410 ms average over 3');
    expect(s).toContain('212 MB JS heap');
  });
  it('benchSummary explains a stopped run and missing memory numbers', () => {
    const s = benchSummary({ ...RESULT, ok: false, lastStep: 'loading DeBERTa', error: 'Ran out of memory', memory: {}, outputHash: '' });
    expect(s).toContain('stopped at "loading DeBERTa": Ran out of memory');
    expect(s).toContain('not exposed by this browser');
    expect(s).toContain('Output hash: none');
  });
  it('the fixed requests analyse cleanly (grounded) so the hash compares real answers', () => {
    for (const text of BENCH_REQUESTS) expect(analyze(text, { now: NOW }).grounding.ok).toBe(true);
  });
});

describe('build stamp', () => {
  // A phone's Device Check JSON is evidence only if it names the exact build it ran on (user, 11 Dec:
  // "Test the exact finals build on both phones"). vite.config.ts stamps the commit at build time.
  it('names the commit the page was built from, and says when the tree had uncommitted changes', async () => {
    const { browserBenchDeps } = await import('../bench');
    expect(browserBenchDeps().build).toMatch(/^briefready-test@[0-9a-f]{12}(-dirty)?$/);
  });
});
