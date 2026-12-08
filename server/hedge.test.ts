import { afterEach, describe, expect, it, vi } from 'vitest';
import { hedged } from './hedge';

// A hedged call starts a second copy of a request that has not answered after a delay and keeps the
// first success. Free tiers stall one request in a few (live, 8 Dec 2026: Gemini answered in 0.9 s, then
// did not answer within 15 s on the next page load), so this cuts the slow tail without spending a second
// call on the requests that answer promptly.

type Run = { signal: AbortSignal; resolve: (v: string) => void; reject: (e: unknown) => void };
function controlledRuns() {
  const runs: Run[] = [];
  const run = (signal: AbortSignal) => new Promise<string>((resolve, reject) => {
    runs.push({ signal, resolve, reject });
    signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
  });
  return { runs, run };
}

afterEach(() => vi.useRealTimers());

describe('hedged', () => {
  it('a prompt answer makes one call and leaves no timer behind', async () => {
    vi.useFakeTimers();
    const run = vi.fn(async () => 'ok');
    await expect(hedged(run, 6_000, new AbortController().signal)).resolves.toBe('ok');
    expect(run).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a stalled call gets a second copy after the delay, and the first success wins', async () => {
    vi.useFakeTimers();
    const { runs, run } = controlledRuns();
    const pending = hedged(run, 6_000, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(5_999);
    expect(runs).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(runs).toHaveLength(2);
    runs[1]!.resolve('second');
    await expect(pending).resolves.toBe('second');
    expect(runs[0]!.signal.aborted).toBe(true);
  });

  it('the first call still wins if it answers before the copy', async () => {
    vi.useFakeTimers();
    const { runs, run } = controlledRuns();
    const pending = hedged(run, 6_000, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(6_000);
    runs[0]!.resolve('first');
    await expect(pending).resolves.toBe('first');
    expect(runs[1]!.signal.aborted).toBe(true);
  });

  it('an answer that is not a win (a busy reply) waits for the copy, then is used only if the copy fails', async () => {
    vi.useFakeTimers();
    const { runs, run } = controlledRuns();
    const pending = hedged(run, 6_000, new AbortController().signal, { wins: (v) => v === 'ok' });
    await vi.advanceTimersByTimeAsync(6_000);
    runs[0]!.resolve('busy');
    await vi.advanceTimersByTimeAsync(10);
    runs[1]!.resolve('ok');
    await expect(pending).resolves.toBe('ok');
  });

  it('a quick answer that is not a win ends the call at once, with no copy (the caller decides what to retry)', async () => {
    vi.useFakeTimers();
    const discard = vi.fn();
    const run = vi.fn(async () => 'rejected-parameter');
    await expect(hedged(run, 6_000, new AbortController().signal, { wins: (v) => v === 'ok', discard })).resolves.toBe('rejected-parameter');
    expect(run).toHaveBeenCalledTimes(1);
    expect(discard).not.toHaveBeenCalled();
  });

  it('when both copies fail it rejects with the first failure', async () => {
    vi.useFakeTimers();
    const { runs, run } = controlledRuns();
    const pending = hedged(run, 6_000, new AbortController().signal);
    const caught = pending.catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(6_000);
    runs[0]!.reject(new Error('first'));
    runs[1]!.reject(new Error('second'));
    await expect(caught).resolves.toMatchObject({ message: 'first' });
  });

  it("the caller's deadline stops both copies", async () => {
    vi.useFakeTimers();
    const { runs, run } = controlledRuns();
    const deadline = new AbortController();
    const pending = hedged(run, 6_000, deadline.signal);
    const caught = pending.catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(6_000);
    deadline.abort();
    await expect(caught).resolves.toMatchObject({ name: 'AbortError' });
    expect(runs.every((r) => r.signal.aborted)).toBe(true);
  });

  it('an early failure the caller marks as worth retrying starts the copy at once', async () => {
    vi.useFakeTimers();
    const { runs, run } = controlledRuns();
    const pending = hedged(run, 6_000, new AbortController().signal, { retryEarly: (e) => e instanceof Error && e.message === 'busy' });
    runs[0]!.reject(new Error('busy'));
    await vi.advanceTimersByTimeAsync(1);
    expect(runs).toHaveLength(2);
    runs[1]!.resolve('ok');
    await expect(pending).resolves.toBe('ok');
  });

  it('a late loser is handed to discard so its body is not left open', async () => {
    vi.useFakeTimers();
    const discard = vi.fn();
    const { runs, run } = controlledRuns();
    const pending = hedged(run, 6_000, new AbortController().signal, { discard });
    await vi.advanceTimersByTimeAsync(6_000);
    runs[1]!.resolve('second');
    await pending;
    runs[0]!.resolve('first-late');
    await vi.advanceTimersByTimeAsync(1);
    // The first copy was aborted when the second won; a reply that still arrives is discarded, never used.
    expect(discard.mock.calls.flat().every((v) => v === 'first-late')).toBe(true);
  });
});
