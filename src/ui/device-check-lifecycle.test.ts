// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { localClient } from '../ai/localClient';
import type { WorkerInboundMessage, WorkerOutboundMessage } from '../ai/worker';
import type { LocalReadiness } from '../ai/types';
import { executeDeviceCheck } from './benchRunner';
import { useLocalAi } from './useLocalAi';
import { useReadiness } from './useReadiness';

vi.mock('../ai/cloud', () => ({ checkCloudReadiness: async () => ({ gateway: false, providers: [] }) }));
vi.mock('../ai/browserAi', () => ({ browserAiReady: async () => false }));

const report: LocalReadiness = {
  profile: 'compact', totalMs: 3,
  checks: [
    { stage: 'router', model: 'router', state: 'ready', ms: 1 },
    { stage: 'nli', model: 'nli', state: 'ready', ms: 1 },
    { stage: 'qa', model: 'qa', state: 'verified-unloaded', ms: 1 },
  ],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each(['cancel', 'failure', 'ok'] as const)('gives Device Check exclusive use of the worker until %s, then reproves the app models', async outcome => {
  vi.useFakeTimers();
  const events: string[] = [];
  class TestWorker extends EventTarget {
    static installed: TestWorker[] = [];
    id = TestWorker.installed.push(this);
    terminate() { events.push('stop ' + this.id); }
    reply(data: WorkerOutboundMessage) { this.dispatchEvent(new MessageEvent('message', { data })); }
    postMessage(msg: WorkerInboundMessage) {
      if (msg.type === 'enhance') {
        this.reply({
          type: 'result', requestId: msg.requestId, review: msg.review,
          bundle: {
            routes: [], demotions: [], exclusions: [], rescues: [], conflicts: [], extractions: [],
            timingsMs: { router: 0, nli: 0, qa: 0, total: 0 }, memoryProfile: 'compact',
          },
        });
      }
      if (msg.type !== 'warmup') return;
      events.push('load ' + this.id);
      if (this.id !== 2) this.reply({ type: 'ready', report });
    }
  }
  vi.stubGlobal('Worker', TestWorker);
  vi.stubGlobal('caches', { delete: async () => { events.push('clear'); }, has: async () => false });
  const dispatch = vi.fn();
  const hook = renderHook((text: string) => ({
    readiness: useReadiness(),
    local: useLocalAi({ composerText: text, reviewed: null, aiEnhanced: null, dispatch }),
  }), { initialProps: '' });
  await act(async () => vi.advanceTimersByTimeAsync(120).then(() => undefined));
  expect(hook.result.current.readiness.local.state).toBe('done');
  const ctrl = new AbortController();
  let completed!: Promise<string>;
  await act(async () => {
    completed = executeDeviceCheck('round3', { signal: ctrl.signal, clearCache: true })
      .then(r => r.ok ? 'ok' : 'failure', (error: Error) => error.name);
  });
  expect(events).toEqual(['load 1', 'stop 1', 'clear', 'load 2']);
  await expect(executeDeviceCheck('round2')).rejects.toThrow('already running');
  expect(hook.result.current.readiness.local.state).not.toBe('done');
  hook.rerender('Build a website.');
  await act(async () => {
    hook.result.current.readiness.refresh?.();
    void localClient().warmup().catch(() => null);
    await vi.advanceTimersByTimeAsync(11_000);
  });
  expect(TestWorker.installed).toHaveLength(2);
  await act(async () => {
    if (outcome === 'cancel') ctrl.abort();
    else if (outcome === 'failure') TestWorker.installed[1]?.reply({ type: 'error', message: 'download failed' });
    else TestWorker.installed[1]?.reply({ type: 'ready', report });
    expect(await completed).toBe(outcome === 'cancel' ? 'AbortError' : outcome);
  });
  await act(async () => vi.advanceTimersByTimeAsync(120).then(() => undefined));
  expect(events).toEqual(['load 1', 'stop 1', 'clear', 'load 2', 'stop 2', 'load 3']);
  expect(hook.result.current.readiness.local.state).toBe('done');
  expect(hook.result.current.local.phase).toBe('idle');
});
