/**
 * Dedicated Web Worker for BriefReady's 3-stage on-device neural ensemble.
 *
 * The entry readiness check starts this worker. Inference here stays in the browser.
 */
import { env } from '@huggingface/transformers';
// Serve the ONNX Runtime WebAssembly runtime from this site instead of the jsDelivr CDN,
// so the only third-party downloads are the model weights from Hugging Face.
import ortMjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';
import ortWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import type { Review } from '../engine/types';
import { NeuralEnsemblePipeline } from './pipeline';
import { pageThreads } from './threads';
import type { LocalDecideQuestion, LocalDecideResult, LocalReadiness, NeuralBundle, NeuralMemoryProfile, NeuralProgressEvent, NliThreeWay, ProposalPair } from './types';

// Never probe local filesystem /models paths first, and guard browser Cache API in Private/sandboxed contexts.
env.allowLocalModels = false;
try {
  if (typeof caches === 'undefined') {
    env.useBrowserCache = false;
  } else {
    void caches.open('transformers-cache').catch(() => {
      env.useBrowserCache = false;
    });
  }
} catch {
  env.useBrowserCache = false;
}

// Configure ONNX Runtime Web safely for static hosts without COOP/COEP headers (e.g. GitHub Pages).
if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.proxy = false;
  env.backends.onnx.wasm.wasmPaths = { mjs: ortMjsUrl, wasm: ortWasmUrl };
  env.backends.onnx.wasm.numThreads = pageThreads();
}

/** Threads are read once, when the first model session is created; a cap asked for after that changes nothing. */
let threadsLocked = false;
function capThreads(requested: number | undefined): void {
  if (threadsLocked || !requested || !env.backends?.onnx?.wasm) return;
  env.backends.onnx.wasm.numThreads = Math.max(1, Math.min(Math.floor(requested), pageThreads()));
}

export type WorkerInboundMessage =
  | { type: 'verify-proposals'; requestId: number; pairs: ProposalPair[] }
  | { type: 'warmup'; memoryProfile: NeuralMemoryProfile; parallelLoad?: boolean; /** Cap on ONNX Runtime threads (the Device check's Round 2 settings use 1). */ threads?: number; /** BriefReady's synthetic sample, reviewed by the rules: the self-test input. */ canary?: Review }
  | { type: 'enhance'; requestId: number; review: Review; memoryProfile: NeuralMemoryProfile; /** Cap on ONNX Runtime threads (the Device check's Round 2 settings use 1). */ threads?: number }
  | { type: 'decide'; requestId: number; review: Review; questions: LocalDecideQuestion[]; excluded: string; memoryProfile: NeuralMemoryProfile; /** Cap on ONNX Runtime threads (the Device check's Round 2 settings use 1). */ threads?: number }
  | { type: 'dispose' };

export type WorkerOutboundMessage =
  | { type: 'verify-result'; requestId: number; scores: NliThreeWay[] | null }
  | { type: 'progress'; event: NeuralProgressEvent; requestId?: number }
  | { type: 'ready'; report?: LocalReadiness }
  | { type: 'result'; requestId: number; review: Review; bundle: NeuralBundle }
  | { type: 'decide-result'; requestId: number; result: LocalDecideResult }
  | { type: 'error'; requestId?: number; message: string };

let activePipeline: NeuralEnsemblePipeline | null = null;
let activeProfile: NeuralMemoryProfile | null = null;
// Serialize inbound worker commands so warmup() + enhance() can never load
// duplicate ONNX sessions concurrently.
let messageChain: Promise<void> = Promise.resolve();
let latestReviewId = 0;

function post(msg: WorkerOutboundMessage): void {
  self.postMessage(msg);
}

async function ensurePipeline(profile: NeuralMemoryProfile, threads?: number): Promise<NeuralEnsemblePipeline> {
  capThreads(threads);
  threadsLocked = true;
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
  if (msg.type === 'enhance') latestReviewId = msg.requestId;
  messageChain = messageChain.then(() => handleMessage(msg)).catch(() => undefined);
});

/** Keep per-file byte totals and periodic signs of life without sending each network chunk to React. */
function progressReporter(requestId?: number): (event: NeuralProgressEvent) => void {
  const last = new Map<string, { pct: number; at: number }>();
  return (event) => {
    if (event.progress !== undefined) {
      const key = event.stage + '/' + (event.file ?? '');
      const prev = last.get(key);
      const at = performance.now();
      if (prev?.pct === event.progress && at - prev.at < 1_000) return;
      last.set(key, { pct: event.progress, at });
    }
    post({ type: 'progress', event, requestId });
  };
}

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

    if (msg.type === 'verify-proposals') {
      const scores = activePipeline ? await activePipeline.verifyProposals(msg.pairs) : null;
      post({ type: 'verify-result', requestId: msg.requestId, scores });
      return;
    }

    if (msg.type === 'warmup') {
      const pipe = await ensurePipeline(msg.memoryProfile, msg.threads);
      if (msg.canary) {
        // Load and prove every model on the synthetic sample; a failing model is reported, not thrown.
        const report = await pipe.selfTest(msg.canary, progressReporter(), msg.parallelLoad);
        post({ type: 'ready', report });
        return;
      }
      await pipe.warmup(progressReporter(), msg.parallelLoad);
      post({ type: 'ready' });
      return;
    }

    if (msg.type === 'enhance') {
      // Several reviews can be queued behind the first model download. Only infer the current one.
      if (msg.requestId !== latestReviewId) {
        post({ type: 'error', requestId: msg.requestId, message: 'A newer review replaced this one.' });
        return;
      }
      const pipe = await ensurePipeline(msg.memoryProfile, msg.threads);
      const { review, bundle } = await pipe.enhance(msg.review, {
        onProgress: progressReporter(msg.requestId),
      });
      post({ type: 'result', requestId: msg.requestId, review, bundle });
      return;
    }

    if (msg.type === 'decide') {
      const pipe = await ensurePipeline(msg.memoryProfile, msg.threads);
      const result = await pipe.decide(
        msg.review,
        msg.questions,
        msg.excluded,
        progressReporter(msg.requestId),
      );
      post({ type: 'decide-result', requestId: msg.requestId, result });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'On-device AI worker failed.';
    post({
      type: 'error',
      ...('requestId' in msg ? { requestId: msg.requestId } : {}),
      message,
    });
  }
}
