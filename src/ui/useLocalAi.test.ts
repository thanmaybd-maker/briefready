// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReviewedRecord } from './state';

const mocks = vi.hoisted(() => ({ warmup: vi.fn(), enhance: vi.fn(), created: 0 }));
vi.mock('../ai/client', () => ({
  NeuralAiClient: class {
    constructor() { mocks.created++; }
    onProgress() { return () => undefined; }
    warmup() { return mocks.warmup(); }
    enhance(r: unknown) { return mocks.enhance(r); }
    dispose() {}
  },
}));

import { useLocalAi } from './useLocalAi';

type Props = { composerText: string; reviewed: ReviewedRecord | null };

beforeEach(() => {
  mocks.warmup.mockReset().mockResolvedValue(undefined);
  mocks.enhance.mockReset();
  mocks.created = 0;
  vi.stubGlobal('Worker', class {});
  delete window.__BRIEFREADY_TEST_NO_LOCAL_AI__;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function setup(initial: Props) {
  const dispatch = vi.fn();
  const hook = renderHook((p: Props) => useLocalAi({ ...p, aiEnhanced: null, dispatch }), { initialProps: initial });
  return { ...hook, dispatch };
}

describe('compulsory local models', () => {
  it('ignores an obsolete review when the user returns to the composer before inference completes', async () => {
    let finish!: (value: unknown) => void;
    mocks.enhance.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const text = 'Build a website.';
    const { dispatch, rerender, result } = setup({ composerText: text, reviewed: { text, findingChanges: [] } });
    rerender({ composerText: '', reviewed: null });
    await act(async () => finish({ review: { findings: [] }, bundle: { timingsMs: { total: 10 }, memoryProfile: 'compact' } }));
    expect(dispatch).not.toHaveBeenCalled();
    expect(result.current.phase).toBe('idle');
    expect(result.current.settledFor).toBeNull();
  });

  it('start loading as soon as the person types, before any review', async () => {
    const { rerender } = setup({ composerText: '', reviewed: null });
    expect(mocks.warmup).not.toHaveBeenCalled();
    rerender({ composerText: 'B', reviewed: null });
    await waitFor(() => expect(mocks.warmup).toHaveBeenCalledTimes(1));
    rerender({ composerText: 'Build', reviewed: null });
    expect(mocks.created).toBe(1);
  });

  it('run on every review with a fresh rules result and merge what they find', async () => {
    mocks.enhance.mockImplementation(async (review: { findings: unknown[] }) => ({
      review: { ...review, findings: [...review.findings, { id: 'ai-1', source: 'ai' }] },
      bundle: { timingsMs: { total: 5 }, memoryProfile: 'warm' },
    }));
    const text = 'Build a website with a contact form.';
    const { result, dispatch } = setup({ composerText: text, reviewed: { text, findingChanges: [] } });
    await waitFor(() => expect(result.current.settledFor).toBe(text));
    const sent = mocks.enhance.mock.calls[0]![0] as { request: string; findings: { source: string }[] };
    expect(sent.request).toBe(text);
    expect(sent.findings.every((f) => f.source !== 'ai')).toBe(true);
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'APPLY_AI_REVIEW', record: expect.objectContaining({ text, addedCount: 1 }) }));
    expect(result.current.phase).toBe('done');
  });

  it('settle quietly when the models cannot run, so the rules result and the refinement go ahead', async () => {
    mocks.enhance.mockRejectedValue(new Error('offline'));
    const text = 'Build a website.';
    const { result, dispatch } = setup({ composerText: text, reviewed: { text, findingChanges: [] } });
    await waitFor(() => expect(result.current.settledFor).toBe(text));
    expect(result.current.phase).toBe('unavailable');
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('stay off only under the test switch, and still let the review settle', async () => {
    window.__BRIEFREADY_TEST_NO_LOCAL_AI__ = true;
    const text = 'Build a website.';
    const { result } = setup({ composerText: text, reviewed: { text, findingChanges: [] } });
    await waitFor(() => expect(result.current.settledFor).toBe(text));
    expect(mocks.warmup).not.toHaveBeenCalled();
    expect(mocks.enhance).not.toHaveBeenCalled();
  });
});
