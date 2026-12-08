import { useEffect, useState } from 'react';
import { browserAiReady } from '../ai/browserAi';
import { checkCloudReadiness, type CloudReadiness } from '../ai/cloud';
import { localClient } from '../ai/localClient';
import type { LocalReadiness } from '../ai/types';
import { analyze } from '../engine';
import { CANARY_REQUEST } from '../engine/policy';

/**
 * Readiness on entry (Thanmay's rule, 8 Dec): as soon as the app opens, in the background, load the three
 * on-device models and prove each one on BriefReady's synthetic sample, ask the gateway to prove Gemini and
 * every backup provider, and see whether Chrome's built-in model is present. Nothing here blocks typing or
 * a review, and no client text is ever sent to check readiness.
 */
export interface Readiness {
  local: { state: 'checking' | 'done' | 'off' | 'failed'; report: LocalReadiness | null; detail?: string };
  cloud: { state: 'checking' | 'done'; result: CloudReadiness | null };
  chrome: boolean | null;
}

const START: Readiness = { local: { state: 'checking', report: null }, cloud: { state: 'checking', result: null }, chrome: null };

/** How long after first paint the checks start, so the opening frames stay smooth. */
export const READINESS_DELAY_MS = 1_200;

export function useReadiness(): Readiness {
  const [state, setState] = useState<Readiness>(START);
  useEffect(() => {
    let live = true;
    const controller = new AbortController();
    const set = (fn: (r: Readiness) => Readiness) => { if (live) setState(fn); };
    const timer = window.setTimeout(() => {
      const localAllowed = typeof Worker !== 'undefined' && window.__BRIEFREADY_TEST_NO_LOCAL_AI__ !== true;
      if (!localAllowed) {
        set((r) => ({ ...r, local: { state: 'off', report: null } }));
      } else {
        localClient().warmup(analyze(CANARY_REQUEST))
          .then((report) => set((r) => ({ ...r, local: { state: report && report.checks.every((c) => c.state !== 'failed') ? 'done' : 'failed', report } })))
          .catch((error: unknown) => set((r) => ({ ...r, local: { state: 'failed', report: null, detail: error instanceof Error ? error.message : 'Could not start.' } })));
      }
      void checkCloudReadiness(undefined, controller.signal).then((result) => set((r) => ({ ...r, cloud: { state: 'done', result } })));
      void browserAiReady().then((ok) => set((r) => ({ ...r, chrome: ok })));
    }, READINESS_DELAY_MS);
    return () => {
      live = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, []);
  return state;
}
