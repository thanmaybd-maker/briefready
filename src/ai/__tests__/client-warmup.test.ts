import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NeuralAiClient } from '../client';
import type { LocalReadiness } from '../types';
import type { Review } from '../../engine/types';

/**
 * A stand-in for the model worker: it answers commands one at a time, in order, like the real one
 * (worker.ts serializes its queue). A plain warm-up answers `ready` with no report; a warm-up with a
 * canary answers with the self-test report.
 */
const REPORT: LocalReadiness = {
  profile: 'warm',
  checks: [
    { stage: 'router', model: 'm1', state: 'ready', ms: 10 },
    { stage: 'nli', model: 'm2', state: 'ready', ms: 10 },
    { stage: 'qa', model: 'm3', state: 'ready', ms: 10 },
  ],
} as unknown as LocalReadiness;

let failNext = 0;
class FakeWorker {
  static last: FakeWorker | null = null;
  private listeners: Record<string, ((ev: unknown) => void)[]> = {};
  private queue: Promise<void> = Promise.resolve();
  constructor() {
    FakeWorker.last = this;
  }
  addEventListener(type: string, fn: (ev: unknown) => void) {
    (this.listeners[type] ??= []).push(fn);
  }
  private emit(data: unknown) {
    for (const fn of this.listeners.message ?? []) fn({ data });
  }
  postMessage(msg: { type: string; canary?: unknown }) {
    if (msg.type !== 'warmup') return;
    this.queue = this.queue.then(async () => {
      await new Promise((r) => setTimeout(r, 5));
      if (failNext > 0) {
        failNext--;
        this.emit({ type: 'error', message: 'download dropped' });
        return;
      }
      this.emit(msg.canary ? { type: 'ready', report: REPORT } : { type: 'ready' });
    });
  }
  terminate() {}
}

const canary = { request: 'sample', findings: [] } as unknown as Review;

beforeEach(() => {
  failNext = 0;
  vi.stubGlobal('Worker', FakeWorker);
});
afterEach(() => vi.unstubAllGlobals());

describe('NeuralAiClient warm-up and self-test', () => {
  it('still returns the self-test report when a plain preload started first (a restored brief on entry)', async () => {
    const client = new NeuralAiClient('warm');
    const preload = client.warmup();
    const proof = client.warmup(canary);
    await expect(proof).resolves.toEqual(REPORT);
    await expect(preload).resolves.not.toBeUndefined();
    expect(client.lastReadiness).toEqual(REPORT);
  });

  it('shares one self-test between every caller once it has started', async () => {
    const client = new NeuralAiClient('warm');
    const a = client.warmup(canary);
    const b = client.warmup(canary);
    const c = client.warmup();
    expect(b).toBe(a);
    expect(c).toBe(a);
    await expect(a).resolves.toEqual(REPORT);
  });

  it('lets a failed warm-up be tried again instead of sticking for the session', async () => {
    const client = new NeuralAiClient('warm');
    failNext = 1;
    await expect(client.warmup(canary)).rejects.toThrow('download dropped');
    await expect(client.warmup(canary)).resolves.toEqual(REPORT);
  });
});
