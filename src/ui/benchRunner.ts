import {
  BenchUnavailableError,
  benchSummary,
  runBenchmark,
  type BenchOptions,
  type BenchResult,
  type BenchSettings,
} from '../ai/bench';
import { withDeviceCheck } from '../ai/localClient';

export { BenchUnavailableError, benchSummary };
export type { BenchOptions, BenchResult, BenchSettings };

export type BenchRunnerFn = (settings: BenchSettings, options?: BenchOptions) => Promise<BenchResult>;

declare global {
  interface Window {
    __briefReadyBenchRunner?: BenchRunnerFn;
  }
}

export function executeDeviceCheck(settings: BenchSettings, options?: BenchOptions): Promise<BenchResult> {
  const runner = typeof window !== 'undefined' ? window.__briefReadyBenchRunner : undefined;
  return withDeviceCheck(() => (runner ?? runBenchmark)(settings, options));
}
