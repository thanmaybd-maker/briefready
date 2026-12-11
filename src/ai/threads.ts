/**
 * How many threads ONNX Runtime Web may use. Several threads need a cross-origin isolated page (COOP and COEP headers):
 * GitHub Pages cannot send them, Cloudflare Pages and the local dev and preview servers do. Shared by the model worker
 * and the Device check, so both always agree.
 */
export const MAX_ONNX_THREADS = 4;

export function onnxThreads(isolated: boolean, cores: number): number {
  if (!isolated || !Number.isFinite(cores) || cores < 2) return 1;
  return Math.min(MAX_ONNX_THREADS, Math.floor(cores));
}

/** The thread count this page allows: works on the main thread and in a worker. */
export function pageThreads(): number {
  const isolated = typeof self !== 'undefined' && 'crossOriginIsolated' in self && Boolean(self.crossOriginIsolated);
  const cores = typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : 2;
  return onnxThreads(isolated, cores);
}
