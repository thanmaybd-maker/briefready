import { afterEach, expect, it, vi } from 'vitest';
import { analyze } from '../../engine';
import { NeuralEnsemblePipeline } from '../pipeline';
import type { WorkerInboundMessage, WorkerOutboundMessage } from '../worker';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('coalesces duplicate download events and skips obsolete reviews queued during cold boot', async () => {
  const scope = new EventTarget();
  const replies: WorkerOutboundMessage[] = [];
  vi.stubGlobal('self', Object.assign(scope, { postMessage: (msg: WorkerOutboundMessage) => replies.push(msg) }));
  vi.spyOn(NeuralEnsemblePipeline.prototype, 'warmup').mockImplementation(async progress => {
    for (let i = 0; i < 500; i++) {
      progress?.({ stage: 'nli', progress: 7, status: 'Downloading', loadedBytes: i, file: 'model.onnx' });
    }
  });
  const enhance = vi.spyOn(NeuralEnsemblePipeline.prototype, 'enhance').mockRejectedValue(new Error('test complete'));
  await import('../worker');
  const send = (data: WorkerInboundMessage) => scope.dispatchEvent(new MessageEvent('message', { data }));
  send({ type: 'warmup', memoryProfile: 'compact' });
  send({ type: 'enhance', requestId: 1, review: analyze('Build a website.'), memoryProfile: 'compact' });
  send({ type: 'enhance', requestId: 2, review: analyze('Build an app.'), memoryProfile: 'compact' });
  await vi.waitFor(() => expect(replies.filter(r => r.type === 'error')).toHaveLength(2));
  expect(replies.filter(r => r.type === 'progress')).toHaveLength(1);
  expect(enhance).toHaveBeenCalledOnce();
  expect(enhance.mock.calls[0]?.[0].request).toBe('Build an app.');
});
