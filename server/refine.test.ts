import { createServer, request as httpRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createRefineMiddleware } from './refine';

let server: Server | null = null;

afterEach(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = null;
});

async function start(options: Parameters<typeof createRefineMiddleware>[0]) {
  const middleware = createRefineMiddleware(options);
  server = createServer((req, res) => {
    void middleware(req, res, () => { res.statusCode = 404; res.end('next'); });
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  return (server.address() as AddressInfo).port;
}

function call(port: number, method: string, headers: Record<string, string>, body?: string) {
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, path: '/api/refine', method, headers }, (res) => {
      let data = '';
      res.on('data', (c: Buffer) => (data += c.toString()));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: data }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

const geminiReply = (value: unknown) => new Response(JSON.stringify({
  candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(value) }] } }],
}), { status: 200 });

describe('local /api/refine gateway', () => {
  it('reports availability without exposing the key', async () => {
    const port = await start({ apiKey: 'secret-key' });
    const res = await call(port, 'GET', { Host: `localhost:${port}` });
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ available: true, providers: ['gemini'] });
    expect(res.body).not.toContain('secret-key');
  });

  it('says unavailable without a key and refuses to call Gemini', async () => {
    const port = await start({});
    expect(JSON.parse((await call(port, 'GET', { Host: `localhost:${port}` })).body)).toEqual({ available: false, providers: [] });
    const post = await call(port, 'POST', { Host: `localhost:${port}`, Origin: `http://localhost:${port}`, 'Content-Type': 'application/json' }, '{}');
    expect(post.status).toBe(503);
  });

  it('refuses another origin, a foreign host header and proxy headers', async () => {
    const port = await start({ apiKey: 'k' });
    const json = { 'Content-Type': 'application/json' };
    expect((await call(port, 'POST', { ...json, Host: `localhost:${port}`, Origin: 'https://evil.example' }, '{}')).status).toBe(403);
    expect((await call(port, 'GET', { Host: 'evil.example' })).status).toBe(403);
    expect((await call(port, 'GET', { Host: `localhost:${port}`, 'X-Forwarded-For': '1.2.3.4' })).status).toBe(403);
  });

  it('passes a valid same-origin suggestion request through to Gemini', async () => {
    const seen: string[] = [];
    const fetcher = (async (url: string | URL | Request) => {
      seen.push(String(url));
      return geminiReply({ suggestions: ['Launch by 1 May.'] });
    }) as typeof fetch;
    const port = await start({ apiKey: 'k', fetcher });
    const body = JSON.stringify({ request: 'Build a site', question: 'When?', decision: 'deadline', currentValue: '' });
    const res = await call(port, 'POST', { Host: `localhost:${port}`, Origin: `http://localhost:${port}`, 'Content-Type': 'application/json' }, body);
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ suggestions: ['Launch by 1 May.'], provider: 'gemini' });
    expect(seen).toHaveLength(1);
  });

  it('rejects non-JSON bodies and unknown fields before any Gemini call', async () => {
    const fetcher = (async () => { throw new Error('must not be called'); }) as typeof fetch;
    const port = await start({ apiKey: 'k', fetcher });
    const base = { Host: `localhost:${port}`, Origin: `http://localhost:${port}` };
    expect((await call(port, 'POST', { ...base, 'Content-Type': 'text/plain' }, 'hi')).status).toBe(415);
    const extra = JSON.stringify({ request: 'x', question: 'y', decision: 'z', currentValue: '', model: 'other' });
    expect((await call(port, 'POST', { ...base, 'Content-Type': 'application/json' }, extra)).status).toBe(400);
  });
});
