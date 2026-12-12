import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLOUD_CHECK_TIMEOUT_MS, checkCloudReadiness, cloudAvailable, resetCloudAvailability } from '../cloud';

// The gateway answers a readiness check in at most about 30 s (two Gemini checks one after the other,
// 15 s each). If the Worker or the network hangs, the browser must still give up on its own, report
// "Did not answer in time" and let the panel's retry run, instead of showing "Checking" forever.

/** A fetch that never answers, but rejects like the real one when its signal aborts. */
function hangingFetch() {
  return vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_, reject) => {
    init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
  }));
}

afterEach(() => {
  resetCloudAvailability();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('checkCloudReadiness time limit', () => {
  it('gives up after its time limit and reports every provider as not answering in time', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', hangingFetch());
    const pending = checkCloudReadiness('https://gateway.example/api/refine', undefined, 1_000);
    await vi.advanceTimersByTimeAsync(1_000);
    const result = await pending;
    expect(result.gateway).toBe(true);
    expect(result.providers.map(p => p.name)).toEqual(['gemini', 'gemini-fallback', 'groq', 'openrouter', 'cloudflare']);
    expect(result.providers.every(p => p.state === 'timeout')).toBe(true);
  });

  it('waits longer than the slowest answer the gateway can give', () => {
    expect(CLOUD_CHECK_TIMEOUT_MS).toBeGreaterThanOrEqual(35_000);
    expect(CLOUD_CHECK_TIMEOUT_MS).toBeLessThanOrEqual(60_000);
  });

  it('a prompt answer is read normally and leaves no timer behind', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      available: true,
      checks: [{ name: 'gemini', model: 'gemini-3.5-flash-lite', state: 'ready', ms: 900 }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })));
    const result = await checkCloudReadiness('https://gateway.example/api/refine');
    expect(result.providers).toEqual([{ name: 'gemini', state: 'ready', model: 'gemini-3.5-flash-lite', ms: 900 }]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a caller that leaves (the page closes) cancels the check without calling it a timeout', async () => {
    vi.stubGlobal('fetch', hangingFetch());
    const controller = new AbortController();
    const pending = checkCloudReadiness('https://gateway.example/api/refine', controller.signal, 60_000);
    controller.abort();
    const result = await pending;
    expect(result.providers.every((p) => p.state === 'error')).toBe(true);
  });
});

describe('cloud discovery and recovery', () => {
  it('drops a stalled availability request and lets the next click try again', async () => {
    vi.useFakeTimers();
    const fetcher = hangingFetch();
    vi.stubGlobal('fetch', fetcher);
    const first = cloudAvailable('/gateway');
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(await first).toBe(false);
    fetcher.mockResolvedValueOnce(Response.json({ available: true }));
    expect(await cloudAvailable('/gateway')).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not carry a cached result across endpoints', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ available: true }))
      .mockResolvedValueOnce(Response.json({ available: false })));
    expect(await cloudAvailable('/first')).toBe(true);
    expect(await cloudAvailable('/second')).toBe(false);
  });

  it('treats malformed readiness rows as failures eligible for retry', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ checks: [{ name: 'gemini', state: 'great' }] })));
    const result = await checkCloudReadiness('/gateway');
    expect(result.providers.find(p => p.name === 'gemini')?.state).toBe('error');
  });
});

it('does not invent a second Gemini route on three-provider legacy gateways', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ available: true, providers: ['gemini', 'groq'] }));
  const result = await checkCloudReadiness('/old');
  expect(result.providers.map(row => row.name)).toEqual(['gemini', 'groq', 'openrouter']);
  expect(result.providers.some(row => row.state === 'ready')).toBe(false);
});

it('cancels a hung automatic cloud review even if the user stays on the page', async () => {
  vi.useFakeTimers();
  const fetcher = hangingFetch();
  vi.stubGlobal('fetch', fetcher);
  const { fetchAdditions } = await import('../cloud');
  const request = fetchAdditions('A music school website', '', new AbortController().signal, '/gateway').catch(error => error);
  await vi.advanceTimersByTimeAsync(35_000);
  expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  expect(await request).toBeInstanceOf(Error);
});
