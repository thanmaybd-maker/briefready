/**
 * BriefReady cloud gateway (Cloudflare Worker). Holds Thanmay's Gemini key as a Worker secret so the
 * public GitHub Pages site can use Gemini without ever shipping the key to browsers.
 *
 * POST /api/refine  { request, question, decision, currentValue, context? }  -> { suggestions: string[] }
 * POST /api/refine  { mode: "review", request, context? }                    -> { additions: Addition[] }
 * GET  /api/refine                                                            -> { available: boolean }
 *
 * Only origins listed in ALLOWED_ORIGINS may call it. Each caller IP gets a per-minute budget, and the
 * Worker never logs request text or the key.
 */
import { DEFAULT_MODEL, GatewayError, Limiter, MAX_BODY_BYTES, MODEL_RE, callGemini, parseInput } from '../../server/gemini-core';

interface Env {
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  /** Comma-separated origins, e.g. "https://thanmaybd-maker.github.io,http://localhost:4173". */
  ALLOWED_ORIGINS?: string;
  /** Requests per minute per caller IP (default 10). */
  PER_IP_PER_MINUTE?: string;
}

// One limiter per Worker isolate. Cloudflare may run several isolates, so this is a best-effort guard;
// the Gemini free-tier quota is the hard ceiling.
let limiter: Limiter | null = null;

function corsHeaders(origin: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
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
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== '/api/refine') return json(404, { error: 'Not found.' }, null);

    const allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean);
    const origin = request.headers.get('Origin');
    if (!origin || !allowed.includes(origin)) return json(403, { error: 'This origin may not use the BriefReady gateway.' }, null);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) });

    const apiKey = env.GEMINI_API_KEY?.trim();
    const model = env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
    const available = Boolean(apiKey && MODEL_RE.test(model));
    if (request.method === 'GET') return json(200, { available }, origin);
    if (request.method !== 'POST') return json(405, { error: 'Use GET or POST.' }, origin);
    if (!apiKey || !available) return json(503, { error: 'Gemini refinement is not configured.' }, origin);

    limiter ??= new Limiter(Number(env.PER_IP_PER_MINUTE) || 10, 8);
    const caller = request.headers.get('CF-Connecting-IP') ?? 'unknown';
    try {
      if ((request.headers.get('Content-Type') ?? '').split(';')[0]?.trim().toLowerCase() !== 'application/json') {
        throw new GatewayError(415, 'Send a JSON request.');
      }
      const raw = await request.text();
      if (raw.length > MAX_BODY_BYTES) throw new GatewayError(413, 'Request is too large.');
      let payload: unknown;
      try { payload = JSON.parse(raw); } catch { throw new GatewayError(400, 'Request contains invalid JSON.'); }
      const input = parseInput(payload);
      if (!limiter.take(caller, Date.now())) throw new GatewayError(429, 'Too many requests. Try again in a minute.');
      try {
        const result = await callGemini(input, { apiKey, model, fetcher: (u, init) => fetch(u, init), signal: AbortSignal.timeout(25_000) });
        return json(200, result, origin);
      } finally {
        limiter.release();
      }
    } catch (error) {
      if (error instanceof GatewayError) return json(error.status, { error: error.message }, origin);
      if (error instanceof Error && error.name === 'TimeoutError') return json(504, { error: 'Gemini timed out. Try again.' }, origin);
      return json(502, { error: 'Gemini refinement is temporarily unavailable.' }, origin);
    }
  },
};
