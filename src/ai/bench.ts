/**
 * Round 3 · Improvement 3 — Device check (contract frozen 10 Dec 2026). Owner: Claude.
 *
 * Runs the on-device models on fixed inputs and reports download size, load times, request times,
 * memory (where the browser exposes it) and an output hash, so a physical phone can be compared with
 * the laptop and with Round 2's settings. The UI (Device check screen, Antigravity) only calls
 * runBenchmark and shows the result; all measuring lives here.
 *
 * Contract stage: runBenchmark rejects with BenchUnavailableError until the measuring code lands, so the
 * screen can be built and tested against the error path and against a stubbed result.
 */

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
  /** App build id shown in the UI footer. */
  build: string;
  settings: BenchSettings;
  /** 'warm' (3 models) or 'compact' (2 models), as chosen for this device. */
  profile: 'warm' | 'compact';
  device: {
    userAgent: string;
    /** navigator.deviceMemory bucket in GB, when the browser reports it. */
    deviceMemoryGb?: number;
    cores?: number;
    webgpu: boolean;
    online: boolean;
  };
  download: {
    /** Bytes of model files fetched in this run (0 when everything came from the cache). */
    modelBytes: number;
    /** Bytes of the ONNX Runtime WASM file fetched in this run. */
    runtimeBytes: number;
    /** Total size of the cached model files after the run. */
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

/** Thrown while the measuring code is not built yet. */
export class BenchUnavailableError extends Error {
  constructor() {
    super('Device check is not available in this build yet.');
    this.name = 'BenchUnavailableError';
  }
}

/** Runs the device check with the given settings. */
export async function runBenchmark(_settings: BenchSettings, _options: BenchOptions = {}): Promise<BenchResult> {
  throw new BenchUnavailableError();
}

/** The result as one line of plain text per measurement, for "Copy summary". */
export function benchSummary(r: BenchResult): string {
  const mb = (b: number) => `${(b / 1_000_000).toFixed(1)} MB`;
  const s = (ms: number | undefined) => (ms === undefined ? 'not measured' : `${(ms / 1000).toFixed(1)} s`);
  const req = r.timings.requestMs.length ? `${Math.round(r.timings.requestMs.reduce((a, b) => a + b, 0) / r.timings.requestMs.length)} ms average over ${r.timings.requestMs.length}` : 'not measured';
  return [
    `BriefReady device check (${r.settings} settings, ${r.profile} profile) — ${r.ok ? 'finished' : `stopped at "${r.lastStep}": ${r.error ?? 'unknown error'}`}`,
    `Device: ${r.device.deviceMemoryGb !== undefined ? `${r.device.deviceMemoryGb} GB RAM bucket, ` : ''}${r.device.cores ?? '?'} cores, WebGPU ${r.device.webgpu ? 'yes' : 'no'}`,
    `Downloaded: models ${mb(r.download.modelBytes)}, runtime ${mb(r.download.runtimeBytes)} (cache now ${mb(r.download.cachedModelBytes)})`,
    `Load: cold ${s(r.timings.coldLoadMs)}, warm ${s(r.timings.warmLoadMs)}`,
    `Requests: ${req}`,
    `Memory: ${r.memory.jsHeapUsedMb !== undefined ? `${r.memory.jsHeapUsedMb.toFixed(0)} MB JS heap` : 'not exposed by this browser'}`,
    `Output hash: ${r.outputHash.slice(0, 16)}`,
  ].join('\n');
}
