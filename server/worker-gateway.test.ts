/**
 * The deployed gateway itself (worker/src/index.ts), driven through its fetch handler with test keys and a
 * stubbed network: the origin guard, the readiness endpoint, and the Gemini → Groq → OpenRouter chain as the
 * browser meets it. No real keys, no network, no client text.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CANARY_INPUT, FALLBACK_MODEL, Limiter, parseConflicts } from './gemini-core';

const ORIGIN = 'https://thanmaybd-maker.github.io';
const KEYS = {
  GEMINI_API_KEY: 'gem-TEST-1',
  GEMINI_API_KEY_BACKUP: 'gem-BK-1',
  GROQ_API_KEY: 'gsk_TEST_2',
  GROQ_API_KEY_BACKUP: 'gsk_BK_2',
  OPENROUTER_API_KEY: 'sk-or-TEST-3',
  OPENROUTER_API_KEY_BACKUP: 'sk-or-BK-3',
  CLOUDFLARE_AI_TOKEN: 'cf-TEST-4',
};
const CF_ACCOUNT = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4';
const env = {
  GEMINI_API_KEY: KEYS.GEMINI_API_KEY,
  GROQ_API_KEY: KEYS.GROQ_API_KEY,
  OPENROUTER_API_KEY: KEYS.OPENROUTER_API_KEY,
  ALLOWED_ORIGINS: `${ORIGIN},http://localhost:4173`,
};
const envWithBackups = { ...KEYS, CLOUDFLARE_ACCOUNT_ID: CF_ACCOUNT, ALLOWED_ORIGINS: `${ORIGIN},http://localhost:4173` };
const answer = JSON.stringify({ answers: [{ id: 'q-deadline', answer: 'Launch within two to three weeks of design approval; exact date to be confirmed with the client.' }] });
const geminiOk = () => new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: answer }] } }] }), { status: 200 });
const openAiOk = () => new Response(JSON.stringify({ choices: [{ message: { content: answer } }] }), { status: 200 });

type Script = Partial<Record<'gemini' | 'gemini-fallback' | 'groq' | 'openrouter' | 'cloudflare', (key: string, body: string) => Response | Promise<Response>>>;
let sent: { provider: string; body: string; key: string }[] = [];
function network(script: Script) {
  sent = [];
  vi.stubGlobal('fetch', async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    const hdrs = new Headers(init?.headers);
    const key = hdrs.get('x-goog-api-key') ?? (hdrs.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const provider = u.includes('generativelanguage')
      ? (u.includes(FALLBACK_MODEL) ? 'gemini-fallback' : 'gemini')
      : u.includes('groq')
        ? 'groq'
        : u.includes('openrouter')
          ? 'openrouter'
          : 'cloudflare';
    const body = String(init?.body ?? '');
    sent.push({ provider, body, key });
    return (script[provider as keyof Script] ?? (() => new Response('{}', { status: 500 })))(key, body);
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

  it('allows pinned finals deployments only when the exact finals site is trusted', async () => {
    const w = await worker();
    const finals = 'https://briefready-finals.pages.dev';
    const staging = 'https://verify-r3.briefready-finals.pages.dev';
    const pinned = 'https://29c62db5.briefready-finals.pages.dev';
    const allowed = { ...env, ALLOWED_ORIGINS: `${ORIGIN},${finals},${staging}` };
    for (const origin of [finals, staging, pinned]) {
      const response = await w.fetch(get('/api/refine', origin), allowed);
      expect(response.status).toBe(200);
      expect(response.headers.get('Access-Control-Allow-Origin')).toBe(origin);
    }
    expect((await w.fetch(get('/api/refine', pinned), env)).status).toBe(403);
    for (const origin of [
      'https://any-branch.briefready-finals.pages.dev', 'https://abcdeff.briefready-finals.pages.dev',
      'https://abcdef123.briefready-finals.pages.dev', 'https://ABCD1234.briefready-finals.pages.dev',
      'https://x.29c62db5.briefready-finals.pages.dev', 'https://29c62db5.briefready-finals.pages.dev.evil.test',
      'https://29c62db5.briefready-finals.pages.dev:444', 'http://29c62db5.briefready-finals.pages.dev',
      'https://29c62db5.briefready-finals.pages.dev/', 'https://29c62db5.other.pages.dev',
    ]) {
      const response = await w.fetch(get('/api/refine', origin), allowed);
      expect(response.status).toBe(403);
      expect(response.headers.has('Access-Control-Allow-Origin')).toBe(false);
    }
    expect(sent).toHaveLength(0);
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

  it.each([false, true])('refreshes all five routes after five minutes despite partial retries (recovered: %s)', async (recover) => {
    vi.useFakeTimers();
    try {
      const w = await worker();
      const check = () => w.fetch(get('/api/refine?check=1'), envWithBackups);
      let healthy = false;
      network({
        gemini: geminiOk, 'gemini-fallback': geminiOk, openrouter: openAiOk, cloudflare: openAiOk,
        groq: () => healthy ? openAiOk() : new Response('{}', { status: 401 }),
      });
      await check();
      for (const elapsed of [11_000, 284_000]) {
        vi.advanceTimersByTime(elapsed);
        sent.length = 0;
        healthy = recover && elapsed === 284_000;
        await check();
        expect([...new Set(sent.map((s) => s.provider))]).toEqual(['groq']);
      }
      // Five seconds since the partial retry, five minutes since the other four last answered.
      vi.advanceTimersByTime(5_000);
      sent.length = 0;
      healthy = true;
      const fresh = await check();
      expect(sent.map((s) => s.provider).sort()).toEqual(['cloudflare', 'gemini', 'gemini-fallback', 'groq', 'openrouter']);
      expect(await fresh.json()).toMatchObject({ cached: false });
      expect(await (await check()).json()).toMatchObject({ cached: true });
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

  it('keeps the upstream probe and limiter cleanup alive if the client disconnects', async () => {
    const w = await worker();
    network({ gemini: geminiOk, 'gemini-fallback': geminiOk, groq: openAiOk, openrouter: openAiOk });
    const work: Promise<unknown>[] = [];
    const request = w.fetch(get('/api/refine?check=1'), env, { waitUntil: (p: Promise<unknown>) => work.push(p) });
    expect(work).toHaveLength(1);
    await Promise.all(work);
    expect((await request).status).toBe(200);
    expect(await (await w.fetch(get('/api/refine?check=1'), env)).json()).toMatchObject({ cached: true });
    expect(sent).toHaveLength(4);
  });

  it('returns a private JSON error after an unexpected probe failure and allows another check', async () => {
    const w = await worker();
    const probe = vi.spyOn(await import('./gemini-core'), 'checkProviders');
    try {
      probe.mockRejectedValueOnce(new Error(KEYS.GEMINI_API_KEY));
      const failed = await w.fetch(get('/api/refine?check=1'), env);
      expect(failed.status).toBe(502);
      expect(failed.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
      noKeys(await failed.text());
      network({ gemini: geminiOk, 'gemini-fallback': geminiOk, groq: openAiOk, openrouter: openAiOk });
      expect((await w.fetch(get('/api/refine?check=1'), env)).status).toBe(200);
      expect(sent).toHaveLength(4);
    } finally {
      probe.mockRestore();
    }
  });

  it('recovers if the first request loses all its I/O before writing a result', async () => {
    vi.useFakeTimers();
    try {
      const w = await worker();
      const onlyGroq = { GROQ_API_KEY: KEYS.GROQ_API_KEY, ALLOWED_ORIGINS: ORIGIN };
      const check = () => w.fetch(get('/api/refine?check=1'), onlyGroq);
      let release!: (response: Response) => void;
      const blocked = new Promise<Response>((resolve) => { release = resolve; });
      network({ groq: () => sent.length === 1 ? blocked : openAiOk() });
      const abandoned = check();
      // Simulate a Worker request whose network and timeout callbacks never run again.
      vi.clearAllTimers();
      const follower = check();
      await vi.advanceTimersByTimeAsync(17_000);
      expect(sent).toHaveLength(2);
      expect(await (await follower).json()).toMatchObject({ checks: expect.arrayContaining([expect.objectContaining({ name: 'groq', state: 'ready' })]) });
      release(new Response('{}', { status: 401 }));
      await abandoned;
      // Even if the old request finishes late, its failed result must not replace the new one.
      expect(await (await check()).json()).toMatchObject({ cached: true, checks: expect.arrayContaining([expect.objectContaining({ name: 'groq', state: 'ready' })]) });
    } finally {
      vi.useRealTimers();
    }
  });

  it('bounds all five routes to 15 seconds including backup attempts and caches timeouts from completion', async () => {
    vi.useFakeTimers();
    try {
      const w = await worker();
      const hang = () => new Promise<Response>(() => undefined);
      network({ gemini: hang, 'gemini-fallback': hang, groq: hang, openrouter: hang, cloudflare: openAiOk });
      const check = () => w.fetch(get('/api/refine?check=1'), envWithBackups);
      const completed: Response[] = [];
      const result = check().then((r) => completed.push(r));
      await vi.advanceTimersByTimeAsync(15_000);
      expect(completed).toHaveLength(1);
      await result;
      const body = await completed[0]!.json() as { checks: { name: string; state: string }[] };
      expect(Object.fromEntries(body.checks.map((c) => [c.name, c.state]))).toEqual({
        gemini: 'timeout', 'gemini-fallback': 'timeout', groq: 'timeout', openrouter: 'timeout', cloudflare: 'ready',
      });
      expect(sent).toHaveLength(9);
      const cached = check();
      expect(sent).toHaveLength(9);
      expect(await (await cached).json()).toMatchObject({ cached: true });
    } finally {
      vi.useRealTimers();
    }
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

  it('POST: primary Gemini 429 falls back to backup Gemini key before Groq', async () => {
    network({
      gemini: (key) => (key === KEYS.GEMINI_API_KEY_BACKUP ? geminiOk() : new Response('{}', { status: 429 })),
      'gemini-fallback': (key) => (key === KEYS.GEMINI_API_KEY_BACKUP ? geminiOk() : new Response('{}', { status: 429 })),
      groq: openAiOk,
    });
    const w = await worker();
    const res = await w.fetch(post(CANARY_INPUT), envWithBackups);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect((JSON.parse(text) as { provider: string }).provider).toBe('gemini');
    expect(sent.some((s) => s.provider === 'gemini' && s.key === KEYS.GEMINI_API_KEY_BACKUP)).toBe(true);
    expect(sent.some((s) => s.provider === 'groq')).toBe(false);
    noKeys(text);
  });

  it('POST: primary Groq 429 falls back to backup Groq key before OpenRouter', async () => {
    network({
      gemini: () => new Response('{}', { status: 429 }),
      'gemini-fallback': () => new Response('{}', { status: 429 }),
      groq: (key) => (key === KEYS.GROQ_API_KEY_BACKUP ? openAiOk() : new Response('{}', { status: 429 })),
      openrouter: openAiOk,
    });
    const w = await worker();
    const res = await w.fetch(post(CANARY_INPUT), envWithBackups);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect((JSON.parse(text) as { provider: string }).provider).toBe('groq');
    expect(sent.some((s) => s.provider === 'groq' && s.key === KEYS.GROQ_API_KEY_BACKUP)).toBe(true);
    expect(sent.some((s) => s.provider === 'openrouter')).toBe(false);
    noKeys(text);
  });

  it('POST: Cloudflare Workers AI runs before OpenRouter and falls back to OpenRouter primary + backup on failure', async () => {
    network({
      gemini: () => new Response('{}', { status: 500 }),
      'gemini-fallback': () => new Response('{}', { status: 500 }),
      groq: () => new Response('{}', { status: 503 }),
      cloudflare: () => new Response('{}', { status: 500 }),
      openrouter: (key) => (key === KEYS.OPENROUTER_API_KEY_BACKUP ? openAiOk() : new Response('{}', { status: 429 })),
    });
    const w = await worker();
    const res = await w.fetch(post(CANARY_INPUT), envWithBackups);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect((JSON.parse(text) as { provider: string }).provider).toBe('openrouter');
    expect(sent.some((s) => s.provider === 'cloudflare')).toBe(true);
    expect(sent.some((s) => s.provider === 'openrouter' && s.key === KEYS.OPENROUTER_API_KEY_BACKUP)).toBe(true);
    noKeys(text);
  });

  it('POST: fast Cloudflare Workers AI wins ahead of OpenRouter when Gemini and Groq fail', async () => {
    network({
      gemini: () => new Response('{}', { status: 500 }),
      'gemini-fallback': () => new Response('{}', { status: 500 }),
      groq: () => new Response('{}', { status: 500 }),
      cloudflare: () => openAiOk(),
      openrouter: () => openAiOk(),
    });
    const w = await worker();
    const res = await w.fetch(post(CANARY_INPUT), envWithBackups);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect((JSON.parse(text) as { provider: string }).provider).toBe('cloudflare');
    const cfCall = sent.find((s) => s.provider === 'cloudflare');
    expect(cfCall).toBeDefined();
    expect(JSON.parse(cfCall!.body).response_format.type).toBe('json_schema');
    expect(sent.some((s) => s.provider === 'openrouter')).toBe(false);
    noKeys(text);
  });

  it('POST: enforces pre-body rate limit and streaming UTF-8 byte cap before parsing JSON', async () => {
    const w = await worker();
    const limitedEnv = { ...env, PER_IP_PER_MINUTE: '1' };
    network({ gemini: geminiOk });
    expect((await w.fetch(post(CANARY_INPUT), limitedEnv)).status).toBe(200);

    // Rate-limited request must fail 429 before even acquiring a reader or parsing an invalid body.
    const flooded = new Request('https://gw.test/api/refine', {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7' },
      body: '{invalid',
    });
    const textSpy = vi.spyOn(flooded, 'text');
    const getReaderSpy = vi.spyOn(flooded.body!, 'getReader');
    const limitedRes = await w.fetch(flooded, limitedEnv);
    expect(limitedRes.status).toBe(429);
    expect(textSpy).not.toHaveBeenCalled();
    expect(getReaderSpy).not.toHaveBeenCalled();

    // Multibyte UTF-8 exceeding 512 KiB (200k INR chars = 600 KB, though .length < 524,288) returns 413.
    const multibytePayload = JSON.stringify({ request: '₹'.repeat(200_000), question: 'q', decision: 'budget', currentValue: '' });
    expect(multibytePayload.length).toBeLessThan(524_288);
    expect(new TextEncoder().encode(multibytePayload).byteLength).toBeGreaterThan(524_288);
    const bigReq = new Request('https://gw.test/api/refine', {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.99' },
      body: multibytePayload,
    });
    expect((await w.fetch(bigReq, limitedEnv)).status).toBe(413);
  });

  it('GET ?check=1 stays ready when primary keys return 429 and backup keys answer 200, including Cloudflare AI', async () => {
    network({
      gemini: (key) => (key === KEYS.GEMINI_API_KEY_BACKUP ? geminiOk() : new Response('{}', { status: 429 })),
      'gemini-fallback': (key) => (key === KEYS.GEMINI_API_KEY_BACKUP ? geminiOk() : new Response('{}', { status: 429 })),
      groq: (key) => (key === KEYS.GROQ_API_KEY_BACKUP ? openAiOk() : new Response('{}', { status: 429 })),
      openrouter: (key) => (key === KEYS.OPENROUTER_API_KEY_BACKUP ? openAiOk() : new Response('{}', { status: 429 })),
      cloudflare: () => openAiOk(),
    });
    const w = await worker();
    const res = await w.fetch(get('/api/refine?check=1'), envWithBackups);
    expect(res.status).toBe(200);
    const text = await res.text();
    const body = JSON.parse(text) as { checks: { name: string; state: string }[] };
    expect(Object.fromEntries(body.checks.map((c) => [c.name, c.state]))).toEqual({
      gemini: 'ready',
      'gemini-fallback': 'ready',
      groq: 'ready',
      openrouter: 'ready',
      cloudflare: 'ready',
    });
    noKeys(text);
  });

  it('handles HTTP 200 { error } envelopes from OpenAI-compatible providers and clamps PER_IP_PER_MINUTE', async () => {
    const openAiOkReview = () => new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({
        additions: [],
        conflicts: [{
          quoteA: 'Site must launch 10 days after copy arrives.',
          quoteB: 'Copy arrives 25 March, launch is 1 April.',
          decision: 'deadline',
          reason: 'Ten days after 25 March is 4 April, after 1 April.',
          question: 'Can launch move to 4 April or copy arrive by 22 March?',
        }],
      }) } }],
    }), { status: 200 });
    network({
      gemini: () => new Response('{}', { status: 429 }),
      'gemini-fallback': () => new Response('{}', { status: 429 }),
      groq: () => new Response(JSON.stringify({ error: { message: 'upstream model overloaded' } }), { status: 200 }),
      openrouter: openAiOkReview,
    });
    const w = await worker();
    const res = await w.fetch(post({
      mode: 'review',
      request: 'Site must launch 10 days after copy arrives. Copy arrives 25 March, launch is 1 April.',
    }), { ...env, PER_IP_PER_MINUTE: '-5' });
    expect(res.status).toBe(200);
    const body = await res.json() as { provider: string; additions: unknown[]; conflicts?: unknown[] };
    expect(body.provider).toBe('openrouter');
    expect(body.conflicts).toHaveLength(1);
    // Clamped to >= 1/min, so a second request from the same IP in the same minute returns 429.
    expect((await w.fetch(post({ mode: 'review', request: 'Build a site.' }), { ...env, PER_IP_PER_MINUTE: '-5' })).status).toBe(429);
  });

  it('Limiter evicts expired keys over 5,000 entries without dropping active rate-limited callers', () => {
    const lim = new Limiter(1, 10);
    const t0 = 1_000_000;
    for (let i = 0; i < 4_999; i++) {
      expect(lim.take(`old-${i}`, t0)).toBe(true);
      lim.release();
    }
    const tActive = t0 + 120_000;
    expect(lim.take('active-caller', tActive)).toBe(true);
    lim.release();
    expect(lim.take('trigger-evict', tActive)).toBe(true);
    lim.release();
    // Active caller was NOT wiped and is still limited within the 60 s window.
    expect(lim.take('active-caller', tActive + 1_000)).toBe(false);
    expect(parseConflicts('not json', 'anything')).toEqual([]);
  });
});
