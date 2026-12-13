/**
 * Chrome's built-in model (the Prompt API, Gemini Nano) as a free, keyless, on-device tier for "Let AI
 * decide". Used only when the model is already downloaded ('available'): BriefReady never starts a
 * multi-gigabyte download on someone's behalf. Any failure returns null and the next tier takes over.
 */

import { policyLines, VAGUE_READINGS } from '../engine/policy';

export interface BrowserQuestion {
  id: string;
  decision: string;
  question: string;
}

interface PromptSession {
  prompt(input: string, options?: { responseConstraint?: object; signal?: AbortSignal }): Promise<string>;
  destroy(): void;
}

interface LanguageModelApi {
  availability(): Promise<string>;
  create(options: { initialPrompts: { role: 'system' | 'user' | 'assistant'; content: string }[]; signal?: AbortSignal }): Promise<PromptSession>;
}

function api(): LanguageModelApi | null {
  const lm = (globalThis as { LanguageModel?: unknown }).LanguageModel;
  if (!lm || typeof lm !== 'function' && typeof lm !== 'object') return null;
  const candidate = lm as Partial<LanguageModelApi>;
  return typeof candidate.availability === 'function' && typeof candidate.create === 'function' ? (candidate as LanguageModelApi) : null;
}

/** True when Chrome's on-device model is present and ready, without downloading anything. */
export async function browserAiReady(signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return false;
  const lm = api();
  if (!lm) return false;
  try {
    const avail = await lm.availability();
    if (signal?.aborted) return false;
    return avail === 'available';
  } catch {
    return false;
  }
}

/** Built from the same rule book as the cloud prompts (src/engine/policy.ts), so Chrome AI decides by the same rules. */
export const SYSTEM = [
  'You help a freelancer finish a project brief. For every open question choose the single most sensible answer a non-technical client would accept.',
  'Each answer is one or two plain sentences about the client ("the client", never "you"), at most 300 characters.',
  `Read vague words concretely: ${VAGUE_READINGS}`,
  ...policyLines('decide'),
].join('\n');

const SCHEMA = {
  type: 'object',
  required: ['answers'],
  properties: {
    answers: {
      type: 'array',
      items: { type: 'object', required: ['id', 'answer'], properties: { id: { type: 'string' }, answer: { type: 'string' } } },
    },
  },
};

function parseJsonObject(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  return JSON.parse(start >= 0 && end > start ? text.slice(start, end + 1) : text);
}

/** Answers every question in one prompt, or returns null. Results still pass the caller's checks. */
export async function decideWithBrowserAi(request: string, questions: BrowserQuestion[], signal: AbortSignal): Promise<{ id: string; answer: string }[] | null> {
  const lm = api();
  if (!lm || !questions.length || !(await browserAiReady(signal))) return null;
  let session: PromptSession | null = null;
  try {
    session = await lm.create({ initialPrompts: [{ role: 'system', content: SYSTEM }], signal });
    const text = await session.prompt(JSON.stringify({ request: request.slice(0, 6_000), questions }), { responseConstraint: SCHEMA, signal });
    const parsed: unknown = parseJsonObject(text);
    const list = (parsed as { answers?: unknown }).answers;
    if (!Array.isArray(list)) return null;
    const ids = new Set(questions.map((q) => q.id));
    return list
      .filter((a): a is { id: string; answer: string } => typeof a === 'object' && a !== null && typeof (a as { id?: unknown }).id === 'string' && typeof (a as { answer?: unknown }).answer === 'string')
      .filter((a) => ids.has(a.id) && a.answer.trim().length > 0)
      .map((a) => ({ id: a.id, answer: a.answer.trim().slice(0, 400) }));
  } catch {
    return null;
  } finally {
    session?.destroy();
  }
}
