import { describe, expect, it } from 'vitest';
import { FALLBACK_MODEL, GatewayError, Limiter, LIMITS, callGemini, parseInput, readAdditions, readSuggestions } from './gemini-core';

const reply = (value: unknown, finishReason = 'STOP') => ({
  candidates: [{ finishReason, content: { parts: [{ text: 'thinking…', thought: true }, { text: JSON.stringify(value) }] } }],
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

type Call = { url: string; init: RequestInit };
function fakeFetch(responses: Response[]) {
  const calls: Call[] = [];
  const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const next = responses.shift();
    if (!next) throw new Error('unexpected call');
    return next;
  }) as typeof fetch;
  return { fetcher, calls };
}

const suggestInput = { request: 'Build a site', question: 'When should it launch?', decision: 'deadline', currentValue: '' };
const opts = (fetcher: typeof fetch) => ({ apiKey: 'test-key', model: 'gemini-3.5-flash-lite', fetcher, signal: new AbortController().signal });

describe('parseInput', () => {
  it('accepts a suggest payload without a mode and a review payload with one', () => {
    expect(parseInput(suggestInput)).toEqual(suggestInput);
    expect(parseInput({ mode: 'review', request: 'Build a site', context: 'deliverable: Website' }))
      .toEqual({ mode: 'review', request: 'Build a site', context: 'deliverable: Website' });
  });

  it('rejects unknown keys, unknown modes, blank requests and oversized text', () => {
    expect(() => parseInput({ ...suggestInput, apiKey: 'x' })).toThrow(GatewayError);
    expect(() => parseInput({ mode: 'review', request: 'x', question: 'y' })).toThrow(GatewayError);
    expect(() => parseInput({ ...suggestInput, mode: 'train' })).toThrow(GatewayError);
    expect(() => parseInput({ ...suggestInput, request: '   ' })).toThrow(GatewayError);
    expect(() => parseInput({ ...suggestInput, question: 'q'.repeat(LIMITS.question + 1) })).toThrow(GatewayError);
    expect(() => parseInput([suggestInput])).toThrow(GatewayError);
  });
});

describe('readSuggestions', () => {
  it('skips thought parts, trims and de-duplicates', () => {
    expect(readSuggestions(reply({ suggestions: ['Launch by 1 May.', ' Launch  by 1 May. ', 'Flexible.'] })))
      .toEqual(['Launch by 1 May.', 'Flexible.']);
  });

  it('rejects truncated or malformed output instead of guessing', () => {
    expect(() => readSuggestions(reply({ suggestions: ['ok'] }, 'MAX_TOKENS'))).toThrow(GatewayError);
    expect(() => readSuggestions(reply({ suggestions: [] }))).toThrow(GatewayError);
    expect(() => readSuggestions(reply({ suggestions: ['x'.repeat(601)] }))).toThrow(GatewayError);
    expect(() => readSuggestions({ candidates: [] })).toThrow(GatewayError);
  });
});

describe('readAdditions', () => {
  const request = 'I want the vase to turn as visitors scroll. I have photos but no 3D model.';

  it('keeps only quotes that occur in the request character for character', () => {
    const out = readAdditions(reply({ additions: [
      { quote: 'I want the vase to turn as visitors scroll', decision: 'features', item: 'Scroll-driven rotation of the vase' },
      { quote: 'I want the vase to rotate when scrolling', decision: 'features', item: 'Paraphrased, must be dropped' },
      { quote: 'I have photos but no 3D model', decision: 'assets', item: 'Client has photos; no 3D model yet' },
      { quote: 'I have photos but no 3D model', decision: 'assets', item: 'Duplicate' },
      { quote: 'I want the vase', decision: 'animation', item: 'Unknown field' },
    ] }), request);
    expect(out).toEqual([
      { quote: 'I want the vase to turn as visitors scroll', decision: 'features', item: 'Scroll-driven rotation of the vase' },
      { quote: 'I have photos but no 3D model', decision: 'assets', item: 'Client has photos; no 3D model yet' },
    ]);
  });

  it('accepts an empty list when nothing is missing', () => {
    expect(readAdditions(reply({ additions: [] }), request)).toEqual([]);
  });
});

describe('callGemini', () => {
  it('sends the key in a header, never in the URL, and asks for schema-checked JSON', async () => {
    const { fetcher, calls } = fakeFetch([json(200, reply({ suggestions: ['Launch by 1 May.'] }))]);
    await expect(callGemini(suggestInput, opts(fetcher))).resolves.toEqual({ suggestions: ['Launch by 1 May.'] });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
    expect(calls[0]!.url).not.toContain('test-key');
    expect((calls[0]!.init.headers as Record<string, string>)['x-goog-api-key']).toBe('test-key');
    const body = JSON.parse(String(calls[0]!.init.body)) as { generationConfig: Record<string, unknown> };
    expect(body.generationConfig.responseMimeType).toBe('application/json');
    expect(body.generationConfig.responseJsonSchema).toBeDefined();
    expect(body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'minimal' });
  });

  it('falls back to the stable model when the configured one is retired (404)', async () => {
    const { fetcher, calls } = fakeFetch([json(404, {}), json(200, reply({ suggestions: ['ok'] }))]);
    await callGemini(suggestInput, opts(fetcher));
    expect(calls[1]!.url).toContain(`/models/${FALLBACK_MODEL}:`);
    const body = JSON.parse(String(calls[1]!.init.body)) as { generationConfig: Record<string, unknown> };
    expect(body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'minimal' });
  });

  it('retries without schema, then thinkingBudget: 0, then plain JSON when the API rejects parameters (400)', async () => {
    const { fetcher, calls } = fakeFetch([json(400, {}), json(400, {}), json(400, {}), json(200, reply({ suggestions: ['ok'] }))]);
    await callGemini(suggestInput, opts(fetcher));
    const second = JSON.parse(String(calls[1]!.init.body)) as { generationConfig: Record<string, unknown> };
    expect(second.generationConfig.responseJsonSchema).toBeUndefined();
    expect(second.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'minimal' });
    const third = JSON.parse(String(calls[2]!.init.body)) as { generationConfig: Record<string, unknown> };
    expect(third.generationConfig.thinkingConfig).toEqual({ thinkingBudget: 0 });
    const fourth = JSON.parse(String(calls[3]!.init.body)) as { generationConfig: Record<string, unknown> };
    expect(fourth.generationConfig.responseJsonSchema).toBeUndefined();
    expect(fourth.generationConfig.thinkingConfig).toBeUndefined();
  });

  it('retries once on transient 503 overload', async () => {
    const { fetcher, calls } = fakeFetch([json(503, {}), json(200, reply({ suggestions: ['ok'] }))]);
    await expect(callGemini(suggestInput, opts(fetcher))).resolves.toEqual({ suggestions: ['ok'] });
    expect(calls).toHaveLength(2);
  });

  it('reports a busy quota as 429 and other failures as 502', async () => {
    await expect(callGemini(suggestInput, opts(fakeFetch([json(429, {})]).fetcher))).rejects.toMatchObject({ status: 429 });
    await expect(callGemini(suggestInput, opts(fakeFetch([json(500, {})]).fetcher))).rejects.toMatchObject({ status: 502 });
  });

  it('review mode re-checks quotes against the request on the server too', async () => {
    const request = 'Make the logo spin on hover.';
    const { fetcher } = fakeFetch([json(200, reply({ additions: [
      { quote: 'Make the logo spin on hover', decision: 'features', item: 'Logo spins on hover' },
      { quote: 'Add a shop', decision: 'features', item: 'Invented' },
    ] }))]);
    await expect(callGemini({ mode: 'review', request }, opts(fetcher)))
      .resolves.toEqual({ additions: [{ quote: 'Make the logo spin on hover', decision: 'features', item: 'Logo spins on hover' }] });
  });
});

describe('Limiter', () => {
  it('caps starts per key per minute and requests in flight', () => {
    const l = new Limiter(2, 1);
    expect(l.take('a', 0)).toBe(true);
    expect(l.take('a', 1)).toBe(false); // one already in flight
    l.release();
    expect(l.take('a', 2)).toBe(true);
    l.release();
    expect(l.take('a', 3)).toBe(false); // two starts this minute
    expect(l.take('b', 4)).toBe(true);
    l.release();
    expect(l.take('a', 61_000)).toBe(true); // window moved on
  });
});
