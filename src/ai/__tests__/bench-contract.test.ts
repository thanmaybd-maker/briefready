import { describe, expect, it } from 'vitest';
import { BenchUnavailableError, benchSummary, runBenchmark, type BenchResult } from '../bench';

const RESULT: BenchResult = {
  harness: 'r3-device-check-1', build: 'test', settings: 'round3', profile: 'compact',
  device: { userAgent: 'test', deviceMemoryGb: 4, cores: 8, webgpu: false, online: true },
  download: { modelBytes: 115_800_000, runtimeBytes: 26_860_000, cachedModelBytes: 115_800_000, fromCache: false },
  timings: { coldLoadMs: 14_190, perModelLoadMs: { minilm: 2_000, deberta: 9_000 }, requestMs: [400, 410, 420] },
  memory: { jsHeapUsedMb: 212.4, jsHeapLimitMb: 4096 },
  outputHash: 'a'.repeat(64), ok: true, lastStep: 'done', startedAt: '2026-12-10T00:00:00Z', finishedAt: '2026-12-10T00:01:00Z',
};

describe('device check contract', () => {
  it('runBenchmark rejects with BenchUnavailableError until the measuring code lands', async () => {
    await expect(runBenchmark('round3')).rejects.toBeInstanceOf(BenchUnavailableError);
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
    const s = benchSummary({ ...RESULT, ok: false, lastStep: 'loading DeBERTa', error: 'Ran out of memory', memory: {} });
    expect(s).toContain('stopped at "loading DeBERTa": Ran out of memory');
    expect(s).toContain('not exposed by this browser');
  });
});
