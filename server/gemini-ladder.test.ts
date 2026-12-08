import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EXTRA_HEDGE_MS, FALLBACK_MODEL, GEMINI_HEDGE_MS, callGemini, callOpenAiCompatible, checkProviders, forgetGeminiConfigs } from './gemini-core';

// How the gateway repairs a request Gemini rejected (HTTP 400). Live evidence on 8 Dec 2026: the floating
// fallback alias took 12.4 s to prove and timed out (15 s) on a page load, so the panel showed
// "Did not answer in time". These tests pin the repair order, the call bound and the pinned fallback model.

const reply = (value: unknown) => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(value) }] } }] });
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const apiError = (message: string) => json(400, { error: { code: 400, message, status: 'INVALID_ARGUMENT' } });

type Call = { url: string; body: { generationConfig: Record<string, unknown> } };
function fakeFetch(responses: Response[]) {
  const calls: Call[] = [];
  const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)) as Call['body'] });
    const next = responses.shift();
    if (!next) throw new Error('unexpected call');
    return next;
  }) as typeof fetch;
  return { fetcher, calls };
}

const input = { request: 'Build a site', question: 'When should it launch?', decision: 'deadline', currentValue: '' };
const opts = (fetcher: typeof fetch, model = 'gemini-3.5-flash-lite') => ({ apiKey: 'test-key', model, fetcher, signal: new AbortController().signal });
const ok = () => json(200, reply({ suggestions: ['Launch by 1 May.'] }));

beforeEach(() => forgetGeminiConfigs());

describe('Gemini 400 repairs', () => {
  it('a rejected thinking level is repaired first and the answer schema is kept', async () => {
    const { fetcher, calls } = fakeFetch([apiError("thinking_level 'minimal' is not supported for this model."), ok()]);
    await expect(callGemini(input, opts(fetcher))).resolves.toEqual({ suggestions: ['Launch by 1 May.'] });
    expect(calls).toHaveLength(2);
    expect(calls[1]!.body.generationConfig.responseJsonSchema).toBeDefined();
    expect(calls[1]!.body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'low' });
  });

  it('a model without thinking levels gets a thinking budget of 0, still with the schema', async () => {
    const { fetcher, calls } = fakeFetch([
      apiError('Invalid JSON payload received. Unknown name "thinkingLevel" at \'generation_config.thinking_config\'.'),
      apiError('Invalid JSON payload received. Unknown name "thinkingLevel" at \'generation_config.thinking_config\'.'),
      ok(),
    ]);
    await callGemini(input, opts(fetcher));
    expect(calls).toHaveLength(3);
    expect(calls[2]!.body.generationConfig.thinkingConfig).toEqual({ thinkingBudget: 0 });
    expect(calls[2]!.body.generationConfig.responseJsonSchema).toBeDefined();
  });

  it('a rejected schema is dropped and the thinking cap is kept', async () => {
    const { fetcher, calls } = fakeFetch([apiError('Invalid JSON payload received. Unknown name "responseJsonSchema" at \'generation_config\'.'), ok()]);
    await callGemini(input, opts(fetcher));
    expect(calls).toHaveLength(2);
    expect(calls[1]!.body.generationConfig.responseJsonSchema).toBeUndefined();
    expect(calls[1]!.body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'minimal' });
  });

  it('remembers what the model accepted, so the next request needs no repair', async () => {
    const first = fakeFetch([apiError("thinking_level 'minimal' is not supported for this model."), ok()]);
    await callGemini(input, opts(first.fetcher));
    const second = fakeFetch([ok()]);
    await callGemini(input, opts(second.fetcher));
    expect(second.calls).toHaveLength(1);
    expect(second.calls[0]!.body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'low' });
    expect(second.calls[0]!.body.generationConfig.responseJsonSchema).toBeDefined();
  });

  it('an unexplained 400 is never remembered: the next request starts from the full config again', async () => {
    const first = fakeFetch([json(400, {}), ok()]);
    await callGemini(input, opts(first.fetcher));
    expect(first.calls[1]!.body.generationConfig.responseJsonSchema).toBeUndefined();
    const second = fakeFetch([ok()]);
    await callGemini(input, opts(second.fetcher));
    expect(second.calls[0]!.body.generationConfig.responseJsonSchema).toBeDefined();
  });

  it('never makes more than five calls for one model when every reply is a 400', async () => {
    const thinking = () => apiError("thinking_level 'minimal' is not supported for this model.");
    const a = fakeFetch(Array.from({ length: 9 }, thinking));
    await expect(callGemini(input, opts(a.fetcher))).rejects.toMatchObject({ status: 502 });
    expect(a.calls.length).toBeLessThanOrEqual(5);
    const b = fakeFetch(Array.from({ length: 9 }, () => json(400, {})));
    await expect(callGemini(input, opts(b.fetcher))).rejects.toMatchObject({ status: 502 });
    expect(b.calls.length).toBeLessThanOrEqual(5);
  });

  it('still retries a 503 once after a repair', async () => {
    const { fetcher, calls } = fakeFetch([apiError("thinking_level 'minimal' is not supported for this model."), json(503, {}), ok()]);
    await expect(callGemini(input, opts(fetcher))).resolves.toEqual({ suggestions: ['Launch by 1 May.'] });
    expect(calls).toHaveLength(3);
    expect(calls[2]!.body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'low' });
  });
});

describe('Gemini fallback model', () => {
  it('is a pinned, documented stable model, not a floating "-latest" alias', () => {
    expect(FALLBACK_MODEL).toBe('gemini-3.1-flash-lite');
    expect(FALLBACK_MODEL).not.toMatch(/latest|preview|exp/i);
  });

  it('gets the fast thinking cap a Flash-Lite model supports', async () => {
    const { fetcher, calls } = fakeFetch([ok()]);
    await callGemini(input, opts(fetcher, FALLBACK_MODEL));
    expect(calls[0]!.url).toContain(`/models/${FALLBACK_MODEL}:generateContent`);
    expect(calls[0]!.body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'minimal' });
  });
});

describe('hedged provider calls (live: Gemini answered in 0.9 s, then missed 15 s on the next load)', () => {
  /** First call hangs until aborted; every later call answers with `later()`. */
  function stallThenAnswer(later: () => Response) {
    const signals: AbortSignal[] = [];
    const fetcher = (async (_url: string | URL | Request, init?: RequestInit) => {
      const signal = init!.signal!;
      signals.push(signal);
      if (signals.length === 1) {
        return new Promise<Response>((_, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true }));
      }
      return later();
    }) as typeof fetch;
    return { fetcher, signals };
  }

  it('a stalled Gemini call is answered by its copy after GEMINI_HEDGE_MS, and the stalled one is cancelled', async () => {
    vi.useFakeTimers();
    try {
      const { fetcher, signals } = stallThenAnswer(ok);
      const pending = callGemini(input, opts(fetcher));
      await vi.advanceTimersByTimeAsync(GEMINI_HEDGE_MS);
      await expect(pending).resolves.toEqual({ suggestions: ['Launch by 1 May.'] });
      expect(signals).toHaveLength(2);
      expect(signals[0]!.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('the readiness check proves a Gemini that stalls once, instead of reporting a timeout', async () => {
    vi.useFakeTimers();
    try {
      const { fetcher } = stallThenAnswer(() => json(200, reply({ answers: [{ id: 'q-deadline', answer: 'Go live by 15 January 2027.' }] })));
      const pending = checkProviders({ gemini: { apiKey: 'k', model: 'gemini-3.5-flash-lite' }, extras: [], fetcher });
      await vi.advanceTimersByTimeAsync(GEMINI_HEDGE_MS + 1_000);
      const checks = await pending;
      const gemini = checks.find((c) => c.name === 'gemini')!;
      expect(gemini.state).toBe('ready');
    } finally {
      vi.useRealTimers();
    }
  });

  it('a stalled OpenRouter pick is beaten by its copy', async () => {
    vi.useFakeTimers();
    try {
      const answer = () => json(200, { choices: [{ message: { content: JSON.stringify({ suggestions: ['From the copy.'] }) } }] });
      const { fetcher, signals } = stallThenAnswer(answer);
      const provider = { name: 'openrouter', url: 'https://openrouter.ai/api/v1/chat/completions', apiKey: 'k', model: 'openrouter/free' };
      const pending = callOpenAiCompatible(input, provider, fetcher, new AbortController().signal);
      await vi.advanceTimersByTimeAsync(EXTRA_HEDGE_MS);
      await expect(pending).resolves.toEqual({ suggestions: ['From the copy.'] });
      expect(signals[0]!.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
