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
import { validProposalPairs, validProposalScores, type NliThreeWay, type ProposalPair } from './types';
import type { LocalDecideQuestion, LocalDecideResult, LocalReadiness, NeuralBundle, NeuralMemoryProfile, NeuralProgressEvent } from './types';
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
  private pendingVerify = new Map<number, (scores: NliThreeWay[] | null) => void>();
  private pending = new Map<
    number,
    { resolve: (res: NeuralEnhanceResponse) => void; reject: (err: Error) => void }
  >();
  private pendingDecide = new Map<
    number,
    { resolve: (res: LocalDecideResult) => void; reject: (err: Error) => void }
  >();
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
  /** Cap on ONNX Runtime threads for this client's worker; unset means what the page allows. */
  private readonly threads: number | undefined;
  private readonly parallelLoad: boolean;

  constructor(memoryProfile: NeuralMemoryProfile = detectMemoryProfile(), options: { threads?: number; parallelLoad?: boolean } = {}) {
    this.memoryProfile = memoryProfile;
    this.threads = options.threads;
    this.parallelLoad = options.parallelLoad ?? (memoryProfile === 'compact');
  }

  private threadOpt(): { threads?: number } {
    return this.threads ? { threads: this.threads } : {};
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
      if (msg.type === 'verify-result') {
        this.pendingVerify.get(msg.requestId)?.(msg.scores);
        return;
      }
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
      if (msg.type === 'decide-result') {
        const entry = this.pendingDecide.get(msg.requestId);
        if (entry) {
          this.pendingDecide.delete(msg.requestId);
          entry.resolve(msg.result);
        }
        return;
      }
      if (msg.type === 'error') {
        const err = new Error(msg.message);
        if (typeof msg.requestId === 'number') {
          this.pendingVerify.get(msg.requestId)?.(null);
          const entry = this.pending.get(msg.requestId);
          if (entry) {
            this.pending.delete(msg.requestId);
            entry.reject(err);
          }
          const dEntry = this.pendingDecide.get(msg.requestId);
          if (dEntry) {
            this.pendingDecide.delete(msg.requestId);
            dEntry.reject(err);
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
      if (w !== this.worker) return;
      const err = new Error(ev.message || 'On-device AI worker crashed.');
      // A crashed worker cannot answer: start a fresh one next time.
      this.worker?.terminate();
      this.worker = null;
      this.rejectWarmups(err);
      for (const [, p] of this.pending) p.reject(err);
      this.pending.clear();
      for (const [, p] of this.pendingDecide) p.reject(err);
      this.pendingDecide.clear();
      for (const finish of this.pendingVerify.values()) finish(null);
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
      this.post({ type: 'warmup', memoryProfile: this.memoryProfile, parallelLoad: this.parallelLoad, ...this.threadOpt(), ...(canary ? { canary } : {}) });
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
      this.post({ type: 'enhance', requestId, review: stage0Review, memoryProfile: this.memoryProfile, ...this.threadOpt() });
    });
  }

  /** Runs real MiniLM + DeBERTa (+ RoBERTa on warm profile) inference to pick answers for open points. */
  decide(review: Review, questions: LocalDecideQuestion[], excluded: string): Promise<LocalDecideResult> {
    const requestId = this.nextRequestId++;
    return new Promise<LocalDecideResult>((resolve, reject) => {
      this.pendingDecide.set(requestId, { resolve, reject });
      this.post({ type: 'decide', requestId, review, questions, excluded, memoryProfile: this.memoryProfile, ...this.threadOpt() });
    });
  }

  /** Optional check. Never start a worker or replace a review's progress for a cloud proposal. */
  verifyProposals(pairs: ProposalPair[], signal?: AbortSignal): Promise<NliThreeWay[] | null> {
    const worker = this.worker;
    if (!worker || signal?.aborted || !validProposalPairs(pairs)) return Promise.resolve(null);
    const requestId = this.nextRequestId++;
    const count = pairs.length;
    return new Promise(resolve => {
      const finish = (scores: NliThreeWay[] | null) => {
        this.pendingVerify.delete(requestId);
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
        resolve(validProposalScores(scores, count) ? scores : null);
      };
      const cancel = () => finish(null);
      const timer = setTimeout(cancel, 4000);
      this.pendingVerify.set(requestId, finish);
      signal?.addEventListener('abort', cancel, { once: true });
      try {
        worker.postMessage({ type: 'verify-proposals', requestId, pairs } satisfies WorkerInboundMessage);
      } catch {
        // The worker could not accept the request. Release the timer and fall back immediately.
        cancel();
      }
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
    for (const [, p] of this.pendingDecide) p.reject(stopped);
    this.pendingDecide.clear();
    for (const finish of this.pendingVerify.values()) finish(null);
  }
}
