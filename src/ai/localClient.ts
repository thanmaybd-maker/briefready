/**
 * The one on-device AI client for the page. The readiness check warms and proves the models on entry, and
 * every review then reuses the same worker and loaded models.
 */
import { NeuralAiClient } from './client';

let shared: NeuralAiClient | null = null;
let check = { running: false };
const listeners = new Set<() => void>();

export function deviceCheckState() {
  return check;
}

export function subscribeDeviceCheck(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Release the page worker before the benchmark inspects or clears the cache. */
export async function withDeviceCheck<T>(run: () => Promise<T>): Promise<T> {
  if (check.running) throw new Error('A device check is already running.');
  check = { running: true };
  try {
    shared?.dispose();
    for (const notify of listeners) notify();
    return await run();
  } finally {
    check = { running: false };
    for (const notify of listeners) notify();
  }
}

export function localClient(): NeuralAiClient {
  shared ??= new NeuralAiClient(undefined, { canStart: () => !check.running });
  return shared;
}

/** Stops the worker (page teardown, tests). */
export function disposeLocalClient(): void {
  shared?.dispose();
  shared = null;
}
