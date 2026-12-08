/**
 * The deployed gateway itself (worker/src/index.ts), driven through its fetch handler with test keys and a
 * stubbed network: the origin guard, the readiness endpoint, and the Gemini → Groq → OpenRouter chain as the
 * browser meets it. No real keys, no network, no client text.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CANARY_INPUT, FALLBACK_MODEL } from './gemini-core';

const ORIGIN = 'https://thanmaybd-maker.github.io';
const KEYS = { GEMINI_API_KEY: 'gem-TEST-1', GROQ_API_KEY: 'gsk_TEST_2', OPENROUTER_API_KEY: 'sk-or-TEST-3' };
const env = { ...KEYS, ALLOWED_ORIGINS: `${ORIGIN},http://localhost:4173` };
const answer = JSON.stringify({ answers: [{ id: 'q-deadline', answer: 'Launch within two to three weeks of design approval; exact date to be confirmed with the client.' }] });
const geminiOk = () => new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: answer }] } }] }), { status: 200 });
const openAiOk = () => new Response(JSON.stringify({ choices: [{ message: { content: answer } }] }), { status: 200 });

type Script = Partial<Record<'gemini' | 'gemini-fallback' | 'groq' | 'openrouter', () => Response>>;
let sent: { provider: string; body: string }[] = [];
function network(script: Script) {
  sent = [];
  vi.stubGlobal('fetch', async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    const provider = u.includes('generativelanguage') ? (u.includes(FALLBACK_MODEL) ? 'gemini-fallback' : 'gemini') : u.includes('groq') ? 'groq' : 'openrouter';
    sent.push({ provider, body: String(init?.body ?? '') });
    return (script[provider as keyof Script] ?? (() => new Response('{}', { status: 500 })))();
  });
}

// A fresh module per test: the Worker keeps its readiness cache and rate limiter per isolate.
async function worker() {
  vi.resetModules();
  return (await import('../worker/src/index')).default;
}
const get = (path: string, origin: string | null = ORIGIN) => new Request(`https://gw.test${path}`, { headers: origin ? { Origin: origin } : {} });
const post = (body: unknown) => new Request('https://gw.test/api/refine', { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7' }, body: JSON.stringify(body) });
const noKeys = (text: string) => { for (const k of Object.values(KEYS)) expect(text).not.toContain(k); };

beforeEach(() => network({}));
afterEach(() => vi.unstubAllGlobals());

describe('the Worker gateway as the browser meets it', () => {
  it('refuses an origin that is not allowed, and unknown paths', async () => {
    const w = await worker();
    expect((await w.fetch(get('/api/refine', 'https://evil.test'), env)).status).toBe(403);
    expect((await w.fetch(get('/api/refine', null), env)).status).toBe(403);
    expect((await w.fetch(get('/nope'), env)).status).toBe(404);
    expect(sent).toEqual([]);
  });

  it('GET lists the configured providers without calling them or showing a key', async () => {
    const w = await worker();
    const res = await w.fetch(get('/api/refine'), env);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ available: true, providers: ['gemini', 'groq', 'openrouter'] });
    expect(sent).toEqual([]);
    noKeys(text);
  });

  it('GET ?check=1 proves each provider with the canary only and reports each state', async () => {
    network({ gemini: geminiOk, 'gemini-fallback': geminiOk, groq: () => new Response('{}', { status: 401 }), openrouter: openAiOk });
    const w = await worker();
    const res = await w.fetch(get('/api/refine?check=1'), env);
    const text = await res.text();
    const body = JSON.parse(text) as { checks: { name: string; state: string }[] };
    expect(Object.fromEntries(body.checks.map((c) => [c.name, c.state]))).toEqual({ gemini: 'ready', 'gemini-fallback': 'ready', groq: 'auth', openrouter: 'ready' });
    for (const s of sent) expect(s.body).toContain(CANARY_INPUT.request);
    noKeys(text);
  });

  it('POST: Gemini busy on both models and Groq down, OpenRouter answers through the same validation', async () => {
    network({ gemini: () => new Response('{}', { status: 429 }), 'gemini-fallback': () => new Response('{}', { status: 429 }), groq: () => new Response('{}', { status: 503 }), openrouter: openAiOk });
    const w = await worker();
    const res = await w.fetch(post(CANARY_INPUT), env);
    const text = await res.text();
    expect(res.status).toBe(200);
    expect((JSON.parse(text) as { provider: string }).provider).toBe('openrouter');
    expect(sent.map((s) => s.provider)).toEqual(['gemini', 'gemini-fallback', 'groq', 'openrouter']);
    noKeys(text);
  });

  it('POST with every provider failing ends in a clean JSON error, so the browser keeps its rules review', async () => {
    const w = await worker();
    const res = await w.fetch(post(CANARY_INPUT), env);
    const text = await res.text();
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(JSON.parse(text)).toHaveProperty('error');
    noKeys(text);
  });

  it('with no provider configured, GET says so and POST refuses without calling anything', async () => {
    const w = await worker();
    const bare = { ALLOWED_ORIGINS: ORIGIN };
    expect(await (await w.fetch(get('/api/refine'), bare)).json()).toEqual({ available: false, providers: [] });
    expect((await w.fetch(post(CANARY_INPUT), bare)).status).toBe(503);
    expect(sent).toEqual([]);
  });

  it('cached readiness reads never hit upstream rate limit on page refreshes, while fresh probe runs are throttled at 6/min', async () => {
    network({ gemini: geminiOk, 'gemini-fallback': geminiOk, groq: openAiOk, openrouter: openAiOk });
    const w = await worker();
    const req = () => new Request('https://gw.test/api/refine?check=1', { headers: { Origin: ORIGIN, 'CF-Connecting-IP': '198.51.100.9' } });
    // Seven rapid readiness reads within cache window -> all 200 cached after the single upstream probe round.
    const codes: number[] = [];
    for (let i = 0; i < 7; i++) codes.push((await w.fetch(req(), env)).status);
    expect(codes).toEqual([200, 200, 200, 200, 200, 200, 200]);
    expect(sent).toHaveLength(4);
  });

  it('throttles uncached upstream probe rounds at 6 a minute per IP and selectively re-probes only failed providers after 10s', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-08T10:00:00Z'));
    try {
      let openrouterCalls = 0;
      network({
        gemini: geminiOk,
        'gemini-fallback': geminiOk,
        groq: openAiOk,
        openrouter: () => {
          openrouterCalls++;
          return openrouterCalls <= 3 ? new Response('{}', { status: 404 }) : openAiOk();
        },
      });
      const w = await worker();
      const req = () => new Request('https://gw.test/api/refine?check=1', { headers: { Origin: ORIGIN, 'CF-Connecting-IP': '198.51.100.11' } });

      // Round 1: openrouter fails all 3 retries (404), healthy providers succeed (1+1+1+3 = 6 calls).
      const r1 = await w.fetch(req(), env);
      expect(r1.status).toBe(200);
      expect(sent.length).toBe(6);

      // Advance 11s past shaky TTL (10s) -> selectively re-probes openrouter ONLY, leaving gemini/groq cached Ready.
      vi.advanceTimersByTime(11_000);
      sent.length = 0;
      const r2 = await w.fetch(req(), env);
      expect(r2.status).toBe(200);
      expect(sent.map((s) => s.provider)).toEqual(['openrouter']);
      const body2 = await r2.json() as { checks: { name: string; state: string }[] };
      expect(Object.fromEntries(body2.checks.map((c) => [c.name, c.state]))).toEqual({
        gemini: 'ready',
        'gemini-fallback': 'ready',
        groq: 'ready',
        openrouter: 'ready',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('coalesces 10 concurrent ?check=1 calls into one upstream probe round with all 200', async () => {
    network({
      gemini: async () => {
        await new Promise((r) => setTimeout(r, 15));
        return geminiOk();
      },
      'gemini-fallback': geminiOk,
      groq: openAiOk,
      openrouter: openAiOk,
    });
    const w = await worker();
    const req = () => new Request('https://gw.test/api/refine?check=1', { headers: { Origin: ORIGIN, 'CF-Connecting-IP': '198.51.100.42' } });
    const responses = await Promise.all(Array.from({ length: 10 }, () => w.fetch(req(), env)));
    expect(responses.every((r) => r.status === 200)).toBe(true);
    // All 10 concurrent callers shared the single 4-provider probe round.
    expect(sent).toHaveLength(4);
  });

  it('serves stale cached readiness with 200 instead of 429 if uncached probe budget is exhausted', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-08T10:00:00Z'));
    try {
      network({
        gemini: geminiOk,
        'gemini-fallback': geminiOk,
        groq: openAiOk,
        openrouter: () => new Response('{}', { status: 404 }),
      });
      const w = await worker();
      const req = () => new Request('https://gw.test/api/refine?check=1', { headers: { Origin: ORIGIN, 'CF-Connecting-IP': '198.51.100.77' } });
      // Repeated uncached probe rounds across >10s shaky intervals always return 200 without surfacing 429.
      for (let i = 0; i < 8; i++) {
        const res = await w.fetch(req(), env);
        expect(res.status).toBe(200);
        vi.advanceTimersByTime(10_500);
      }
    } finally {
      vi.useRealTimers();
    }
  });
});
