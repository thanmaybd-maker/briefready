import { describe, expect, it } from 'vitest';
import { callAi, callOpenAiCompatible, extraProviders, FALLBACK_MODEL, GatewayError, parseDecisions, parseInput, type DecideInput } from './gemini-core';

const decide: DecideInput = {
  mode: 'decide',
  request: 'Build a modern website quickly',
  questions: [
    { id: 'q-deadline', decision: 'deadline', question: 'You wrote "quickly". What exact date does this need to go live?' },
    { id: 'q-assets', decision: 'assets', question: 'You wrote "modern". What does that look like to you?' },
  ],
};

const geminiReply = (text: string) => new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] }), { status: 200 });
const openAiReply = (text: string) => new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), { status: 200 });
const answers = JSON.stringify({ answers: [
  { id: 'q-deadline', answer: 'Launch within two to three weeks of design approval; exact date to be confirmed with the client.' },
  { id: 'q-assets', answer: 'A clean, modern look with plenty of white space and simple navigation.' },
] });

describe('decide mode', () => {
  it('accepts up to 16 questions with known fields and unique ids, and rejects anything else', () => {
    expect(parseInput(decide)).toEqual(decide);
    expect(() => parseInput({ ...decide, questions: [] })).toThrow(GatewayError);
    expect(() => parseInput({ ...decide, questions: [{ id: 'a', decision: 'colour', question: 'x' }] })).toThrow(GatewayError);
    expect(() => parseInput({ ...decide, questions: [decide.questions[0], decide.questions[0]] })).toThrow(GatewayError);
    expect(() => parseInput({ ...decide, extra: 1 })).toThrow(GatewayError);
  });

  it('keeps one usable answer per asked id and drops placeholders, questions and non-answers', () => {
    const text = JSON.stringify({ answers: [
      { id: 'q-deadline', answer: 'Launch by [date]' },
      { id: 'q-deadline', answer: 'Within three weeks of approval.' },
      { id: 'q-assets', answer: 'What style do you like?' },
      { id: 'q-other', answer: 'Not asked.' },
    ] });
    expect(parseDecisions(text, ['q-deadline', 'q-assets'])).toEqual([{ id: 'q-deadline', answer: 'Within three weeks of approval.' }]);
    expect(() => parseDecisions('{"answers":[]}', ['q-deadline'])).toThrow(GatewayError);
  });

  it('reads JSON wrapped in a code fence, as some providers send it', () => {
    expect(parseDecisions('```json\n' + answers + '\n```', ['q-deadline', 'q-assets'])).toHaveLength(2);
  });
});

describe('callAi: the provider chain', () => {
  const extras = extraProviders({ GROQ_API_KEY: 'g', OPENROUTER_API_KEY: 'o' });

  it('answers from Gemini when it works', async () => {
    const urls: string[] = [];
    const fetcher = (async (u: string) => { urls.push(String(u)); return geminiReply(answers); }) as unknown as typeof fetch;
    const out = await callAi(decide, { gemini: { apiKey: 'k', model: 'gemini-x' }, extras, fetcher, signal: new AbortController().signal });
    expect(out.provider).toBe('gemini');
    expect('answers' in out && out.answers).toHaveLength(2);
    expect(urls).toHaveLength(1);
  });

  it('falls through to Groq when Gemini is busy, and to OpenRouter when Groq returns junk', async () => {
    const seen: string[] = [];
    const fetcher = (async (u: string) => {
      const url = String(u);
      seen.push(url.includes('groq') ? 'groq' : url.includes('openrouter') ? 'openrouter' : 'gemini');
      if (url.includes('googleapis')) return new Response('{}', { status: 429 });
      if (url.includes('groq')) return openAiReply('not json at all');
      return openAiReply(answers);
    }) as unknown as typeof fetch;
    const out = await callAi(decide, { gemini: { apiKey: 'k', model: 'gemini-x' }, extras, fetcher, signal: new AbortController().signal });
    expect(out.provider).toBe('openrouter');
    expect(seen).toEqual(['gemini', 'gemini', 'groq', 'openrouter']);
  });

  it('tries a second Gemini model, with its own free quota, before leaving Gemini', async () => {
    const urls: string[] = [];
    const fetcher = (async (u: string) => {
      const url = String(u);
      urls.push(url);
      return url.includes('gemini-x:') ? new Response('{}', { status: 429 }) : geminiReply(answers);
    }) as unknown as typeof fetch;
    const out = await callAi(decide, { gemini: { apiKey: 'k', model: 'gemini-x' }, extras, fetcher, signal: new AbortController().signal });
    expect(out.provider).toBe('gemini-fallback');
    expect(urls).toHaveLength(2);
    expect(urls[1]).toContain(`/models/${FALLBACK_MODEL}:generateContent`);
  });

  it('moves on when a provider hangs past its time slot, without waiting on its second model too', async () => {
    let google = 0;
    const fetcher = ((u: string, init: RequestInit) => {
      if (String(u).includes('googleapis')) {
        google++;
        return new Promise<Response>((_, reject) => init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
      }
      return Promise.resolve(openAiReply(answers));
    }) as unknown as typeof fetch;
    const out = await callAi(decide, { gemini: { apiKey: 'k', model: 'gemini-x' }, extras, fetcher, signal: new AbortController().signal, perProviderMs: 50 });
    expect(out.provider).toBe('groq');
    expect(google).toBe(1);
  });

  it('reports 429 when every provider is busy, and 503 when none is configured', async () => {
    const busy = (async () => new Response('{}', { status: 429 })) as unknown as typeof fetch;
    await expect(callAi(decide, { gemini: { apiKey: 'k', model: 'gemini-x' }, extras, fetcher: busy, signal: new AbortController().signal })).rejects.toMatchObject({ status: 429 });
    await expect(callAi(decide, { extras: [], fetcher: busy, signal: new AbortController().signal })).rejects.toMatchObject({ status: 503 });
  });

  it('defaults Groq to its supported replacement model with light reasoning kept out of the reply', async () => {
    expect(extraProviders({ GROQ_API_KEY: 'g' })[0]).toMatchObject({ name: 'groq', model: 'openai/gpt-oss-120b' });
    let sent: { headers: Record<string, string>; body: Record<string, unknown> } | null = null;
    const fetcher = (async (_u: string, init: RequestInit) => {
      sent = { headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) as Record<string, unknown> };
      return openAiReply(answers);
    }) as unknown as typeof fetch;
    await callOpenAiCompatible(decide, extraProviders({ GROQ_API_KEY: 'g' })[0]!, fetcher, new AbortController().signal);
    expect(sent!.body).toMatchObject({ model: 'openai/gpt-oss-120b', reasoning_effort: 'low', include_reasoning: false, response_format: { type: 'json_object' } });
    expect(sent!.body.max_tokens as number).toBeGreaterThan(3_072);
  });

  it('names BriefReady to OpenRouter and asks its free router for low, hidden reasoning', async () => {
    let sent: { headers: Record<string, string>; body: Record<string, unknown> } | null = null;
    const fetcher = (async (_u: string, init: RequestInit) => {
      sent = { headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) as Record<string, unknown> };
      return openAiReply(answers);
    }) as unknown as typeof fetch;
    await callOpenAiCompatible(decide, extraProviders({ OPENROUTER_API_KEY: 'o' })[0]!, fetcher, new AbortController().signal);
    expect(sent!.headers).toMatchObject({ 'HTTP-Referer': 'https://thanmaybd-maker.github.io/briefready/', 'X-Title': 'BriefReady', Authorization: 'Bearer o' });
    expect(sent!.body).toMatchObject({ model: 'openrouter/free', reasoning: { effort: 'low', exclude: true } });
    expect(sent!.body).not.toHaveProperty('include_reasoning');
  });

  it('only adds providers that have a key, with overridable models', () => {
    expect(extraProviders({})).toEqual([]);
    expect(extraProviders({ GROQ_API_KEY: 'g', GROQ_MODEL: 'openai/gpt-oss-120b' })[0]).toMatchObject({ name: 'groq', model: 'openai/gpt-oss-120b' });
    expect(extraProviders({ OPENROUTER_API_KEY: 'o' })[0]).toMatchObject({ name: 'openrouter', model: 'openrouter/free' });
  });

  it('retries openrouter/free on unrouted 404 or captive-portal HTML 200 before giving up', async () => {
    let calls = 0;
    const fetcher = (async () => {
      calls++;
      if (calls === 1) return new Response('{}', { status: 404 });
      if (calls === 2) return new Response('<html>502 Bad Gateway</html>', { status: 200 });
      return openAiReply(answers);
    }) as unknown as typeof fetch;
    const out = await callOpenAiCompatible(decide, extraProviders({ OPENROUTER_API_KEY: 'o' })[0]!, fetcher, new AbortController().signal);
    expect(calls).toBe(3);
    expect('answers' in out && out.answers).toHaveLength(2);
  });

  it('caps openrouter/free retries on 429 quota to 2 total calls instead of bursting 3x', async () => {
    let calls = 0;
    const fetcher = (async () => {
      calls++;
      return new Response('{}', { status: 429 });
    }) as unknown as typeof fetch;
    await expect(
      callOpenAiCompatible(decide, extraProviders({ OPENROUTER_API_KEY: 'o' })[0]!, fetcher, new AbortController().signal),
    ).rejects.toMatchObject({ status: 429, upstream: 429 });
    expect(calls).toBe(2);
  });

  it('turns HTML 200 captive-portal responses from Gemini into typed 502 GatewayError (ZD-CONN-02)', async () => {
    const fetcher = (async () => new Response('<html>proxy login</html>', { status: 200 })) as unknown as typeof fetch;
    await expect(callAi(decide, { gemini: { apiKey: 'k', model: 'gemini-x' }, extras: [], fetcher, signal: new AbortController().signal })).rejects.toMatchObject({ status: 502 });
  });
});
