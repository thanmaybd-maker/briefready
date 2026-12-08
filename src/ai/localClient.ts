/**
 * The one on-device AI client for the page. The readiness check warms and proves the models on entry, and
 * every review then reuses the same worker and loaded models.
 */
import { NeuralAiClient } from './client';

let shared: NeuralAiClient | null = null;

export function localClient(): NeuralAiClient {
  shared ??= new NeuralAiClient();
  return shared;
}

/** Stops the worker (page teardown, tests). */
export function disposeLocalClient(): void {
  shared?.dispose();
  shared = null;
}
