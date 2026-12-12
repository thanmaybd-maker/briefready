// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ warmup: vi.fn(), dispose: vi.fn(), cloud: vi.fn() }));
vi.mock('../ai/localClient', () => ({ localClient: () => ({ warmup: mocks.warmup, dispose: mocks.dispose }) }));
vi.mock('../ai/cloud', () => ({ checkCloudReadiness: mocks.cloud }));
vi.mock('../ai/browserAi', () => ({ browserAiReady: async () => false }));

import { CLOUD_RETRY_MS, LOCAL_RETRY_MS, READINESS_DELAY_MS, useReadiness } from './useReadiness';

const good = { profile: 'warm', checks: [{ stage: 'router', state: 'ready' }, { stage: 'nli', state: 'ready' }, { stage: 'qa', state: 'ready' }] };

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('Worker', class {});
  mocks.warmup.mockReset();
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
