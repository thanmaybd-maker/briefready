import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLOUD_CHECK_TIMEOUT_MS, checkCloudReadiness } from '../cloud';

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
    expect(result.providers.map((p) => p.state)).toEqual(['timeout', 'timeout', 'timeout']);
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

describe('checkCloudReadiness: the model that actually answered', () => {
  it('keeps a served model name the gateway reports, and drops one that is not a plain model id', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      available: true,
      checks: [
        { name: 'openrouter', model: 'openrouter/free', served: 'qwen/qwen3-coder:free', state: 'ready', ms: 4100 },
        { name: 'groq', model: 'openai/gpt-oss-120b', served: '<img src=x>', state: 'ready', ms: 500 },
      ],
    }), { status: 200 })));
    const result = await checkCloudReadiness('https://gateway.example/api/refine');
    expect(result.providers[0]).toEqual({ name: 'openrouter', model: 'openrouter/free', served: 'qwen/qwen3-coder:free', state: 'ready', ms: 4100 });
    expect(result.providers[1]).toEqual({ name: 'groq', model: 'openai/gpt-oss-120b', state: 'ready', ms: 500 });
  });
});
