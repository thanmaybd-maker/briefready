/**
 * Dedicated Web Worker for BriefReady's 3-stage on-device neural ensemble.
 *
 * Loaded lazily ONLY when the user opts into "On-device AI" — zero bytes of
 * Transformers.js or model weights load during default page load or Stage 0 analysis.
 * Zero bytes of user text ever leave the browser.
 */
import type { Review } from '../engine/types';
import { NeuralEnsemblePipeline } from './pipeline';
import type { NeuralBundle, NeuralMemoryProfile, NeuralProgressEvent } from './types';

export type WorkerInboundMessage =
  | { type: 'warmup'; memoryProfile: NeuralMemoryProfile }
  | { type: 'enhance'; requestId: number; review: Review; memoryProfile: NeuralMemoryProfile }
  | { type: 'dispose' };

export type WorkerOutboundMessage =
  | { type: 'progress'; event: NeuralProgressEvent }
  | { type: 'ready' }
  | { type: 'result'; requestId: number; review: Review; bundle: NeuralBundle }
  | { type: 'error'; requestId?: number; message: string };

let activePipeline: NeuralEnsemblePipeline | null = null;
let activeProfile: NeuralMemoryProfile | null = null;

function post(msg: WorkerOutboundMessage): void {
  self.postMessage(msg);
}

async function ensurePipeline(profile: NeuralMemoryProfile): Promise<NeuralEnsemblePipeline> {
  if (activePipeline && activeProfile === profile) return activePipeline;
  if (activePipeline) {
    await activePipeline.dispose();
    activePipeline = null;
  }
  activeProfile = profile;
  activePipeline = new NeuralEnsemblePipeline({ memoryProfile: profile });
  return activePipeline;
}

self.addEventListener('message', (ev: MessageEvent<WorkerInboundMessage>) => {
  const msg = ev.data;
  void handleMessage(msg);
});

async function handleMessage(msg: WorkerInboundMessage): Promise<void> {
  try {
    if (msg.type === 'dispose') {
      if (activePipeline) {
        await activePipeline.dispose();
        activePipeline = null;
        activeProfile = null;
      }
      return;
    }

    if (msg.type === 'warmup') {
      const pipe = await ensurePipeline(msg.memoryProfile);
      await pipe.warmup((event) => post({ type: 'progress', event }));
      post({ type: 'ready' });
      return;
    }

    if (msg.type === 'enhance') {
      const pipe = await ensurePipeline(msg.memoryProfile);
      const { review, bundle } = await pipe.enhance(msg.review, {
        onProgress: (event) => post({ type: 'progress', event }),
      });
      post({ type: 'result', requestId: msg.requestId, review, bundle });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'On-device AI worker failed.';
    post({
      type: 'error',
      ...(msg.type === 'enhance' ? { requestId: msg.requestId } : {}),
      message,
    });
  }
}
