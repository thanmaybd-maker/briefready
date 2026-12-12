import { afterEach, describe, expect, it, vi } from 'vitest';
import { NeuralAiClient } from '../client';
import { NeuralEnsemblePipeline } from '../pipeline';
import { Stage2Nli } from '../stage2-nli';
import type { WorkerInboundMessage } from '../worker';
import type { Review } from '../../engine/types';

const pair = { premise: 'The client ruled out logins.', hypothesis: 'Provide an account login.' };
const scores = [{ entailment: 0.01, neutral: 0.02, contradiction: 0.97 }];

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('proposal verification stays inside the resident NLI session', () => {
  it('does not start a worker, load weights or take a cold model through initialization', async () => {
    const worker = vi.fn();
    vi.stubGlobal('Worker', worker);
    const load = vi.spyOn(Stage2Nli.prototype, 'load').mockRejectedValue(new Error('no network'));
    await expect(new NeuralAiClient().verifyProposals([pair])).resolves.toBeNull();
    await expect(new NeuralEnsemblePipeline().verifyProposals([pair])).resolves.toBeNull();
    expect(worker).not.toHaveBeenCalled();
    expect(load).not.toHaveBeenCalled();
  });

  it.each(['compact', 'warm'] as const)('scores only valid pairs on a loaded %s model', async memoryProfile => {
    const pipe = new NeuralEnsemblePipeline({ memoryProfile });
    const model = vi.fn(async () => ({ logits: { dims: [1, 3], data: Float32Array.of(8, 0, -1) } }));
    const tokenizer = vi.fn(() => ({}));
    const nli = new Stage2Nli('test');
    Object.assign(nli, { model, tokenizer });
    Object.assign(pipe, { nli });
    const load = vi.spyOn(nli, 'load');
    expect(await pipe.verifyProposals(Array(25).fill(pair))).toBeNull();
    expect(await pipe.verifyProposals([{ ...pair, hypothesis: 'x'.repeat(321) }])).toBeNull();
    expect(await pipe.verifyProposals([{ ...pair, premise: '  ' }])).toBeNull();
    expect(model).not.toHaveBeenCalled();
    const result = await pipe.verifyProposals([pair]);
    expect(tokenizer).toHaveBeenCalledWith([pair.premise], expect.objectContaining({ text_pair: [pair.hypothesis] }));
    expect(result?.[0]?.contradiction).toBeGreaterThan(0.99);
    expect(load).not.toHaveBeenCalled();
    model.mockResolvedValueOnce({ logits: { dims: [1, 3], data: Float32Array.of(NaN, 2, 3) } });
    await expect(pipe.verifyProposals([pair])).resolves.toBeNull();
    model.mockRejectedValueOnce(new Error('inference failed'));
    await expect(pipe.verifyProposals([pair])).resolves.toBeNull();
  });
});

class TestWorker extends EventTarget {
  messages: WorkerInboundMessage[] = [];
  postMessage(msg: WorkerInboundMessage) {
    this.messages.push(msg);
    if (msg.type === 'warmup') this.reply({ type: 'ready' });
  }
  terminate = vi.fn();
  reply(data: unknown) {
    this.dispatchEvent(new MessageEvent('message', { data }));
  }
}

async function warm() {
  const worker = new TestWorker();
  vi.stubGlobal('Worker', class { constructor() { return worker; } });
  const client = new NeuralAiClient('compact');
  await client.warmup();
  return { client, worker };
}

describe('verify-proposals RPC', () => {
  it('the worker abstains before warmup and uses the existing pipeline afterwards', async () => {
    const scope = new EventTarget();
    const postMessage = vi.fn();
    vi.stubGlobal('self', Object.assign(scope, { postMessage }));
    const verify = vi.spyOn(NeuralEnsemblePipeline.prototype, 'verifyProposals').mockResolvedValue(scores);
    const warmup = vi.spyOn(NeuralEnsemblePipeline.prototype, 'warmup').mockResolvedValue();
    await import('../worker');
    const send = (data: WorkerInboundMessage) => scope.dispatchEvent(new MessageEvent('message', { data }));
    send({ type: 'verify-proposals', requestId: 1, pairs: [pair] });
    send({ type: 'warmup', memoryProfile: 'compact' });
    send({ type: 'verify-proposals', requestId: 2, pairs: [pair] });
    await vi.waitFor(() => expect(postMessage).toHaveBeenCalledTimes(3));
    expect(postMessage).toHaveBeenNthCalledWith(1, { type: 'verify-result', requestId: 1, scores: null });
    expect(postMessage).toHaveBeenNthCalledWith(3, { type: 'verify-result', requestId: 2, scores });
    expect(verify).toHaveBeenCalledTimes(1);
    expect(verify.mock.instances[0]).toBe(warmup.mock.instances[0]);
  });

  it('keeps independent reply IDs and does not invalidate a review in progress', async () => {
    const { client, worker } = await warm();
    const review = { findings: [] } as unknown as Review;
    const running = client.enhance(review);
    const first = client.verifyProposals([pair]);
    const second = client.verifyProposals([pair]);
    expect(worker.messages[2]).toEqual({ type: 'verify-proposals', requestId: 2, pairs: [pair] });
    expect(client.isLatest(1)).toBe(true);
    worker.reply({ type: 'verify-result', requestId: 3, scores });
    worker.reply({ type: 'error', requestId: 2, message: 'NLI unavailable' });
    worker.reply({ type: 'result', requestId: 1, review, bundle: {} });
    await expect(first).resolves.toBeNull();
    await expect(second).resolves.toEqual(scores);
    await expect(running).resolves.toMatchObject({ review });
  });

  it('bounds the batch and rejects incomplete, non-probability or corrupt scores', async () => {
    const { client, worker } = await warm();
    expect(await client.verifyProposals(Array(25).fill(pair))).toBeNull();
    expect(await client.verifyProposals([{ ...pair, premise: 'z'.repeat(321) }])).toBeNull();
    expect(worker.messages).toHaveLength(1);
    for (const bad of [null, [], [null], [scores[0], scores[0]], [{ ...scores[0], neutral: NaN }], [{ ...scores[0], neutral: 0.8 }]]) {
      const pending = client.verifyProposals([pair]);
      worker.reply({ type: 'verify-result', requestId: worker.messages.length - 1, scores: bad });
      await expect(pending).resolves.toBeNull();
    }
  });

  it.each(['abort', 'dispose', 'crash', 'timeout', 'post failure'])('settles without stale scores or timers on %s', async failure => {
    vi.useFakeTimers();
    const { client, worker } = await warm();
    const controller = new AbortController();
    if (failure === 'post failure') vi.spyOn(worker, 'postMessage').mockImplementationOnce(() => { throw new Error('worker unavailable'); });
    const pending = client.verifyProposals([pair], controller.signal);
    if (failure === 'abort') controller.abort();
    if (failure === 'dispose') client.dispose();
    if (failure === 'crash') worker.dispatchEvent(new Event('error'));
    if (failure === 'timeout') vi.advanceTimersByTime(5000);
    worker.reply({ type: 'verify-result', requestId: 1, scores });
    await expect(pending).resolves.toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});
