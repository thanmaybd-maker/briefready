import { useCallback, useEffect, useRef, useState } from 'react';
import { browserAiReady } from '../ai/browserAi';
import { checkCloudReadiness, type CloudReadiness } from '../ai/cloud';
import { localClient } from '../ai/localClient';
import type { LocalReadiness } from '../ai/types';
import { analyze } from '../engine';
import { CANARY_REQUEST } from '../engine/policy';

/**
 * Readiness on entry (Thanmay's rule, 8 Dec): as soon as the app opens — starting right away while
 * any intro animation plays — load the three on-device models and prove each one on BriefReady's
 * synthetic sample, ask the gateway to prove Gemini and every backup provider, and see whether
 * Chrome's built-in model is present. Missing/failed models or cloud routes retry every 10 seconds.
 */
export interface LocalProgressInfo {
  stage: string;
  pct: number | null;
  status: string;
}

export interface Readiness {
  local: {
    state: 'checking' | 'done' | 'off' | 'failed';
    report: LocalReadiness | null;
    detail?: string;
    retrying?: boolean;
    retryingNow?: boolean;
    nextRetryAt?: number | null;
    progress?: LocalProgressInfo | null;
  };
  cloud: {
    state: 'checking' | 'done';
    result: CloudReadiness | null;
    retrying?: boolean;
    retryingNow?: boolean;
    nextRetryAt?: number | null;
  };
  chrome: boolean | null;
  refresh?: () => void;
}

const START: Readiness = { local: { state: 'checking', report: null }, cloud: { state: 'checking', result: null }, chrome: null };

/** Start checks immediately (100 ms) so opening animation time is utilized to finish loading all models. */
export const READINESS_DELAY_MS = 100;
/** Any failed local model check retries every 10 seconds. */
export const LOCAL_RETRY_MS = [10_000, 10_000, 10_000, 10_000, 10_000, 10_000];
/** Any timed-out, unrouted, or failing cloud provider retries every 10 seconds (matching gateway 10 s shaky cache). */
export const CLOUD_RETRY_MS = [10_000, 10_000, 10_000, 10_000, 10_000, 15_000];

const localOk = (report: LocalReadiness | null): report is LocalReadiness => !!report && report.checks.length > 0 && report.checks.every((c) => c.state !== 'failed');
const cloudShaky = (result: CloudReadiness): boolean =>
  Boolean(result.rateLimited) || result.providers.some((p) => p.state === 'error' || p.state === 'timeout' || p.state === 'model' || p.state === 'bad-output' || p.state === 'quota');

function mergeCloudResult(prev: CloudReadiness | null, next: CloudReadiness): CloudReadiness {
  if (!next.rateLimited) {
    // If a transient network error hit after earlier providers succeeded, keep already-proven ready rows visible during retry.
    const allErrors = next.gateway && next.providers.length > 0 && next.providers.every((p) => p.state === 'error');
    if (!allErrors || !prev?.providers.length) return next;
    return {
      ...prev,
      checkedAt: next.checkedAt ?? prev.checkedAt,
    };
  }
  return prev?.providers.length
    ? { ...prev, rateLimited: true }
    : { gateway: true, unverified: false, rateLimited: true, providers: [] };
}

export function useReadiness(): Readiness {
  const [state, setState] = useState<Readiness>(START);
  const triggerRefreshRef = useRef<() => void>(() => {});
  const refresh = useCallback(() => {
    triggerRefreshRef.current();
  }, []);

  useEffect(() => {
    let live = true;
    const controller = new AbortController();
    const timers: number[] = [];
    const clearTimers = () => {
      while (timers.length) window.clearTimeout(timers.pop());
    };
    const later = (fn: () => void, ms: number) => timers.push(window.setTimeout(fn, ms));
    // The latest state, for the reconnect/retry handler (read outside React's updater).
    let latest = START;
    const set = (fn: (r: Readiness) => Readiness) => {
      if (!live) return;
      latest = fn(latest);
      setState(latest);
    };

    const localAllowed = typeof Worker !== 'undefined' && window.__BRIEFREADY_TEST_NO_LOCAL_AI__ !== true;

    let unsubProgress: (() => void) | null = null;
    const stopProgress = () => {
      unsubProgress?.();
      unsubProgress = null;
    };

    const runLocal = (attempt: number) => {
      if (!live || !localAllowed) return;
      const retry = attempt < LOCAL_RETRY_MS.length;
      const failed = (report: LocalReadiness | null, detail: string | undefined) => {
        stopProgress();
        const delay = LOCAL_RETRY_MS[attempt]!;
        set((r) => ({
          ...r,
          local: {
            state: 'failed',
            report,
            retrying: retry,
            retryingNow: false,
            nextRetryAt: retry ? Date.now() + delay : null,
            progress: null,
            ...(detail ? { detail } : {}),
          },
        }));
        if (retry) later(() => runLocal(attempt + 1), delay);
      };
      const client = localClient();
      if (attempt > 0) {
        set((r) => ({ ...r, local: { ...r.local, retryingNow: true, nextRetryAt: null } }));
        if (latest.local.report === null && typeof client.dispose === 'function') {
          client.dispose();
        }
      }
      stopProgress();
      if (typeof client.onProgress === 'function') {
        unsubProgress = client.onProgress((ev) => {
          if (!live || latest.local.state === 'done') return;
          const pct = typeof ev.progress === 'number' && Number.isFinite(ev.progress) ? Math.max(0, Math.min(100, Math.round(ev.progress))) : null;
          set((r) => ({
            ...r,
            local: r.local.state === 'done'
              ? r.local
              : { ...r.local, progress: { stage: ev.stage, pct, status: ev.status } },
          }));
        });
      }
      client.warmup(analyze(CANARY_REQUEST))
        .then((report) => {
          if (localOk(report)) {
            stopProgress();
            set((r) => ({
              ...r,
              local: { state: 'done', report, retrying: false, retryingNow: false, nextRetryAt: null, progress: null },
            }));
          } else {
            failed(report, report ? undefined : 'the self-test returned no report');
          }
        })
        .catch((error: unknown) => failed(null, error instanceof Error && error.message ? error.message : 'the model worker did not start'));
    };

    const runCloud = (attempt: number) => {
      if (!live) return;
      if (attempt > 0) {
        set((r) => ({ ...r, cloud: { ...r.cloud, retryingNow: true, nextRetryAt: null } }));
      }
      void checkCloudReadiness(undefined, controller.signal).then((raw) => {
        if (!live) return;
        const merged = mergeCloudResult(latest.cloud.result, raw);
        const retry = cloudShaky(merged) && attempt < CLOUD_RETRY_MS.length;
        const waitMs = merged.rateLimited ? 15_000 : CLOUD_RETRY_MS[attempt]!;
        set((r) => ({
          ...r,
          cloud: {
            state: 'done',
            result: merged,
            retrying: retry,
            retryingNow: false,
            nextRetryAt: retry ? Date.now() + waitMs : null,
          },
        }));
        if (retry) later(() => runCloud(attempt + 1), waitMs);
      });
    };

    triggerRefreshRef.current = () => {
      if (!live) return;
      clearTimers();
      if (localAllowed && latest.local.state !== 'done') {
        set((r) => ({ ...r, local: { ...r.local, state: 'checking', retrying: false, retryingNow: false, nextRetryAt: null } }));
        runLocal(0);
      }
      set((r) => ({ ...r, cloud: { ...r.cloud, state: 'checking', retrying: false, retryingNow: false, nextRetryAt: null } }));
      runCloud(0);
    };

    later(() => {
      if (!localAllowed) set((r) => ({ ...r, local: { state: 'off', report: null } }));
      else runLocal(0);
      runCloud(0);
      void browserAiReady().then((ok) => set((r) => ({ ...r, chrome: ok })));
    }, READINESS_DELAY_MS);

    // Back online after a drop: check whatever failed again straight away.
    const online = () => {
      if (localAllowed && latest.local.state === 'failed' && !latest.local.retrying) runLocal(0);
      if (latest.cloud.result && cloudShaky(latest.cloud.result) && !latest.cloud.retrying) runCloud(0);
    };
    window.addEventListener('online', online);
    return () => {
      live = false;
      stopProgress();
      triggerRefreshRef.current = () => {};
      controller.abort();
      clearTimers();
      window.removeEventListener('online', online);
    };
  }, []);
  return { ...state, refresh };
}
