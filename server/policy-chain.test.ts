/**
 * Gate D1 (gates/engine6): one rule book for every AI path, checked on the wire. The prompt-level test
 * (src/ai/__tests__/engine5-ai.test.ts) proves each prompt string carries the rules; this one proves every
 * provider in the fallback chain is actually sent them, in every mode: Gemini, its fallback model, Groq and
 * OpenRouter. Test data only; no network, no real keys.
 */
import { describe, expect, it } from 'vitest';
import { ANSWER_RULES, DECISION_DEFINITIONS, EVIDENCE_RULES } from '../src/engine/policy';
import { CANARY_INPUT, callAi, extraProviders, FALLBACK_MODEL, type CloudInput } from './gemini-core';

const KEYS = { gemini: 'gem-TEST-1', groq: 'gsk_TEST_2', or: 'sk-or-TEST-3' };
const extras = extraProviders({ GROQ_API_KEY: KEYS.groq, OPENROUTER_API_KEY: KEYS.or });
const gemini = { apiKey: KEYS.gemini, model: 'gemini-3.5-flash-lite' };
const REQUEST = 'Need a 4-page website for my pottery studio on Wix, live by 20 March. No online shop.';

const INPUTS: Record<'review' | 'decide' | 'suggest', CloudInput> = {
  review: { mode: 'review', request: REQUEST },
  decide: { mode: 'decide', request: REQUEST, questions: [{ id: 'q-budget', decision: 'budget', question: 'What is the budget?' }] },
  suggest: { mode: 'suggest', request: REQUEST, question: 'What is the budget?', decision: 'budget', currentValue: '' },
};

interface Sent { provider: string; url: string; headers: Record<string, string>; body: Record<string, unknown> }

/** Records every outgoing request (URL, headers, parsed body) and fails each one, so all four are tried. */
function failingChain() {
  const sent: Sent[] = [];
  const fetcher = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    const provider = u.includes('generativelanguage') ? (u.includes(FALLBACK_MODEL) ? 'gemini-fallback' : 'gemini') : u.includes('groq') ? 'groq' : 'openrouter';
    sent.push({ provider, url: u, headers: Object.fromEntries(new Headers(init?.headers).entries()), body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown> });
    return new Response('{}', { status: provider === 'gemini' ? 429 : 500 });
  }) as typeof fetch;
  return { fetcher, sent };
}

/** The rules text each provider received: Gemini's system instruction, or the OpenAI-style system message. */
function rulesSent(s: Sent): string {
  const b = s.body as { systemInstruction?: { parts?: { text?: string }[] }; messages?: { role: string; content: string }[] };
  if (s.provider.startsWith('gemini')) return b.systemInstruction?.parts?.[0]?.text ?? '';
  return b.messages?.find((m) => m.role === 'system')?.content ?? '';
}

describe('every provider in the chain is sent the same rule book (D1)', () => {
  for (const [mode, input] of Object.entries(INPUTS)) {
    it(`${mode}: Gemini, its fallback model, Groq and OpenRouter all receive every definition and evidence rule, word for word`, async () => {
      const { fetcher, sent } = failingChain();
      await expect(callAi(input, { gemini, extras, fetcher, signal: AbortSignal.timeout(5_000) })).rejects.toThrow();
      expect(sent.map((s) => s.provider)).toEqual(['gemini', 'gemini-fallback', 'groq', 'openrouter']);
      const texts = sent.map(rulesSent);
      for (const [i, text] of texts.entries()) {
        for (const def of Object.values(DECISION_DEFINITIONS)) expect(text, `${sent[i]!.provider} lacks a definition`).toContain(def);
        for (const rule of EVIDENCE_RULES) expect(text, `${sent[i]!.provider} lacks an evidence rule`).toContain(rule);
        if (mode !== 'review') for (const rule of ANSWER_RULES) expect(text, `${sent[i]!.provider} lacks an answer rule`).toContain(rule);
      }
      // The same instructions everywhere: the OpenAI-style providers only add the JSON schema after them.
      expect(texts[1]).toBe(texts[0]);
      for (const t of texts.slice(2)) expect(t.startsWith(texts[0]!)).toBe(true);
    });
  }

  it('the client text travels only in the user turn, never inside the rules', async () => {
    const { fetcher, sent } = failingChain();
    await expect(callAi(INPUTS.decide, { gemini, extras, fetcher, signal: AbortSignal.timeout(5_000) })).rejects.toThrow();
    for (const s of sent) {
      expect(rulesSent(s)).not.toContain('pottery studio');
      expect(JSON.stringify(s.body)).toContain('pottery studio');
    }
  });

  it('each key goes only to its own provider, and never in a body', async () => {
    const { fetcher, sent } = failingChain();
    await expect(callAi(INPUTS.review, { gemini, extras, fetcher, signal: AbortSignal.timeout(5_000) })).rejects.toThrow();
    for (const s of sent) {
      const body = JSON.stringify(s.body);
      for (const key of Object.values(KEYS)) expect(body).not.toContain(key);
      const auth = JSON.stringify(s.headers) + s.url;
      const own = s.provider.startsWith('gemini') ? KEYS.gemini : s.provider === 'groq' ? KEYS.groq : KEYS.or;
      expect(auth).toContain(own);
      for (const key of Object.values(KEYS).filter((k) => k !== own)) expect(auth).not.toContain(key);
    }
  });

  it('a provider that answers with something other than the schema hands over to the next one', async () => {
    const answer = JSON.stringify({ answers: [{ id: 'q-deadline', answer: 'Launch within two to three weeks of design approval; exact date to be confirmed with the client.' }] });
    const fetcher = (async (url: string | URL) => {
      const u = String(url);
      if (u.includes('generativelanguage')) return new Response('{}', { status: 500 });
      if (u.includes('groq')) return new Response(JSON.stringify({ choices: [{ message: { content: 'Sure! The deadline is Confirmed: next week.' } }] }), { status: 200 });
      return new Response(JSON.stringify({ choices: [{ message: { content: answer } }] }), { status: 200 });
    }) as typeof fetch;
    const r = await callAi(CANARY_INPUT, { gemini, extras, fetcher, signal: AbortSignal.timeout(5_000) });
    expect(r.provider).toBe('openrouter');
  });
});
