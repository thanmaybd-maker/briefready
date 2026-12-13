import { afterEach, describe, expect, it, vi } from 'vitest';
import { browserAiReady, decideWithBrowserAi } from '../browserAi';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('browserAi (Chrome Prompt API wrapper)', () => {
  it('returns false immediately when AbortSignal is already aborted or API is missing', async () => {
    const avail = vi.fn().mockResolvedValue('available');
    vi.stubGlobal('LanguageModel', { availability: avail, create: vi.fn() });

    const ac = new AbortController();
    ac.abort();
    expect(await browserAiReady(ac.signal)).toBe(false);
    expect(avail).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
    expect(await browserAiReady()).toBe(false);
  });

  it('strips markdown code fences before parsing JSON answers', async () => {
    const destroy = vi.fn();
    vi.stubGlobal('LanguageModel', {
      availability: vi.fn().mockResolvedValue('available'),
      create: vi.fn().mockResolvedValue({
        prompt: vi.fn().mockResolvedValue('```json\n{"answers":[{"id":"q-budget","answer":"Budget to be confirmed with the client."}]}\n```'),
        destroy,
      }),
    });

    const out = await decideWithBrowserAi(
      'Build a website.',
      [{ id: 'q-budget', decision: 'budget', question: 'What is your budget?' }],
      new AbortController().signal,
    );
    expect(out).toEqual([{ id: 'q-budget', answer: 'Budget to be confirmed with the client.' }]);
    expect(destroy).toHaveBeenCalledTimes(1);
  });
});
