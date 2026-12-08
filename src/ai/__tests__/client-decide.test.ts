import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NeuralAiClient } from '../client';
import type { LocalDecideInput } from '../types';

/** A stand-in worker that answers "decide" in order, or fails it with the request id like the real one. */
let mode: 'answer' | 'fail' | 'silent' = 'answer';
class FakeWorker {
  static last: FakeWorker | null = null;
  posted: { type: string; requestId?: number }[] = [];
  private listeners: Record<string, ((ev: unknown) => void)[]> = {};
  constructor() {
    FakeWorker.last = this;
  }
  addEventListener(type: string, fn: (ev: unknown) => void) {
    (this.listeners[type] ??= []).push(fn);
  }
  emit(type: string, data: unknown) {
    for (const fn of this.listeners[type] ?? []) fn(type === 'message' ? { data } : data);
  }
  postMessage(msg: { type: string; requestId?: number; input?: LocalDecideInput }) {
    this.posted.push(msg);
    if (msg.type !== 'decide' || mode === 'silent') return;
    setTimeout(() => {
      if (mode === 'fail') {
        this.emit('message', { type: 'error', requestId: msg.requestId, message: 'model failed' });
        return;
      }
      const q = msg.input!.questions[0]!;
      this.emit('message', { type: 'decided', requestId: msg.requestId, result: { answers: [{ id: q.id, answer: q.options[1], score: 0.5, margin: 0.3, evidence: '' }], abstained: [], ms: 9, models: ['r', 'n'] } });
    }, 5);
  }
  terminate() {}
}

const input: LocalDecideInput = {
  request: 'Need it asap.',
  clauses: ['Need it asap'],
  questions: [{ id: 'q1', decision: 'deadline', question: 'When?', options: ['No fixed date yet.', 'Launch within two to three weeks.'] }],
};

beforeEach(() => {
  mode = 'answer';
  vi.stubGlobal('Worker', FakeWorker);
});
afterEach(() => vi.unstubAllGlobals());

describe('NeuralAiClient.decide', () => {
  it('sends the points to the worker and returns its choice', async () => {
    const client = new NeuralAiClient('compact');
    const out = await client.decide(input);
    expect(out.answers[0]).toMatchObject({ id: 'q1', answer: 'Launch within two to three weeks.' });
    expect(FakeWorker.last!.posted[0]).toMatchObject({ type: 'decide', memoryProfile: 'compact' });
  });

  it('rejects when the worker reports a failure for that request', async () => {
    mode = 'fail';
    await expect(new NeuralAiClient('warm').decide(input)).rejects.toThrow('model failed');
  });

  it('rejects waiting decisions when the worker crashes or the client is turned off', async () => {
    mode = 'silent';
    const a = new NeuralAiClient('warm');
    const crashed = a.decide(input);
    FakeWorker.last!.emit('error', { message: 'worker crashed' });
    await expect(crashed).rejects.toThrow('worker crashed');

    const b = new NeuralAiClient('warm');
    const stopped = b.decide(input);
    b.dispose();
    await expect(stopped).rejects.toThrow('turned off');
  });
});
