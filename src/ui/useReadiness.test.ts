// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ warmup: vi.fn(), dispose: vi.fn(), cloud: vi.fn(), onProgress: vi.fn() }));
vi.mock('../ai/localClient', async importOriginal => ({
  ...await importOriginal<typeof import('../ai/localClient')>(), localClient: () => mocks,
}));
vi.mock('../ai/cloud', () => ({ checkCloudReadiness: mocks.cloud }));
vi.mock('../ai/browserAi', () => ({ browserAiReady: async () => false }));

import { CLOUD_RETRY_MS, LOCAL_RETRY_MS, READINESS_DELAY_MS, useReadiness } from './useReadiness';

const good = { profile: 'warm', checks: [{ stage: 'router', state: 'ready' }, { stage: 'nli', state: 'ready' }, { stage: 'qa', state: 'ready' }] };

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('Worker', class {});
  mocks.warmup.mockReset();
  mocks.onProgress.mockReset();
  mocks.dispose.mockReset();
  mocks.cloud.mockReset().mockResolvedValue({ gateway: true, unverified: false, providers: [{ name: 'gemini', state: 'ready' }] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const flush = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

describe('readiness on entry keeps trying until everything is ready', () => {
  it('refresh during entry also settles Chrome and unavailable worker checks', async () => {
    vi.stubGlobal('Worker', undefined);
    const { result } = renderHook(() => useReadiness());
    await act(async () => result.current.refresh?.());
    await flush(READINESS_DELAY_MS + 10);
    expect(result.current.local.state).toBe('off');
    expect(result.current.chrome).toBe(false);
    expect(mocks.cloud).toHaveBeenCalledOnce();
  });

  it('clears the failed worker before the retry delay so an intervening review can reuse a replacement', async () => {
    mocks.warmup.mockRejectedValueOnce(new Error('Cannot load')).mockResolvedValue(good);
    renderHook(() => useReadiness());
    await flush(READINESS_DELAY_MS + 10);
    expect(mocks.dispose).toHaveBeenCalledOnce();
    mocks.dispose.mockClear();
    await flush(LOCAL_RETRY_MS[0]! + 10);
    expect(mocks.dispose).not.toHaveBeenCalled();
  });

  it('requires proof for all three models and restarts after losing a proven worker', async () => {
    mocks.warmup.mockResolvedValueOnce({ ...good, checks: good.checks.slice(0, 2) }).mockResolvedValue(good);
    const { result } = renderHook(() => useReadiness());
    await flush(READINESS_DELAY_MS + 10);
    expect(result.current.local.state).toBe('failed');
    await flush(LOCAL_RETRY_MS[0]! + 10);
    expect(result.current.local.state).toBe('done');
    act(() => { mocks.onProgress.mock.lastCall?.[0]({ stage: 'error', status: 'Worker crashed' }); });
    expect(result.current.local).toMatchObject({ state: 'failed', report: null, retrying: true });
    await flush(LOCAL_RETRY_MS[0]! + 10);
    expect(result.current.local.state).toBe('done');
  });

  it('ignores late failures from a previous check when the user refreshes', async () => {
    let rejectOld!: (reason: Error) => void;
    let resolveOld!: (value: unknown) => void;
    mocks.warmup.mockReturnValueOnce(new Promise((_, reject) => { rejectOld = reject; })).mockResolvedValue(good);
    mocks.cloud.mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve; }));
    const { result } = renderHook(() => useReadiness());
    await flush(READINESS_DELAY_MS + 10);
    await act(async () => result.current.refresh?.());
    await act(async () => {
      rejectOld(new Error('dropped'));
      resolveOld({ gateway: true, providers: [{ name: 'gemini', state: 'timeout' }] });
    });
    expect(result.current.local.state).toBe('done');
    expect(result.current.cloud.result?.providers[0]?.state).toBe('ready');
    await flush(15_000);
    expect(mocks.warmup).toHaveBeenCalledTimes(2);
    expect(mocks.cloud).toHaveBeenCalledTimes(2);
  });

  it('retries the on-device models after a failed start, disposes wedged worker, and ends ready', async () => {
    mocks.warmup.mockRejectedValueOnce(new Error('download dropped')).mockResolvedValue(good);
    const { result } = renderHook(() => useReadiness());
    await flush(READINESS_DELAY_MS + 10);
    expect(result.current.local).toMatchObject({ state: 'failed', detail: 'download dropped', retrying: true, retryingNow: false });
    expect(typeof result.current.local.nextRetryAt).toBe('number');
    await flush(LOCAL_RETRY_MS[0]! + 10);
    expect(result.current.local.state).toBe('done');
    expect(result.current.local.retryingNow).toBe(false);
    expect(result.current.local.nextRetryAt).toBeNull();
    expect(mocks.dispose).toHaveBeenCalledTimes(1);
    expect(mocks.warmup).toHaveBeenCalledTimes(2);
  });

  it('never shows an empty failure: a missing report is named', async () => {
    mocks.warmup.mockResolvedValue(null);
    const { result } = renderHook(() => useReadiness());
    await flush(READINESS_DELAY_MS + 10);
    expect(result.current.local).toMatchObject({ state: 'failed', detail: 'the self-test returned no report' });
  });

  it('replaces stale provider proof after a network outage and retries until the gateway answers again', async () => {
    const names = ['gemini', 'groq', 'openrouter'];
    const response = (state: string) => ({
      gateway: true, unverified: false, providers: names.map(name => ({ name, state })),
    });
    mocks.warmup.mockResolvedValue(good);
    mocks.cloud.mockResolvedValueOnce(response('ready')).mockResolvedValueOnce(response('error')).mockResolvedValue(response('ready'));
    const { result } = renderHook(() => useReadiness());
    await flush(READINESS_DELAY_MS + 10);
    expect(result.current.cloud.result?.providers.every(p => p.state === 'ready')).toBe(true);
    await act(async () => result.current.refresh?.());
    expect(result.current.cloud.result?.providers.every(p => p.state === 'error')).toBe(true);
    expect(result.current.cloud.retrying).toBe(true);
    await flush(CLOUD_RETRY_MS[0]! + 10);
    expect(mocks.cloud).toHaveBeenCalledTimes(3);
    expect(result.current.cloud.result?.providers.every(p => p.state === 'ready')).toBe(true);
    expect(result.current.cloud.retrying).toBe(false);
  });

  it('asks the gateway again when a provider timed out, or unrouted model (404), keeping prior ready rows across transient 429', async () => {
    mocks.warmup.mockResolvedValue(good);
    mocks.cloud
      .mockResolvedValueOnce({
        gateway: true,
        unverified: false,
        providers: [{ name: 'gemini', state: 'ready' }, { name: 'openrouter', state: 'model' }],
      })
      .mockResolvedValueOnce({ gateway: true, unverified: false, rateLimited: true, providers: [] })
      .mockResolvedValue({
        gateway: true,
        unverified: false,
        providers: [{ name: 'gemini', state: 'ready' }, { name: 'openrouter', state: 'ready' }],
      });
    const { result } = renderHook(() => useReadiness());
    await flush(READINESS_DELAY_MS + 10);
    expect(result.current.cloud.retrying).toBe(true);
    await flush(CLOUD_RETRY_MS[0]! + 10);
    // Rate-limited attempt preserves prior proven Gemini row without wiping to Unreachable.
    expect(result.current.cloud.result?.providers[0]!.state).toBe('ready');
    expect(result.current.cloud.retrying).toBe(true);
    await flush(15_010);
    expect(result.current.cloud.result?.providers.find((p) => p.name === 'openrouter')?.state).toBe('ready');
    expect(result.current.cloud.retrying).toBe(false);
  });

  it('never fabricates fake Quota busy rows on cold 429 and recovers cleanly on retry', async () => {
    mocks.warmup.mockResolvedValue(good);
    mocks.cloud
      .mockResolvedValueOnce({ gateway: true, unverified: false, rateLimited: true, providers: [] })
      .mockResolvedValue({
        gateway: true,
        unverified: false,
        providers: [
          { name: 'gemini', model: 'gemini-3.5-flash-lite', state: 'ready' },
          { name: 'groq', model: 'openai/gpt-oss-120b', state: 'ready' },
          { name: 'openrouter', model: 'openrouter/free', state: 'ready' },
        ],
      });
    const { result } = renderHook(() => useReadiness());
    await flush(READINESS_DELAY_MS + 10);
    expect(result.current.cloud.result?.rateLimited).toBe(true);
    expect(result.current.cloud.result?.providers).toEqual([]);
    expect(result.current.cloud.retrying).toBe(true);
    await flush(15_010);
    expect(result.current.cloud.result?.providers).toHaveLength(3);
    expect(result.current.cloud.result?.providers.every((p) => p.state === 'ready')).toBe(true);
    expect(result.current.cloud.retrying).toBe(false);
  });
});
