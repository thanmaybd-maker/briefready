// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ warmup: vi.fn(), cloud: vi.fn() }));
vi.mock('../ai/localClient', () => ({ localClient: () => ({ warmup: mocks.warmup }) }));
vi.mock('../ai/cloud', () => ({ checkCloudReadiness: mocks.cloud }));
vi.mock('../ai/browserAi', () => ({ browserAiReady: async () => false }));

import { CLOUD_RETRY_MS, LOCAL_RETRY_MS, READINESS_DELAY_MS, useReadiness } from './useReadiness';

const good = { profile: 'warm', checks: [{ stage: 'router', state: 'ready' }, { stage: 'nli', state: 'ready' }, { stage: 'qa', state: 'ready' }] };

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('Worker', class {});
  mocks.warmup.mockReset();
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
  it('retries the on-device models after a failed start and ends ready', async () => {
    mocks.warmup.mockRejectedValueOnce(new Error('download dropped')).mockResolvedValue(good);
    const { result } = renderHook(() => useReadiness());
    await flush(READINESS_DELAY_MS + 10);
    expect(result.current.local).toMatchObject({ state: 'failed', detail: 'download dropped', retrying: true });
    await flush(LOCAL_RETRY_MS[0]! + 10);
    expect(result.current.local.state).toBe('done');
    expect(mocks.warmup).toHaveBeenCalledTimes(2);
  });

  it('never shows an empty failure: a missing report is named', async () => {
    mocks.warmup.mockResolvedValue(null);
    const { result } = renderHook(() => useReadiness());
    await flush(READINESS_DELAY_MS + 10);
    expect(result.current.local).toMatchObject({ state: 'failed', detail: 'the self-test returned no report' });
  });

  it('asks the gateway again when a provider timed out', async () => {
    mocks.warmup.mockResolvedValue(good);
    mocks.cloud
      .mockResolvedValueOnce({ gateway: true, unverified: false, providers: [{ name: 'groq', state: 'timeout' }] })
      .mockResolvedValue({ gateway: true, unverified: false, providers: [{ name: 'groq', state: 'ready' }] });
    const { result } = renderHook(() => useReadiness());
    await flush(READINESS_DELAY_MS + 10);
    expect(result.current.cloud.retrying).toBe(true);
    await flush(CLOUD_RETRY_MS[0]! + 10);
    expect(result.current.cloud.result?.providers[0]!.state).toBe('ready');
    expect(result.current.cloud.retrying).toBe(false);
  });
});
