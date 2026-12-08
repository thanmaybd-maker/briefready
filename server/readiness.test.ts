import { describe, expect, it } from 'vitest';
import { CANARY_INPUT, ReadinessCache, callAi, checkProviders, extraProviders, FALLBACK_MODEL, type ProviderCheck } from './gemini-core';

const answer = JSON.stringify({ answers: [{ id: 'q-deadline', answer: 'Launch within two to three weeks of design approval; exact date to be confirmed with the client.' }] });
const geminiOk = () => new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: answer }] } }] }), { status: 200 });
const openAiOk = () => new Response(JSON.stringify({ choices: [{ message: { content: answer } }] }), { status: 200 });
const status = (code: number) => new Response('{}', { status: code });

const KEYS = { gemini: 'gem-SECRET-1', groq: 'gsk_SECRET_2', or: 'sk-or-SECRET-3' };
const extras = extraProviders({ GROQ_API_KEY: KEYS.groq, OPENROUTER_API_KEY: KEYS.or });
const gemini = { apiKey: KEYS.gemini, model: 'gemini-3.5-flash-lite' };

/** Routes each call by provider, records what was sent, and answers from a script. */
function router(script: Record<string, () => Response | Promise<Response>>) {
  const sent: { provider: string; body: string }[] = [];
  const fetcher = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    const body = String(init?.body ?? '');
    const provider = u.includes('generativelanguage') ? (u.includes(FALLBACK_MODEL) ? 'gemini-fallback' : 'gemini') : u.includes('groq') ? 'groq' : 'openrouter';
    sent.push({ provider, body });
    const reply = script[provider];
    if (!reply) throw new Error(`unscripted ${provider}`);
    return reply();
  }) as typeof fetch;
  return { fetcher, sent };
}
const states = (checks: ProviderCheck[]) => Object.fromEntries(checks.map((c) => [c.name, c.state]));

describe('readiness checks really call every provider', () => {
  it('reports each configured provider as ready only after a valid answer through the real parser', async () => {
    const { fetcher, sent } = router({ gemini: geminiOk, 'gemini-fallback': geminiOk, groq: openAiOk, openrouter: openAiOk });
    const checks = await checkProviders({ gemini, extras, fetcher });
    expect(states(checks)).toEqual({ gemini: 'ready', 'gemini-fallback': 'ready', groq: 'ready', openrouter: 'ready' });
    expect(sent.map((s) => s.provider).sort()).toEqual(['gemini', 'gemini-fallback', 'groq', 'openrouter']);
  });

  it('tells a bad key, a busy quota, a missing model, bad output and a hang apart', async () => {
    const { fetcher } = router({
      gemini: () => status(401),
      'gemini-fallback': () => status(404),
      groq: () => status(429),
      openrouter: () => new Promise<Response>(() => undefined),
    });
    const checks = await checkProviders({ gemini, extras, fetcher, perProviderMs: 50 });
    expect(states(checks)).toEqual({ gemini: 'auth', 'gemini-fallback': 'model', groq: 'quota', openrouter: 'timeout' });
    const garbled = router({ gemini: () => new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'not json' }] } }] }), { status: 200 }), 'gemini-fallback': geminiOk });
    expect(states(await checkProviders({ gemini, extras: [], fetcher: garbled.fetcher })).gemini).toBe('bad-output');
  });

  it('names the model OpenRouter actually used for openrouter/free, and nothing extra when the model is fixed', async () => {
    const served = (model: string) => () => new Response(JSON.stringify({ model, choices: [{ message: { content: answer } }] }), { status: 200 });
    const { fetcher } = router({ gemini: geminiOk, 'gemini-fallback': geminiOk, groq: served('openai/gpt-oss-120b'), openrouter: served('meta-llama/llama-3.3-70b-instruct:free') });
    const checks = await checkProviders({ gemini, extras, fetcher });
    const by = Object.fromEntries(checks.map((c) => [c.name, c]));
    expect(by.openrouter).toMatchObject({ state: 'ready', model: 'openrouter/free', served: 'meta-llama/llama-3.3-70b-instruct:free' });
    expect(by.groq).toMatchObject({ state: 'ready', model: 'openai/gpt-oss-120b' });
    expect(by.groq!.served).toBeUndefined();
    // A model name that is not a plain model id is never passed on.
    const odd = await checkProviders({ extras, fetcher: router({ groq: openAiOk, openrouter: served('<script>x</script>') }).fetcher });
    expect(odd.find((c) => c.name === 'openrouter')!.served).toBeUndefined();
  });

  it('names providers without keys as not configured, and never returns a key', async () => {
    const { fetcher } = router({ gemini: geminiOk, 'gemini-fallback': geminiOk });
    const checks = await checkProviders({ gemini, extras: [], fetcher });
    expect(states(checks)).toEqual({ gemini: 'ready', 'gemini-fallback': 'ready', groq: 'not-configured', openrouter: 'not-configured' });
    const none = await checkProviders({ extras: [], fetcher });
    expect(states(none)).toEqual({ gemini: 'not-configured', groq: 'not-configured', openrouter: 'not-configured' });
    const all = await checkProviders({ gemini, extras, fetcher: router({ gemini: geminiOk, 'gemini-fallback': geminiOk, groq: openAiOk, openrouter: openAiOk }).fetcher });
    const out = JSON.stringify(all);
    for (const k of Object.values(KEYS)) expect(out).not.toContain(k);
  });

  it('sends only BriefReady\'s own synthetic sample, never anything else', async () => {
    const { fetcher, sent } = router({ gemini: geminiOk, 'gemini-fallback': geminiOk, groq: openAiOk, openrouter: openAiOk });
    await checkProviders({ gemini, extras, fetcher });
    for (const s of sent) {
      expect(s.body).toContain(CANARY_INPUT.request.replace(/"/g, '\\"'));
    }
    expect(CANARY_INPUT.request).toBe('Build a modern website quickly for a small bakery. No online shop.');
  });

  it('a cached check does not call the providers again inside the window', async () => {
    const cache = new ReadinessCache(60_000);
    let runs = 0;
    const run = async () => { runs++; return [{ name: 'gemini', state: 'ready' as const }]; };
    const a = await cache.get(1_000, run);
    const b = await cache.get(30_000, run);
    const c = await cache.get(70_000, run);
    expect([a.cached, b.cached, c.cached]).toEqual([false, true, false]);
    expect(runs).toBe(2);
  });

  it('keeps a timeout or an unreachable provider only briefly, so the page retry gets a fresh answer', async () => {
    const cache = new ReadinessCache(60_000, 10_000);
    let runs = 0;
    const run = async () => { runs++; return [{ name: 'groq', state: runs === 1 ? 'timeout' as const : 'ready' as const }]; };
    await cache.get(1_000, run);
    const soon = await cache.get(5_000, run);
    const later = await cache.get(12_000, run);
    expect(soon.cached).toBe(true);
    expect(later.cached).toBe(false);
    expect(later.checks[0]!.state).toBe('ready');
  });
});

describe('when a provider fails, the next one answers', () => {
  it('Gemini down on both models: Groq answers the real request', async () => {
    const { fetcher } = router({ gemini: () => status(500), 'gemini-fallback': () => status(500), groq: openAiOk, openrouter: openAiOk });
    const r = await callAi(CANARY_INPUT, { gemini, extras, fetcher, signal: AbortSignal.timeout(5_000) });
    expect(r.provider).toBe('groq');
  });
  it('Gemini and Groq down: OpenRouter answers', async () => {
    const { fetcher } = router({ gemini: () => status(500), 'gemini-fallback': () => status(500), groq: () => status(503), openrouter: openAiOk });
    const r = await callAi(CANARY_INPUT, { gemini, extras, fetcher, signal: AbortSignal.timeout(5_000) });
    expect(r.provider).toBe('openrouter');
  });
  it('every provider down: the gateway fails cleanly so the browser falls back to its rules', async () => {
    const { fetcher } = router({ gemini: () => status(500), 'gemini-fallback': () => status(500), groq: () => status(500), openrouter: () => status(500) });
    await expect(callAi(CANARY_INPUT, { gemini, extras, fetcher, signal: AbortSignal.timeout(5_000) })).rejects.toThrow();
  });
});
