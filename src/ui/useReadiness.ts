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
  local: { state: 'checking' | 'done' | 'off' | 'failed'; report: LocalReadiness | null; detail?: string; retrying?: boolean };
  cloud: { state: 'checking' | 'done'; result: CloudReadiness | null; retrying?: boolean };
  chrome: boolean | null;
}

const START: Readiness = { local: { state: 'checking', report: null }, cloud: { state: 'checking', result: null }, chrome: null };

/** How long after first paint the checks start, so the opening frames stay smooth. */
export const READINESS_DELAY_MS = 1_200;
/** A failed model check is tried again after these pauses (a dropped download or a busy CPU passes). */
export const LOCAL_RETRY_MS = [4_000, 15_000, 45_000];
/** An unreachable gateway or a provider that timed out is asked again after these pauses (past the gateway's one-minute hold on a shaky result). */
export const CLOUD_RETRY_MS = [65_000, 125_000];

const localOk = (report: LocalReadiness | null): report is LocalReadiness => !!report && report.checks.length > 0 && report.checks.every((c) => c.state !== 'failed');
const cloudShaky = (result: CloudReadiness): boolean => result.providers.some((p) => p.state === 'error' || p.state === 'timeout');

export function useReadiness(): Readiness {
  const [state, setState] = useState<Readiness>(START);
  useEffect(() => {
    let live = true;
    const controller = new AbortController();
    const timers: number[] = [];
    const later = (fn: () => void, ms: number) => timers.push(window.setTimeout(fn, ms));
    // The latest state, for the reconnect handler (read outside React's updater).
    let latest = START;
    const set = (fn: (r: Readiness) => Readiness) => {
      if (!live) return;
      latest = fn(latest);
      setState(latest);
    };

    const runLocal = (attempt: number) => {
      if (!live) return;
      const retry = attempt < LOCAL_RETRY_MS.length;
      const failed = (report: LocalReadiness | null, detail: string | undefined) => {
        set((r) => ({ ...r, local: { state: 'failed', report, retrying: retry, ...(detail ? { detail } : {}) } }));
        if (retry) later(() => runLocal(attempt + 1), LOCAL_RETRY_MS[attempt]!);
      };
      localClient().warmup(analyze(CANARY_REQUEST))
        .then((report) => {
          if (localOk(report)) set((r) => ({ ...r, local: { state: 'done', report } }));
          else failed(report, report ? undefined : 'the self-test returned no report');
        })
        .catch((error: unknown) => failed(null, error instanceof Error && error.message ? error.message : 'the model worker did not start'));
    };

    const runCloud = (attempt: number) => {
      if (!live) return;
      void checkCloudReadiness(undefined, controller.signal).then((result) => {
        const retry = cloudShaky(result) && attempt < CLOUD_RETRY_MS.length;
        set((r) => ({ ...r, cloud: { state: 'done', result, retrying: retry } }));
        if (retry) later(() => runCloud(attempt + 1), CLOUD_RETRY_MS[attempt]!);
      });
    };

    const localAllowed = typeof Worker !== 'undefined' && window.__BRIEFREADY_TEST_NO_LOCAL_AI__ !== true;
    later(() => {
      if (!localAllowed) set((r) => ({ ...r, local: { state: 'off', report: null } }));
      else runLocal(0);
      runCloud(0);
      void browserAiReady().then((ok) => set((r) => ({ ...r, chrome: ok })));
    }, READINESS_DELAY_MS);

    // Back online after a drop: check whatever failed again straight away.
    const online = () => {
      if (localAllowed && latest.local.state === 'failed' && !latest.local.retrying) runLocal(LOCAL_RETRY_MS.length);
      if (latest.cloud.result && cloudShaky(latest.cloud.result) && !latest.cloud.retrying) runCloud(CLOUD_RETRY_MS.length);
    };
    window.addEventListener('online', online);
    return () => {
      live = false;
      controller.abort();
      timers.forEach((t) => window.clearTimeout(t));
      window.removeEventListener('online', online);
    };
  }, []);
  return state;
}
