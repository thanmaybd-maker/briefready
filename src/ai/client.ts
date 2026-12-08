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
import type { LocalDecideInput, LocalDecideResult, LocalReadiness, NeuralBundle, NeuralMemoryProfile, NeuralProgressEvent } from './types';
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
  /** "Let AI decide" requests waiting for the worker (ids share the enhance counter, so they never clash). */
  private decisions = new Map<number, { resolve: (res: LocalDecideResult) => void; reject: (err: Error) => void }>();
  /** A plain preload (no proof) and a self-test (load and prove every model). */
  private warmupPromise: Promise<LocalReadiness | null> | null = null;
  private selfTestPromise: Promise<LocalReadiness | null> | null = null;
  /**
   * Warm-ups waiting for the worker, in the order they were sent. The worker answers one command at a
   * time, in order, so each `ready` or untagged `error` belongs to the oldest one waiting.
   */
  private warmQueue: { resolve: (report: LocalReadiness | null) => void; reject: (err: Error) => void }[] = [];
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
        this.warmQueue.shift()?.resolve(msg.report ?? null);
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
      if (msg.type === 'decided') {
        const entry = this.decisions.get(msg.requestId);
        if (entry) {
          this.decisions.delete(msg.requestId);
          entry.resolve(msg.result);
        }
        return;
      }
      if (msg.type === 'error') {
        const err = new Error(msg.message);
        if (typeof msg.requestId === 'number') {
          const entry = this.pending.get(msg.requestId) ?? this.decisions.get(msg.requestId);
          if (entry) {
            this.pending.delete(msg.requestId);
            this.decisions.delete(msg.requestId);
            entry.reject(err);
          }
        } else {
          this.warmQueue.shift()?.reject(err);
        }
        if (msg.requestId === undefined || this.isLatest(msg.requestId)) {
          this.emitProgress({ stage: 'error', status: msg.message });
        }
      }
    });
    w.addEventListener('error', (ev) => {
      const err = new Error(ev.message || 'On-device AI worker crashed.');
      // A crashed worker cannot answer: start a fresh one next time.
      this.worker?.terminate();
      this.worker = null;
      this.rejectWarmups(err);
      for (const [, p] of this.pending) p.reject(err);
      this.pending.clear();
      for (const [, d] of this.decisions) d.reject(err);
      this.decisions.clear();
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
   * proved on it and the report says which work. A self-test also loads the models, so once one has started
   * every caller shares it; a self-test asked for while a plain preload is still running is queued behind it
   * (the worker then proves the models it has just loaded), never answered with the preload's empty result.
   * A failed warm-up, or a report with a failed model, can be tried again.
   */
  warmup(canary?: Review): Promise<LocalReadiness | null> {
    if (this.selfTestPromise) return this.selfTestPromise;
    if (!canary && this.warmupPromise) return this.warmupPromise;
    const promise = new Promise<LocalReadiness | null>((resolve, reject) => {
      this.warmQueue.push({ resolve, reject });
      this.post({ type: 'warmup', memoryProfile: this.memoryProfile, ...(canary ? { canary } : {}) });
    });
    if (canary) {
      this.selfTestPromise = promise;
      void promise.then(
        (report) => {
          if (!report || report.checks.some((c) => c.state === 'failed')) this.selfTestPromise = null;
        },
        () => {
          this.selfTestPromise = null;
        },
      );
    } else {
      this.warmupPromise = promise;
      void promise.catch(() => {
        this.warmupPromise = null;
      });
    }
    return promise;
  }

  private rejectWarmups(err: Error): void {
    const waiting = this.warmQueue;
    this.warmQueue = [];
    for (const w of waiting) w.reject(err);
    this.warmupPromise = null;
    this.selfTestPromise = null;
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

  /**
   * "Let AI decide" with the on-device topic and wording models: each open point gets the option the
   * client's words support best, or is left to the rules. Runs after any review the worker is busy with.
   */
  decide(input: LocalDecideInput): Promise<LocalDecideResult> {
    const requestId = this.nextRequestId++;
    return new Promise<LocalDecideResult>((resolve, reject) => {
      this.decisions.set(requestId, { resolve, reject });
      this.post({ type: 'decide', requestId, input, memoryProfile: this.memoryProfile });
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
    this.rejectWarmups(stopped);
    for (const [, p] of this.pending) p.reject(stopped);
    this.pending.clear();
    for (const [, d] of this.decisions) d.reject(stopped);
    this.decisions.clear();
  }
}
