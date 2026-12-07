/**
 * Chrome's built-in model (the Prompt API, Gemini Nano) as a free, keyless, on-device tier for "Let AI
 * decide". Used only when the model is already downloaded ('available'): BriefReady never starts a
 * multi-gigabyte download on someone's behalf. Any failure returns null and the next tier takes over.
 */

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
export async function browserAiReady(): Promise<boolean> {
  const lm = api();
  if (!lm) return false;
  try {
    return (await lm.availability()) === 'available';
  } catch {
    return false;
  }
}

const SYSTEM = [
  'You help a freelancer finish a project brief. For every open question choose the single most sensible answer a non-technical client would accept.',
  'Each answer is one or two plain sentences about the client ("the client", never "you"), at most 300 characters.',
  '"quickly" or "ASAP" means launching within two to three weeks of design approval, to be confirmed; "modern" means a clean look with plenty of white space and simple navigation.',
  'Never invent dates, amounts, brands or services the client did not mention. Never answer with a question or a placeholder.',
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

/** Answers every question in one prompt, or returns null. Results still pass the caller's checks. */
export async function decideWithBrowserAi(request: string, questions: BrowserQuestion[], signal: AbortSignal): Promise<{ id: string; answer: string }[] | null> {
  const lm = api();
  if (!lm || !questions.length || !(await browserAiReady())) return null;
  let session: PromptSession | null = null;
  try {
    session = await lm.create({ initialPrompts: [{ role: 'system', content: SYSTEM }], signal });
    const text = await session.prompt(JSON.stringify({ request: request.slice(0, 6_000), questions }), { responseConstraint: SCHEMA, signal });
    const parsed: unknown = JSON.parse(text);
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
