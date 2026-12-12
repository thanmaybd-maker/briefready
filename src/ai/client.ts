/**
 * Main-thread controller for the lazy on-device AI Web Worker.
 *
 * Guarantees:
 *   - Shares the readiness check's worker with reviews and decisions.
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

// A slow first download can take many minutes. Only count uninterrupted silence.
const WORKER_IDLE_MS = 120_000;

export function modelsVerified(report: LocalReadiness | null): report is LocalReadiness {
  return !!report && report.checks.length === 3 && ['router', 'nli', 'qa'].every(stage =>
    report.checks.some(c => c.stage === stage && (c.state === 'ready' ||
      (stage === 'qa' && report.profile === 'compact' && c.state === 'verified-unloaded'))));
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
  private readonly canStart?: () => boolean;
  private recovering = false;
  private idleTimer?: ReturnType<typeof setTimeout>;

  constructor(memoryProfile: NeuralMemoryProfile = detectMemoryProfile(), options: { threads?: number; parallelLoad?: boolean; canStart?: () => boolean } = {}) {
    this.memoryProfile = memoryProfile;
    this.threads = options.threads;
    this.parallelLoad = options.parallelLoad ?? (memoryProfile === 'compact');
    this.canStart = options.canStart;
  }

  private threadOpt(): { threads?: number } {
    if (this.recovering) return { threads: 1 };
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

  private watchWorker(): void {
    clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
    if (!this.worker || !(this.warmQueue.length || this.pending.size || this.pendingDecide.size)) return;
    this.idleTimer = setTimeout(() => {
      // A phone may suspend the whole tab when the screen locks.
      if (typeof document !== 'undefined' && document.hidden) this.watchWorker();
      else this.failWorker(new Error('On-device AI stopped responding.'));
    }, WORKER_IDLE_MS);
  }

  private failWorker(error: Error): void {
    // Retry a crashed phone worker with a lower peak load. Keep all three model checks.
    this.recovering = this.memoryProfile === 'compact';
    this.stopWorker(error);
    this.emitProgress({ stage: 'error', status: error.message });
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    w.addEventListener('message', (ev: MessageEvent<WorkerOutboundMessage>) => {
      if (w !== this.worker) return;
      const msg = ev.data;
      if (msg.type === 'verify-result') {
        this.pendingVerify.get(msg.requestId)?.(msg.scores);
        return;
      }
      if (msg.type === 'progress') {
        this.watchWorker();
        if (msg.requestId === undefined || this.isLatest(msg.requestId)) this.emitProgress(msg.event);
        return;
      }
      if (msg.type === 'ready') {
        this.lastReadiness = msg.report ?? this.lastReadiness;
        this.warmQueue.shift()?.resolve(msg.report ?? null);
        this.watchWorker();
        return;
      }
      if (msg.type === 'result') {
        const entry = this.pending.get(msg.requestId);
        if (entry) {
          this.pending.delete(msg.requestId);
          this.watchWorker();
          entry.resolve({ review: msg.review, bundle: msg.bundle });
        }
        return;
      }
      if (msg.type === 'decide-result') {
        const entry = this.pendingDecide.get(msg.requestId);
        if (entry) {
          this.pendingDecide.delete(msg.requestId);
          this.watchWorker();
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
        this.watchWorker();
        if (msg.requestId === undefined || this.isLatest(msg.requestId)) {
          this.emitProgress({ stage: 'error', status: msg.message });
        }
      }
    });
    w.addEventListener('error', (ev) => {
      if (w !== this.worker) return;
      this.failWorker(new Error(ev.message || 'On-device AI worker crashed.'));
    });
    w.addEventListener('messageerror', () => {
      if (w === this.worker) this.failWorker(new Error('Could not read the on-device AI response.'));
    });
    this.worker = w;
    return w;
  }

  private post(msg: WorkerInboundMessage): void {
    if (this.canStart && !this.canStart()) {
      this.stopWorker(new Error('On-device AI is paused during the device check.'));
      return;
    }
    try {
      this.ensureWorker().postMessage(msg);
      if (!this.idleTimer) this.watchWorker();
    } catch (error) {
      this.failWorker(error instanceof Error ? error : new Error('Could not start on-device AI.'));
    }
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
      this.post({ type: 'warmup', memoryProfile: this.memoryProfile, parallelLoad: this.parallelLoad && !this.recovering, ...this.threadOpt(), ...(canary ? { canary } : {}) });
    });
    if (canary) {
      this.selfTestPromise = promise;
      void promise.then(
        (report) => {
          if (this.selfTestPromise === promise && !modelsVerified(report)) this.selfTestPromise = null;
        },
        () => {
          if (this.selfTestPromise === promise) this.selfTestPromise = null;
        },
      );
    } else {
      this.warmupPromise = promise;
      void promise.catch(() => {
        if (this.warmupPromise === promise) this.warmupPromise = null;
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
    this.stopWorker(new Error('On-device AI was turned off.'));
  }

  private stopWorker(stopped: Error): void {
    clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
    this.worker?.terminate();
    this.worker = null;
    this.lastReadiness = null;
    this.rejectWarmups(stopped);
    for (const [, p] of this.pending) p.reject(stopped);
    this.pending.clear();
    for (const [, p] of this.pendingDecide) p.reject(stopped);
    this.pendingDecide.clear();
    for (const finish of this.pendingVerify.values()) finish(null);
  }
}
