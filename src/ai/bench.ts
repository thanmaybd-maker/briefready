/**
 * Round 3 · Improvement 3 — Device check. Owner: Claude.
 *
 * Runs the on-device models on fixed inputs and reports download size, load times, request times,
 * memory (where the browser exposes it) and an output hash, so a physical phone can be compared with
 * the laptop and with Round 2's settings. The UI (Device check screen, Antigravity) only calls
 * runBenchmark and shows the result; all measuring lives here.
 *
 * How each number is measured:
 *   - Download: growth of the model cache ("transformers-cache") during the run, from each cached file's
 *     content-length; when the browser hides those sizes, the largest totalBytes reported per file in
 *     the models' own download progress events.
 *   - Load: wall time of the self-test warm-up (every model loads and answers once), split per model by
 *     the self-test's own per-model timings.
 *   - Requests: wall time of enhance() on each fixed request, after loading.
 *   - Memory: performance.memory (Chrome) on the page. Model memory inside the worker is not visible to
 *     the page; exact RAM comes from the optional USB capture (adb dumpsys meminfo), see PHONE_TEST.md.
 *   - Output hash: SHA-256 of every finding's id, label, decision, kind and source for the fixed
 *     requests. The same hash on a phone and on a laptop means the same answers.
 */
import { analyze } from '../engine/index';
import type { Review } from '../engine/types';
import { NeuralAiClient, detectMemoryProfile } from './client';
import { pageThreads } from './threads';
import type { LocalReadiness, NeuralMemoryProfile, NeuralProgressEvent } from './types';

/** Stamped by vite.config.ts (define) with the commit of the build; absent outside Vite. */
declare const __BRIEFREADY_COMMIT__: string | undefined;

/** The commit this page was built from ("-dirty" when tracked files had uncommitted changes), or "unknown". */
export const BUILD_COMMIT: string = typeof __BRIEFREADY_COMMIT__ === 'string' && __BRIEFREADY_COMMIT__ ? __BRIEFREADY_COMMIT__ : 'unknown';

/** 'round2' = the model profile logic of the submitted Round 2 build; 'round3' = the current logic. */
export type BenchSettings = 'round2' | 'round3';

export interface BenchOptions {
  /** Deletes the cached model files first, for a true first-visit (cold) run. */
  clearCache?: boolean;
  /** Called with a short step label and 0–100 progress while the run goes. */
  onProgress?: (step: string, percent: number) => void;
  /** Stops the run; the promise then rejects with an AbortError. */
  signal?: AbortSignal;
}

export interface BenchResult {
  harness: 'r3-device-check-1';
  /** App build mode shown with the result. */
  build: string;
  settings: BenchSettings;
  /** 'warm' (3 models) or 'compact' (2 models), as chosen for this device. */
  profile: 'warm' | 'compact';
  /** ONNX Runtime threads the models ran on: 1 for Round 2 settings (its site could not be cross-origin isolated), up to 4 for Round 3. */
  threads?: number;
  device: {
    userAgent: string;
    /** navigator.deviceMemory bucket in GB, when the browser reports it. */
    deviceMemoryGb?: number;
    cores?: number;
    webgpu: boolean;
    online: boolean;
    /** Whether the page was cross-origin isolated, which several threads need. */
    crossOriginIsolated?: boolean;
  };
  download: {
    /** Bytes of model files fetched in this run (0 when everything came from the cache). */
    modelBytes: number;
    /** Bytes of ONNX Runtime WASM and its loader fetched in this run; 0 when the page cannot see it (it loads in the worker). */
    runtimeBytes: number;
    /** Total size of the cached model files after the run (0 when the browser hides file sizes). */
    cachedModelBytes: number;
    fromCache: boolean;
  };
  timings: {
    /** Enable-to-ready time when the run started without cached models. */
    coldLoadMs?: number;
    /** Enable-to-ready time when the models were already cached. */
    warmLoadMs?: number;
    perModelLoadMs: Record<string, number>;
    /** Worker time per fixed request, in order. */
    requestMs: number[];
  };
  memory: {
    jsHeapUsedMb?: number;
    jsHeapLimitMb?: number;
  };
  /** SHA-256 (hex) of the findings produced for the fixed requests: same hash = same answers as the laptop. */
  outputHash: string;
  ok: boolean;
  /** What failed, in plain words, when ok is false (for example "Ran out of memory while loading DeBERTa"). */
  error?: string;
  /** Step reached when the run stopped. */
  lastStep: string;
  startedAt: string;
  finishedAt: string;
}

/** Thrown when this browser cannot run the on-device models at all (no Web Worker or no WebAssembly). */
export class BenchUnavailableError extends Error {
  constructor(reason = 'This browser cannot run the on-device models.') {
    super(reason);
    this.name = 'BenchUnavailableError';
  }
}

/** Fixed inputs: short, medium and long. Changing them changes every output hash, so they are frozen. */
export const BENCH_REQUESTS: readonly string[] = [
  'Need a 5 page website for my yoga studio with class booking and a contact form. No blog. Launch by 20 January.',
  [
    'Hi! We run a small chain of three bakeries in Pune. We want a website where customers can see the menu,',
    'order cakes online and pay by UPI, and pick a pickup slot. Budget is around 60k. We will send photos and',
    'the logo next week. No blog for now. Our Instagram says we launch on 1 February but we would really like',
    'it live by 25 January. Later we might add a loyalty program.',
  ].join(' '),
  [
    'Subject: Patient portal for our dental clinic',
    '',
    'Hello, we are a two-dentist clinic and need a responsive website plus a simple patient area.',
    'Must have: home, services, doctors, contact and an appointment request form that emails the front desk.',
    'Patients should be able to see their upcoming appointments, but we do not want online payments on the site.',
    'Content will come from Dr. Mehta; we have photos of the clinic already. Hosting is on our existing GoDaddy plan.',
    'Please keep it fast on mobile data. Phase 2: WhatsApp reminders and a Hindi version.',
    'Budget: 1.2 lakh. Deadline: before 15 February, as our new branch opens then.',
  ].join('\n'),
];

/** The client calls the device check needs. NeuralAiClient provides them; tests pass a fake. */
export interface BenchClient {
  onProgress(listener: (ev: NeuralProgressEvent) => void): () => void;
  warmup(canary?: Review): Promise<LocalReadiness | null>;
  enhance(review: Review): Promise<{ review: Review }>;
  dispose(): void;
}

interface CacheSizes {
  models: number | null;
  runtime: number;
}

/** Everything the device check touches outside its own logic, so every path can be tested. */
export interface BenchDeps {
  build: string;
  available(): boolean;
  profileFor(settings: BenchSettings): NeuralMemoryProfile;
  /** Threads for these settings: Round 2 ran on one thread; Round 3 uses what the page allows. */
  threadsFor(settings: BenchSettings): number;
  createClient(profile: NeuralMemoryProfile, threads: number, parallelLoad: boolean): BenchClient;
  analyze(text: string): Review;
  now(): number;
  clearModelCache(): Promise<void>;
  /** Model files and the runtime share one Cache Storage bucket. */
  cacheBytes(signal?: AbortSignal): Promise<CacheSizes>;
  device(): BenchResult['device'];
  heap(): BenchResult['memory'];
  sha256(text: string): Promise<string>;
}

const BENCH_NOW = new Date('2026-12-10T12:00:00+05:30');
const MODEL_CACHE = 'transformers-cache';

interface NavigatorExtras {
  deviceMemory?: number;
  gpu?: unknown;
}
interface PerformanceMemory {
  memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number };
}

/** What navigator.storage.estimate() gives: total site usage, and in Chrome the bytes Cache Storage holds. */
export interface StorageEstimateLike { usage?: number; usageDetails?: { caches?: number } }

// Read missing sizes in bounded chunks. Storage estimates can still include a recently deleted cache.
async function modelSize(response?: Response, signal?: AbortSignal): Promise<number> {
  if (!response) return 0;
  const known = sizeOf(response.headers);
  if (known || !response.body) return known;
  const reader = response.body.getReader();
  let bytes = 0;
  try {
    while (true) {
      if (signal?.aborted) {
        await reader.cancel();
        return 0;
      }
      const chunk = await reader.read();
      if (chunk.done) return bytes;
      bytes += chunk.value.byteLength;
    }
  } catch {
    // A partially evicted file has no reliable length. Fall back to the browser estimate.
    return 0;
  } finally {
    reader.releaseLock();
  }
}

function sizeOf(h: Headers | number | undefined): number {
  if (typeof h === 'number') return h;
  const n = Number(h?.get('content-length') ?? h?.get('x-linked-size') ?? '');
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Bytes held by the cached model files: each file's content-length, or Hugging Face's x-linked-size. When a file
 * shows neither, the browser's own count is used (Chrome's Cache Storage figure, else the site's total usage), never
 * less than the sizes that could be read; null only when nothing is known (critic audit C11).
 */
export function cachedSize(files: (Headers | number | undefined)[], estimate?: StorageEstimateLike): number | null {
  if (!files.length) return 0;
  let total = 0;
  let hidden = 0;
  for (const h of files) {
    const n = sizeOf(h);
    if (n) total += n;
    else hidden++;
  }
  if (!hidden) return total;
  const browser = estimate?.usageDetails?.caches ?? estimate?.usage;
  if (typeof browser === 'number' && Number.isFinite(browser) && browser > 0) return Math.max(total, browser);
  return total > 0 ? total : null;
}

/** The real browser dependencies. */
export function browserBenchDeps(): BenchDeps {
  return {
    build: `briefready-${import.meta.env.MODE}@${BUILD_COMMIT}`,
    available: () => typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined',
    // Keep model selection fixed across runs so the loading strategies compare the same work.
    profileFor: () => detectMemoryProfile(),
    threadsFor: (settings) => (settings === 'round2' ? 1 : pageThreads()),
    createClient: (profile, threads, parallelLoad) => new NeuralAiClient(profile, { threads, parallelLoad }),
    analyze: (text) => analyze(text, { now: BENCH_NOW }),
    now: () => performance.now(),
    clearModelCache: async () => {
      if (typeof caches !== 'undefined') await caches.delete(MODEL_CACHE);
    },
    cacheBytes: async (signal) => {
      if (typeof caches === 'undefined') return { models: null, runtime: 0 };
      if (!(await caches.has(MODEL_CACHE))) return { models: 0, runtime: 0 };
      const cache = await caches.open(MODEL_CACHE);
      const sizes: number[] = [];
      let runtime = 0;
      for (const req of await cache.keys()) {
        if (signal?.aborted) throw abortError();
        const bytes = await modelSize(await cache.match(req), signal);
        if (/\.(?:wasm|mjs)(?:[?#]|$)/i.test(req.url)) runtime += bytes;
        else sizes.push(bytes);
      }
      const hidden = sizes.includes(0);
      let estimate: StorageEstimateLike | undefined;
      if (hidden) {
        try {
          estimate = (await (navigator as Navigator & { storage?: { estimate?: () => Promise<StorageEstimateLike> } }).storage?.estimate?.()) ?? undefined;
        } catch {
          estimate = undefined; // No estimate: the sizes that could be read still count (cachedSize).
        }
      }
      const usage = estimate?.usageDetails?.caches ?? estimate?.usage;
      const modelEstimate = usage === undefined ? undefined : { usage: Math.max(0, usage - runtime) };
      return { models: cachedSize(sizes, modelEstimate), runtime };
    },
    device: () => {
      const nav = (typeof navigator === 'undefined' ? {} : navigator) as Partial<Navigator> & NavigatorExtras;
      return {
        userAgent: nav.userAgent ?? 'unknown',
        ...(typeof nav.deviceMemory === 'number' ? { deviceMemoryGb: nav.deviceMemory } : {}),
        ...(typeof nav.hardwareConcurrency === 'number' ? { cores: nav.hardwareConcurrency } : {}),
        webgpu: nav.gpu !== undefined,
        online: nav.onLine ?? true,
        crossOriginIsolated: typeof self !== 'undefined' && 'crossOriginIsolated' in self && Boolean(self.crossOriginIsolated),
      };
    },
    heap: () => {
      const mem = (performance as Performance & PerformanceMemory).memory;
      return mem ? { jsHeapUsedMb: mem.usedJSHeapSize / 1_048_576, jsHeapLimitMb: mem.jsHeapSizeLimit / 1_048_576 } : {};
    },
    sha256: async (text) => {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    },
  };
}

/** One line per finding: what the hash covers. */
function signature(review: Review): string {
  return review.findings
    .map((f) => `${f.id}|${f.label}|${f.decision}|${f.kind}|${f.source}`)
    .sort()
    .join('\n');
}

function abortError(): Error {
  const err = new Error('The device check was stopped.');
  err.name = 'AbortError';
  return err;
}

/** An unresponsive model cannot be relied on to notice cancellation. Unwind to the worker's finally block. */
async function untilCancelled<T>(task: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return task;
  let cancel!: () => void;
  const aborted = new Promise<never>((_, reject) => {
    cancel = () => reject(abortError());
    if (signal.aborted) cancel();
    else signal.addEventListener('abort', cancel, { once: true });
  });
  try {
    return await Promise.race([aborted, task]);
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}

/** Plain words for a failure, with the model named when the worker said which one failed. */
function describe(err: unknown, step: string): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/out of memory|memory access out of bounds|allocation failed|RangeError: Array buffer/i.test(msg)) return `Ran out of memory while ${step.toLowerCase()}`;
  return `${msg || 'Unknown error'} (while ${step.toLowerCase()})`;
}

/** Runs the device check with the given settings. */
export async function runBenchmark(settings: BenchSettings, options: BenchOptions = {}, deps: BenchDeps = browserBenchDeps()): Promise<BenchResult> {
  if (!deps.available()) throw new BenchUnavailableError();
  const { signal } = options;
  const measureCache = () => untilCancelled(deps.cacheBytes(signal), signal);
  const startedAt = new Date().toISOString();
  let lastStep = 'Starting';
  const step = (label: string, percent: number) => {
    if (options.signal?.aborted) throw abortError();
    lastStep = label;
    options.onProgress?.(label, percent);
  };
  step('Checking the model cache', 2);
  // Cache deletion cannot be undone. Finish it before returning ownership to the app.
  if (options.clearCache) await deps.clearModelCache();
  if (signal?.aborted) throw abortError();
  const cachedBefore = await measureCache();
  const profile = deps.profileFor(settings);
  const threads = deps.threadsFor(settings);
  const parallelLoad = settings === 'round3' && profile === 'compact';
  const fileBytes = new Map<string, number>();
  const download = (after: CacheSizes): BenchResult['download'] => {
    const beforeBytes = cachedBefore.models;
    const afterBytes = after.models;
    const known = beforeBytes !== null && afterBytes !== null;
    const modelBytes = known ? Math.max(0, afterBytes - beforeBytes) : [...fileBytes.values()].reduce((a, b) => a + b, 0);
    const runtimeBytes = Math.max(0, after.runtime - cachedBefore.runtime);
    const fromCache = modelBytes === 0 && runtimeBytes === 0 && (!known || afterBytes > 0);
    return { modelBytes, runtimeBytes, cachedModelBytes: after.models ?? 0, fromCache };
  };
  const requestMs: number[] = [];
  let perModelLoadMs: Record<string, number> = {};
  let loadMs: number | undefined;
  const base = { harness: 'r3-device-check-1' as const, build: deps.build, settings, profile, threads, device: deps.device(), startedAt };
  const client = deps.createClient(profile, threads, parallelLoad);
  let unsubscribe: (() => void) | undefined;
  try {
    unsubscribe = client.onProgress((ev) => {
      if (ev.file && typeof ev.totalBytes === 'number' && ev.totalBytes > 0) {
        const key = `${ev.modelId ?? ev.stage}:${ev.file}`;
        fileBytes.set(key, Math.max(fileBytes.get(key) ?? 0, ev.totalBytes));
      }
    });
    step('Loading the on-device models', 10);
    const t0 = deps.now();
    const readiness = await untilCancelled(client.warmup(deps.analyze(BENCH_REQUESTS[0]!)), signal);
    loadMs = deps.now() - t0;
    perModelLoadMs = Object.fromEntries((readiness?.checks ?? []).map((c) => [c.model, Math.round(c.loadMs ?? c.ms)]));
    const failed = readiness?.checks.find((c) => c.state === 'failed');
    if (!readiness) throw new Error('The models did not report ready');
    if (failed) throw new Error(`${failed.model} failed to load${failed.detail ? `: ${failed.detail}` : ''}`);
    const outputs: string[] = [];
    for (let i = 0; i < BENCH_REQUESTS.length; i++) {
      step(`Running request ${i + 1} of ${BENCH_REQUESTS.length}`, 40 + Math.round((i / BENCH_REQUESTS.length) * 50));
      const review = deps.analyze(BENCH_REQUESTS[i]!);
      const t = deps.now();
      const out = await untilCancelled(client.enhance(review), signal);
      requestMs.push(Math.round(deps.now() - t));
      outputs.push(signature(out.review));
    }
    step('Measuring', 95);
    const measured = download(await measureCache());
    const outputHash = await untilCancelled(deps.sha256(outputs.join('\n--\n')), signal);
    step('Done', 100);
    return {
      ...base,
      download: measured,
      timings: { ...(measured.fromCache ? { warmLoadMs: Math.round(loadMs) } : { coldLoadMs: Math.round(loadMs) }), perModelLoadMs, requestMs },
      memory: deps.heap(),
      outputHash,
      ok: true,
      lastStep: 'Done',
      finishedAt: new Date().toISOString(),
    };
  } catch (err) {
    if (signal?.aborted) throw abortError();
    if (err instanceof Error && err.name === 'AbortError') throw err;
    const cachedAfter = await measureCache().catch(() => ({ models: null, runtime: 0 }));
    if (signal?.aborted) throw abortError();
    return {
      ...base,
      download: { ...download(cachedAfter), fromCache: false },
      timings: { ...(loadMs !== undefined ? { coldLoadMs: Math.round(loadMs) } : {}), perModelLoadMs, requestMs },
      memory: deps.heap(),
      outputHash: '',
      ok: false,
      error: describe(err, lastStep),
      lastStep,
      finishedAt: new Date().toISOString(),
    };
  } finally {
    unsubscribe?.();
    client.dispose();
  }
}

/** The result as one line of plain text per measurement, for "Copy summary". */
export function benchSummary(r: BenchResult): string {
  const mb = (b: number) => `${(b / 1_000_000).toFixed(1)} MB`;
  const s = (ms: number | undefined) => (ms === undefined ? 'not measured' : `${(ms / 1000).toFixed(1)} s`);
  const req = r.timings.requestMs.length ? `${Math.round(r.timings.requestMs.reduce((a, b) => a + b, 0) / r.timings.requestMs.length)} ms average over ${r.timings.requestMs.length}` : 'not measured';
  return [
    `BriefReady device check (${r.settings} settings, ${r.profile} profile, ${r.threads ?? 1} ${(r.threads ?? 1) === 1 ? 'thread' : 'threads'}) — ${r.ok ? 'finished' : `stopped at "${r.lastStep}": ${r.error ?? 'unknown error'}`}`,
    `Device: ${r.device.deviceMemoryGb !== undefined ? `${r.device.deviceMemoryGb} GB RAM bucket, ` : ''}${r.device.cores ?? '?'} cores, WebGPU ${r.device.webgpu ? 'yes' : 'no'}, cross-origin isolated ${r.device.crossOriginIsolated ? 'yes' : 'no'}`,
    `Downloaded: models ${mb(r.download.modelBytes)}, runtime ${mb(r.download.runtimeBytes)} (cache now ${mb(r.download.cachedModelBytes)})`,
    `Load: cold ${s(r.timings.coldLoadMs)}, warm ${s(r.timings.warmLoadMs)}`,
    `Requests: ${req}`,
    `Memory: ${r.memory.jsHeapUsedMb !== undefined ? `${r.memory.jsHeapUsedMb.toFixed(0)} MB JS heap` : 'not exposed by this browser'}`,
    `Output hash: ${r.outputHash ? r.outputHash.slice(0, 16) : 'none'}`,
  ].join('\n');
}
