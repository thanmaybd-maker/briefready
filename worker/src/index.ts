/**
 * BriefReady cloud gateway (Cloudflare Worker). Holds Thanmay's Gemini key as a Worker secret so the
 * public GitHub Pages site can use Gemini without ever shipping the key to browsers.
 *
 * POST /api/refine  { request, question, decision, currentValue, context? }  -> { suggestions: string[] }
 * POST /api/refine  { mode: "review", request, context? }                    -> { additions: Addition[] }
 * POST /api/refine  { mode: "decide", request, context?, questions[] }        -> { answers: { id, answer }[] }
 * GET  /api/refine                                                            -> { available: boolean, providers: string[] }
 * GET  /api/refine?check=1                                                    -> also { checks: ProviderCheck[], checkedAt }: each provider
 *      really called with BriefReady's own synthetic sample (never client text), cached five minutes per isolate
 *
 * Providers are tried in order until one answers with valid output: Gemini (GEMINI_API_KEY), then Groq
 * (GROQ_API_KEY), OpenRouter and Cloudflare AI when their secrets are set. Only listed origins and pinned
 * finals builds when their site is listed may call it. Each caller IP gets a per-minute budget. Never log request
 * text or keys.
 */
import { DEFAULT_MODEL, GatewayError, Limiter, MAX_BODY_BYTES, MODEL_RE, ReadinessCache, callAi, checkProviders, extraProviders, parseInput } from '../../server/gemini-core';

import { SHARE_BYTES } from './share';
import { routeShare, type LinkNamespace } from './shareObject';
export { PublishedLink } from './shareObject';

interface Env {
  PUBLISHED_LINKS?: LinkNamespace;
  GEMINI_API_KEY?: string;
  GEMINI_API_KEY_BACKUP?: string;
  GEMINI_MODEL?: string;
  GROQ_API_KEY?: string;
  GROQ_API_KEY_BACKUP?: string;
  GROQ_MODEL?: string;
  OPENROUTER_API_KEY?: string;
  OPENROUTER_API_KEY_BACKUP?: string;
  OPENROUTER_MODEL?: string;
  CLOUDFLARE_AI_TOKEN?: string;
  CLOUDFLARE_ACCOUNT_ID?: string;
  CLOUDFLARE_AI_MODEL?: string;
  /** Comma-separated origins, e.g. "https://thanmaybd-maker.github.io,http://localhost:4173". */
  ALLOWED_ORIGINS?: string;
  /** Requests per minute per caller IP (default 30). */
  PER_IP_PER_MINUTE?: string;
}

// One limiter per Worker isolate. Cloudflare may run several isolates, so this is a best-effort guard;
// the Gemini free-tier quota is the hard ceiling.
let limiter: Limiter | null = null;
/** Live upstream runs have their own per-caller budget (12/min/IP). */
let checkLimiter: Limiter | null = null;
/** Cached readiness reads spend zero upstream quota and allow normal page refreshes without triggering 429. */
let cachedCheckLimiter: Limiter | null = null;
const readiness = new ReadinessCache();

function allowedOrigin(origin: string, allowed: readonly string[]): boolean {
  return allowed.includes(origin) || (
    allowed.includes('https://briefready-finals.pages.dev') &&
    /^https:\/\/[0-9a-f]{8}\.briefready-finals\.pages\.dev$/.test(origin)
  );
}

function corsHeaders(origin: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

async function readJsonBodyBounded(request: Request, maxBytes: number): Promise<string> {
  const lenHeader = request.headers.get('Content-Length');
  if (lenHeader !== null) {
    const parsedLen = Number(lenHeader);
    if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
      throw new GatewayError(413, 'Request is too large.');
    }
  }
  if (!request.body) {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > maxBytes) {
      throw new GatewayError(413, 'Request is too large.');
    }
    return raw;
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new GatewayError(413, 'Request is too large.');
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(merged);
  } catch {
    throw new GatewayError(400, 'Request contains invalid UTF-8.');
  }
}

function json(status: number, body: unknown, origin: string | null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...(origin ? corsHeaders(origin) : {}),
    },
  });
}

export default {
  async fetch(request: Request, env: Env, ctx?: { waitUntil(work: Promise<unknown>): void }): Promise<Response> {
    const url = new URL(request.url);
    const sharing = url.pathname === '/api/share';
    if (!sharing && url.pathname !== '/api/refine') return json(404, { error: 'Not found.' }, null);

    const allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean);
    const origin = request.headers.get('Origin');
    if (!origin || !allowedOrigin(origin, allowed)) return json(403, { error: 'This origin may not use the BriefReady gateway.' }, null);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) });

    if (sharing) {
      if (request.method !== 'POST') return json(405, { error: 'Use POST.' }, origin);
      if (request.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
        return json(415, { error: 'Send a JSON request.' }, origin);
      }
      try {
        const raw = await readJsonBodyBounded(request, SHARE_BYTES);
        let input: unknown;
        try { input = JSON.parse(raw); } catch { return json(400, { error: 'Invalid JSON.' }, origin); }
        const result = await routeShare(env.PUBLISHED_LINKS, input, origin, request.headers.get('CF-Connecting-IP') ?? 'unknown');
        return json(result.status, result.body, origin);
      } catch (error) {
        if (error instanceof GatewayError) return json(error.status, { error: error.message }, origin);
        return json(503, { error: 'Live sharing is temporarily unavailable.' }, origin);
      }
    }

    const primaryGemini = env.GEMINI_API_KEY?.trim();
    const backupGemini = env.GEMINI_API_KEY_BACKUP?.trim();
    const apiKey = primaryGemini || backupGemini;
    const backupApiKey = primaryGemini && backupGemini && primaryGemini !== backupGemini ? backupGemini : undefined;
    const model = env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
    const gemini = apiKey && MODEL_RE.test(model) ? { apiKey, ...(backupApiKey ? { backupApiKey } : {}), model } : undefined;
    const extras = extraProviders(env as unknown as Record<string, string | undefined>);
    const available = Boolean(gemini || extras.length);
    if (request.method === 'GET') {
      const base = { available, providers: [...(gemini ? ['gemini'] : []), ...extras.map((p) => p.name)] };
      if (url.searchParams.get('check') !== '1') return json(200, base, origin);
      const checker = request.headers.get('CF-Connecting-IP') ?? 'unknown';
      const now = Date.now();
      const cachedHit = readiness.peek(now);
      if (cachedHit || readiness.isRunning()) {
        const readers = cachedCheckLimiter ??= new Limiter(60, 16);
        if (!readers.take(checker, now)) return json(429, { error: 'Too many readiness checks. Try again in a minute.' }, origin);
        if (cachedHit) {
          readers.release();
          return json(200, { ...base, checks: cachedHit.checks, checkedAt: new Date(cachedHit.checkedAt).toISOString(), cached: true }, origin);
        }
        const waiting = readiness.awaitRunning().finally(() => readers.release());
        ctx?.waitUntil(waiting);
        const shared = await waiting;
        if (shared) return json(200, { ...base, checks: shared.checks, checkedAt: new Date(shared.checkedAt).toISOString(), cached: true }, origin);
      }
      const probes = checkLimiter ??= new Limiter(12, 6);
      const started = Date.now();
      if (!probes.take(checker, started)) {
        const stale = readiness.peekStale(started);
        if (stale) {
          return json(200, { ...base, checks: stale.checks, checkedAt: new Date(stale.checkedAt).toISOString(), cached: true }, origin);
        }
        return json(429, { error: 'Too many readiness checks. Try again in a minute.' }, origin);
      }
      // Keep this request's I/O and its limiter cleanup alive even if the tab closes.
      const probe = readiness.get(started, (prior, only) => checkProviders({ gemini, extras, fetcher: (u, init) => fetch(u, init), prior, only }))
        .then(
          (r) => json(200, { ...base, checks: r.checks, checkedAt: new Date(r.checkedAt).toISOString(), cached: r.cached }, origin),
          () => json(502, { error: 'The AI readiness check failed. Try again.' }, origin),
        )
        .finally(() => probes.release());
      ctx?.waitUntil(probe);
      return probe;
    }
    if (request.method !== 'POST') return json(405, { error: 'Use GET or POST.' }, origin);
    if (!available) return json(503, { error: 'No AI provider is configured.' }, origin);

    limiter ??= new Limiter(Math.max(1, Number(env.PER_IP_PER_MINUTE) || 30), 12);
    const caller = request.headers.get('CF-Connecting-IP') ?? 'unknown';
    let acquired = false;
    try {
      if ((request.headers.get('Content-Type') ?? '').split(';')[0]?.trim().toLowerCase() !== 'application/json') {
        throw new GatewayError(415, 'Send a JSON request.');
      }
      if (!limiter.take(caller, Date.now())) throw new GatewayError(429, 'Too many requests. Try again in a minute.');
      acquired = true;
      const raw = await readJsonBodyBounded(request, MAX_BODY_BYTES);
      let payload: unknown;
      try { payload = JSON.parse(raw); } catch { throw new GatewayError(400, 'Request contains invalid JSON.'); }
      const input = parseInput(payload);
      const result = await callAi(input, { gemini, extras, fetcher: (u, init) => fetch(u, init), signal: AbortSignal.timeout(28_000) });
      return json(200, result, origin);
    } catch (error) {
      if (error instanceof GatewayError) return json(error.status, { error: error.message }, origin);
      if (error instanceof Error && error.name === 'TimeoutError') return json(504, { error: 'The AI timed out. Try again.' }, origin);
      return json(502, { error: 'The AI is temporarily unavailable.' }, origin);
    } finally {
      if (acquired) limiter.release();
    }
  },
};
