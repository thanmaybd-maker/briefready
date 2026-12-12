import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NeuralAiClient } from '../client';
import { analyze } from '../../engine';
import type { WorkerInboundMessage, WorkerOutboundMessage } from '../worker';
import type { LocalReadiness } from '../types';

const sample = analyze('Build a website for a bakery.');
const report: LocalReadiness = {
  profile: 'compact', totalMs: 5,
  checks: [
    { stage: 'router', model: 'm1', state: 'ready', ms: 1 },
    { stage: 'nli', model: 'm2', state: 'ready', ms: 1 },
    { stage: 'qa', model: 'm3', state: 'verified-unloaded', ms: 3 },
  ],
};

class WorkerDouble extends EventTarget {
  postMessage = vi.fn<(msg: WorkerInboundMessage) => void>();
  terminate = vi.fn();
  reply(data: WorkerOutboundMessage) {
    this.dispatchEvent(new MessageEvent('message', { data }));
  }
}
let first: WorkerDouble;
let next: WorkerDouble;
beforeEach(() => {
  vi.useFakeTimers();
  first = new WorkerDouble();
  next = new WorkerDouble();
  let created = 0;
  vi.stubGlobal('Worker', class {
    constructor() { return created++ === 0 ? first : next; }
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('worker recovery on compact devices', () => {
  it('does not cache an incomplete self-test as proof of three models', async () => {
    const client = new NeuralAiClient('compact');
    const warm = client.warmup(sample);
    first.reply({ type: 'ready', report: { ...report, checks: report.checks.slice(0, 2) } });
    await warm;
    const retry = client.warmup(sample);
    first.reply({ type: 'ready', report });
    await expect(retry).resolves.toEqual(report);
  });

  it('keeps a worker alive while the page is hidden', async () => {
    vi.stubGlobal('document', { hidden: true });
    const client = new NeuralAiClient('compact');
    const warm = client.warmup(sample);
    vi.advanceTimersByTime(240_000);
    expect(first.terminate).not.toHaveBeenCalled();
    first.reply({ type: 'ready', report });
    await expect(warm).resolves.toEqual(report);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps slow downloads alive but releases every waiter on a silent worker and retries sequentially', async () => {
    const client = new NeuralAiClient('compact');
    const waiting = Promise.allSettled([client.warmup(sample), client.enhance(sample), client.decide(sample, [], '')]);
    expect(first.postMessage).toHaveBeenCalledWith(expect.objectContaining({ parallelLoad: true }));
    vi.advanceTimersByTime(90_000);
    first.reply({ type: 'progress', event: { stage: 'router', status: 'Loading', progress: 33 } });
    vi.advanceTimersByTime(90_000);
    expect(first.terminate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(31_000);
    expect(first.terminate).toHaveBeenCalledOnce();
    expect((await waiting).map(r => r.status)).toEqual(['rejected', 'rejected', 'rejected']);
    const retried = client.warmup(sample);
    expect(next.postMessage).toHaveBeenCalledWith(expect.objectContaining({ parallelLoad: false, threads: 1 }));
    first.reply({ type: 'ready' });
    next.reply({ type: 'ready', report });
    await expect(retried).resolves.toEqual(report);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears stale proof on transport loss and ignores replies from a retired worker', async () => {
    const client = new NeuralAiClient('compact');
    const warm = client.warmup(sample);
    first.reply({ type: 'ready', report });
    await warm;
    first.dispatchEvent(new Event('messageerror'));
    expect(client.lastReadiness).toBeNull();
    const retry = client.warmup(sample);
    first.reply({ type: 'ready' });
    next.reply({ type: 'ready', report });
    await expect(retry).resolves.toEqual(report);
  });

  it('removes a failed post from the warm-up queue so the retry gets its own report', async () => {
    const client = new NeuralAiClient('compact');
    first.postMessage.mockImplementationOnce(() => { throw new Error('transport unavailable'); });
    await expect(client.warmup(sample)).rejects.toThrow('transport unavailable');
    expect(first.terminate).toHaveBeenCalledOnce();
    const retry = client.warmup(sample);
    next.reply({ type: 'ready', report });
    await expect(retry).resolves.toEqual(report);
  });
});
