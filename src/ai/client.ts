/**
 * Main-thread controller for the lazy on-device AI Web Worker.
 *
 * Guarantees:
 *   - Does not construct a Worker until the user explicitly enables on-device AI.
 *   - Automatically selects 'compact' memory profile on mobile / <= 4 GB RAM devices
 *     and 'warm' on 8 GB+ laptops.
 *   - Discards stale worker responses if a newer request is analysed first.
 */
import type { Review } from '../engine/types';
import type { LocalReadiness, NeuralBundle, NeuralMemoryProfile, NeuralProgressEvent } from './types';
import type { WorkerInboundMessage, WorkerOutboundMessage } from './worker';

export interface NeuralEnhanceResponse {
  review: Review;
  bundle: NeuralBundle;
}

interface NavigatorWithMemory extends Navigator {
  deviceMemory?: number;
}

export function detectMemoryProfile(): NeuralMemoryProfile {
  if (typeof navigator === 'undefined') return 'warm';
  const nav = navigator as NavigatorWithMemory;
  const mem = nav.deviceMemory;
  const isMobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  if (isMobileUa || (typeof mem === 'number' && mem <= 4)) return 'compact';
  return 'warm';
}

export class NeuralAiClient {
  private worker: Worker | null = null;
  private nextRequestId = 1;
  private latestRequestId = 0;
  private pending = new Map<
    number,
    { resolve: (res: NeuralEnhanceResponse) => void; reject: (err: Error) => void }
  >();
  private warmupPromise: Promise<LocalReadiness | null> | null = null;
  private warmupResolvers: { resolve: (report: LocalReadiness | null) => void; reject: (err: Error) => void } | null = null;
  /** The last self-test report, for the readiness panel. */
  public lastReadiness: LocalReadiness | null = null;
  private progressListeners = new Set<(ev: NeuralProgressEvent) => void>();
  public readonly memoryProfile: NeuralMemoryProfile;

  constructor(memoryProfile: NeuralMemoryProfile = detectMemoryProfile()) {
    this.memoryProfile = memoryProfile;
  }

  onProgress(listener: (ev: NeuralProgressEvent) => void): () => void {
    this.progressListeners.add(listener);
    return () => {
      this.progressListeners.delete(listener);
    };
  }

  private emitProgress(ev: NeuralProgressEvent): void {
    for (const fn of this.progressListeners) fn(ev);
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    w.addEventListener('message', (ev: MessageEvent<WorkerOutboundMessage>) => {
      const msg = ev.data;
      if (msg.type === 'progress') {
        if (msg.requestId === undefined || this.isLatest(msg.requestId)) this.emitProgress(msg.event);
        return;
      }
      if (msg.type === 'ready') {
        this.lastReadiness = msg.report ?? this.lastReadiness;
        this.warmupResolvers?.resolve(msg.report ?? null);
        this.warmupResolvers = null;
        return;
      }
      if (msg.type === 'result') {
        const entry = this.pending.get(msg.requestId);
        if (entry) {
          this.pending.delete(msg.requestId);
          entry.resolve({ review: msg.review, bundle: msg.bundle });
        }
        return;
      }
      if (msg.type === 'error') {
        const err = new Error(msg.message);
        if (typeof msg.requestId === 'number') {
          const entry = this.pending.get(msg.requestId);
          if (entry) {
            this.pending.delete(msg.requestId);
            entry.reject(err);
          }
        } else {
          this.warmupResolvers?.reject(err);
          this.warmupResolvers = null;
          this.warmupPromise = null;
        }
        if (msg.requestId === undefined || this.isLatest(msg.requestId)) {
          this.emitProgress({ stage: 'error', status: msg.message });
        }
      }
    });
    w.addEventListener('error', (ev) => {
      const err = new Error(ev.message || 'On-device AI worker crashed.');
      this.warmupResolvers?.reject(err);
      this.warmupResolvers = null;
      this.warmupPromise = null;
      for (const [, p] of this.pending) p.reject(err);
      this.pending.clear();
      this.emitProgress({ stage: 'error', status: err.message });
    });
    this.worker = w;
    return w;
  }

  private post(msg: WorkerInboundMessage): void {
    this.ensureWorker().postMessage(msg);
  }

  /**
   * Loads the models. With a canary (BriefReady's synthetic sample reviewed by the rules) every model is also
   * proved on it and the report says which work. A failed warm-up can be tried again.
   */
  warmup(canary?: Review): Promise<LocalReadiness | null> {
    if (this.warmupPromise) return this.warmupPromise;
    this.warmupPromise = new Promise<LocalReadiness | null>((resolve, reject) => {
      this.warmupResolvers = { resolve, reject };
      this.post({ type: 'warmup', memoryProfile: this.memoryProfile, ...(canary ? { canary } : {}) });
    });
    // A report with a failed model lets a later warm-up try again (a dropped download should not stick).
    void this.warmupPromise.then((report) => {
      if (report?.checks.some((c) => c.state === 'failed')) this.warmupPromise = null;
    }, () => undefined);
    return this.warmupPromise;
  }

  enhance(stage0Review: Review): Promise<NeuralEnhanceResponse> {
    if (stage0Review.findings.some((f) => f.source === 'ai')) {
      return Promise.reject(
        new Error('NeuralAiClient.enhance must receive a fresh Stage 0 rules review, not an already-merged AI review.'),
      );
    }
    const requestId = this.nextRequestId++;
    this.latestRequestId = requestId;
    return new Promise<NeuralEnhanceResponse>((resolve, reject) => {
      this.pending.set(requestId, { resolve, reject });
      this.post({ type: 'enhance', requestId, review: stage0Review, memoryProfile: this.memoryProfile });
    });
  }

  isLatest(requestId: number): boolean {
    return requestId === this.latestRequestId;
  }

  dispose(): void {
    if (this.worker) {
      this.worker.postMessage({ type: 'dispose' } satisfies WorkerInboundMessage);
      this.worker.terminate();
      this.worker = null;
    }
    const stopped = new Error('On-device AI was turned off.');
    this.warmupResolvers?.reject(stopped);
    this.warmupPromise = null;
    this.warmupResolvers = null;
    for (const [, p] of this.pending) p.reject(stopped);
    this.pending.clear();
  }
}
