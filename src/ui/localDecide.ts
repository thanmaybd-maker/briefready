/**
 * "Let AI decide" through BriefReady's own on-device models: the same worker and the same loaded topic and
 * wording models as the reviews, so nothing new downloads and no text leaves the browser. Used when the
 * gateway and Chrome's built-in AI could not answer; whatever the models do not choose, the rules answer.
 */
import { localClient } from '../ai/localClient';
import type { LocalDecideInput, LocalDecideResult } from '../ai/types';
import { localAiAllowed } from './useLocalAi';

export type LocalDecider = (input: LocalDecideInput, signal: AbortSignal) => Promise<LocalDecideResult | null>;

/** Undefined where the page runs without the on-device models (no Worker support, or a rules-only test). */
export function localDecider(): LocalDecider | undefined {
  if (!localAiAllowed()) return undefined;
  return (input, signal) => {
    const client = localClient();
    // The self-test already showed the topic or wording model cannot run here: the rules answer at once.
    const broken = client.lastReadiness?.checks.some((c) => (c.stage === 'router' || c.stage === 'nli') && c.state === 'failed');
    if (broken || signal.aborted) return Promise.resolve(null);
    return new Promise<LocalDecideResult | null>((resolve, reject) => {
      const stop = () => resolve(null);
      signal.addEventListener('abort', stop, { once: true });
      client.decide(input).then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
    });
  };
}
