import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect, Plugin } from 'vite';

import { DEFAULT_MODEL, GatewayError, Limiter, MAX_BODY_BYTES, MODEL_RE, ReadinessCache, callAi, checkProviders, extraProviders, parseInput, type CloudInput, type ExtraProvider } from './gemini-core';

function send(res: ServerResponse, status: number, body: object, extraHeaders?: Record<string, string>) {
  if (res.destroyed || res.writableEnded || res.headersSent) return;
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...(extraHeaders ?? {}) });
  res.end(JSON.stringify(body));
}

// Check the actual TCP peer and the browser's authority, including the port. Do not trust proxy headers.
function trustedLocalRequest(req: IncomingMessage): boolean {
  const peer = req.socket.remoteAddress;
  if (peer !== '127.0.0.1' && peer !== '::1' && peer !== '::ffff:127.0.0.1') return false;
  const host = req.headers.host ?? '';
  if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?$/i.test(host)) return false;
  if (Object.keys(req.headers).some((h) => h.startsWith('x-forwarded-') || h === 'forwarded' || h === 'cf-connecting-ip')) return false;
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') return false;
  const protocol = 'encrypted' in req.socket && req.socket.encrypted ? 'https' : 'http';
  let local: URL;
  try { local = new URL(`${protocol}://${host}`); } catch { return false; }
  if (Number(local.port || (protocol === 'https' ? 443 : 80)) !== req.socket.localPort) return false;
  return req.headers.origin === local.origin || (req.method === 'GET' && req.headers.origin === undefined);
}

async function readInput(req: IncomingMessage): Promise<CloudInput> {
  if (req.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    throw new GatewayError(415, 'Send a JSON request.');
  }
  if (Number(req.headers['content-length']) > MAX_BODY_BYTES) throw new GatewayError(413, 'Request is too large.');
  const raw = await new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let length = 0;
    const cleanup = () => {
      clearTimeout(timer);
      req.off('data', onData).off('end', onEnd).off('error', onError).off('aborted', onError);
    };
    const fail = (error: GatewayError) => {
      cleanup();
      if (error.status === 413 && typeof req.destroy === 'function') req.destroy();
      else req.resume();
      reject(error);
    };
    const onError = () => fail(new GatewayError(400, 'Request was interrupted.'));
    const onEnd = () => { cleanup(); resolve(Buffer.concat(chunks).toString('utf8')); };
    const onData = (chunk: Buffer) => {
      length += Buffer.byteLength(chunk);
      if (length > MAX_BODY_BYTES) fail(new GatewayError(413, 'Request is too large.'));
      else chunks.push(chunk);
    };
    const timer = setTimeout(() => fail(new GatewayError(408, 'Request timed out.')), 10_000);
    req.on('data', onData).once('end', onEnd).once('error', onError).once('aborted', onError);
  });
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { throw new GatewayError(400, 'Request contains invalid JSON.'); }
  return parseInput(payload);
}

interface GatewayOptions {
  apiKey?: string;
  backupApiKey?: string;
  model?: string;
  fetcher?: typeof fetch;
  timeoutMs?: number;
  extras?: ExtraProvider[];
}

export function createRefineMiddleware(options: GatewayOptions): Connect.NextHandleFunction {
  const primaryKey = options.apiKey?.trim();
  const backupKey = options.backupApiKey?.trim();
  const apiKey = primaryKey || backupKey;
  const backupApiKey = primaryKey && backupKey && primaryKey !== backupKey ? backupKey : undefined;
  const model = options.model?.trim() || DEFAULT_MODEL;
  const gemini = apiKey && MODEL_RE.test(model) ? { apiKey, ...(backupApiKey ? { backupApiKey } : {}), model } : undefined;
  const extras = options.extras ?? [];
  const available = Boolean(gemini || extras.length);
  const fetcher = options.fetcher ?? fetch;
  const limiter = new Limiter(30, 4);
  const readiness = new ReadinessCache();
  const providers = [...(gemini ? ['gemini'] : []), ...extras.map((p) => p.name)];

  return async (req, res, next) => {
    if (req.url?.split('?')[0] !== '/api/refine') return next();
    if (!trustedLocalRequest(req)) return send(res, 403, { error: 'Open BriefReady on the same loopback origin.' }, { Vary: 'Origin' });
    if (req.method === 'GET') {
      if (!/[?&]check=1\b/.test(req.url ?? '')) return send(res, 200, { available, providers });
      const cachedHit = readiness.peek(Date.now());
      if (cachedHit) return send(res, 200, { available, providers, checks: cachedHit.checks, checkedAt: new Date(cachedHit.checkedAt).toISOString(), cached: true });
      const r = await readiness.get(Date.now(), (prior, only) => checkProviders({ gemini, extras, fetcher, ...(prior ? { prior } : {}), ...(only ? { only } : {}) }));
      return send(res, 200, { available, providers, checks: r.checks, checkedAt: new Date(r.checkedAt).toISOString(), cached: r.cached });
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return send(res, 405, { error: 'Use GET or POST.' });
    }
    if (!available) return send(res, 503, { error: 'No AI provider is configured.' });

    if (!limiter.take('local', Date.now())) return send(res, 429, { error: 'Too many requests. Try again shortly.' });
    try {
      const input = await readInput(req);
      const timeout = AbortSignal.timeout(options.timeoutMs ?? 25_000);
      const disconnected = new AbortController();
      const stop = () => disconnected.abort();
      res.once('close', stop);
      try {
        send(res, 200, await callAi(input, { gemini, extras, fetcher, signal: AbortSignal.any([timeout, disconnected.signal]) }));
      } catch (error) {
        if (timeout.aborted) throw new GatewayError(504, 'The AI timed out. Try again.');
        throw error;
      } finally {
        res.off('close', stop);
      }
    } catch (error) {
      if (res.destroyed || res.writableEnded || res.headersSent) return;
      if (error instanceof GatewayError) return send(res, error.status, { error: error.message });
      send(res, 502, { error: 'Gemini refinement is temporarily unavailable.' });
    } finally {
      limiter.release();
    }
  };
}

export function refinePlugin(env: Record<string, string | undefined>): Plugin {
  const middleware = createRefineMiddleware({ apiKey: env.GEMINI_API_KEY, backupApiKey: env.GEMINI_API_KEY_BACKUP, model: env.GEMINI_MODEL, extras: extraProviders(env) });
  return {
    name: 'briefready-local-refinement',
    configureServer(server) { server.middlewares.use(middleware); },
    configurePreviewServer(server) { server.middlewares.use(middleware); },
  };
}
