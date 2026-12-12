import { useCallback, useEffect, useRef, useState } from 'react';
import { browserAiReady } from '../ai/browserAi';
import { modelsVerified } from '../ai/client';
import { checkCloudReadiness, type CloudReadiness } from '../ai/cloud';
import { deviceCheckState, localClient, subscribeDeviceCheck } from '../ai/localClient';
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

const cloudShaky = (result: CloudReadiness): boolean =>
  Boolean(result.rateLimited) || result.providers.some((p) => p.state === 'error' || p.state === 'timeout' || p.state === 'model' || p.state === 'bad-output' || p.state === 'quota');

function mergeCloudResult(prev: CloudReadiness | null, next: CloudReadiness): CloudReadiness {
  // Only HTTP 429 lacks a new provider verdict. A network failure must trigger a retry.
  if (!next.rateLimited) return next;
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
    let cloudController: AbortController | undefined;
    let localRun = 0;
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
      if (!live || !localAllowed || deviceCheckState().running) return;
      const run = ++localRun;
      const client = localClient();
      const failed = (report: LocalReadiness | null, detail: string | undefined) => {
        if (!live || run !== localRun) return;
        stopProgress();
        // Retire a failed worker immediately. A review can start a new one during the retry delay.
        if (!report) client.dispose();
        const retryIndex = latest.local.state === 'done' ? 0 : attempt;
        const retry = retryIndex < LOCAL_RETRY_MS.length;
        const delay = LOCAL_RETRY_MS[retryIndex]!;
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
        if (retry) later(() => {
          if (run === localRun) runLocal(retryIndex + 1);
        }, delay);
      };
      if (attempt > 0) {
        set((r) => ({ ...r, local: { ...r.local, retryingNow: true, nextRetryAt: null } }));
      }
      stopProgress();
      if (typeof client.onProgress === 'function') {
        unsubProgress = client.onProgress((ev) => {
          if (!live || run !== localRun) return;
          if (latest.local.state === 'done') {
            if (ev.stage === 'error' && !client.lastReadiness) failed(null, ev.status);
            return;
          }
          const pct = typeof ev.progress === 'number' && Number.isFinite(ev.progress) ? Math.max(0, Math.min(100, Math.round(ev.progress))) : null;
          const last = latest.local.progress;
          if (last?.stage === ev.stage && last.pct === pct && last.status === ev.status) return;
          set((r) => ({
            ...r,
            local: { ...r.local, progress: { stage: ev.stage, pct, status: ev.status } },
          }));
        });
      }
      client.warmup(analyze(CANARY_REQUEST))
        .then((report) => {
          if (!live || run !== localRun) return;
          if (modelsVerified(report)) {
            // Keep listening for a worker crash after startup so proof cannot outlive the worker.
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
      cloudController?.abort();
      const controller = new AbortController();
      cloudController = controller;
      if (attempt > 0) {
        set((r) => ({ ...r, cloud: { ...r.cloud, retryingNow: true, nextRetryAt: null } }));
      }
      void checkCloudReadiness(undefined, controller.signal).then((raw) => {
        if (!live || controller.signal.aborted) return;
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

    const unsubscribeCheck = subscribeDeviceCheck(() => {
      if (!localAllowed) return;
      ++localRun;
      stopProgress();
      set(r => ({ ...r, local: { state: 'checking', report: null } }));
      if (!deviceCheckState().running) runLocal(0);
    });

    let chromeStarted = false;
    triggerRefreshRef.current = () => {
      if (!live) return;
      clearTimers();
      if (!localAllowed) {
        set((r) => ({ ...r, local: { state: 'off', report: null } }));
      } else if (latest.local.state !== 'done') {
        set((r) => ({ ...r, local: { ...r.local, state: 'checking', retrying: false, retryingNow: false, nextRetryAt: null } }));
        runLocal(0);
      }
      set((r) => ({ ...r, cloud: { ...r.cloud, state: 'checking', retrying: false, retryingNow: false, nextRetryAt: null } }));
      runCloud(0);
      if (!chromeStarted) {
        chromeStarted = true;
        void browserAiReady().then((ok) => set((r) => ({ ...r, chrome: ok })));
      }
    };

    later(triggerRefreshRef.current, READINESS_DELAY_MS);

    // Back online after a drop: check whatever failed again straight away.
    const online = () => {
      if (localAllowed && latest.local.state === 'failed' && !latest.local.retrying) runLocal(0);
      if (latest.cloud.result && cloudShaky(latest.cloud.result) && !latest.cloud.retrying) runCloud(0);
    };
    window.addEventListener('online', online);
    return () => {
      live = false;
      unsubscribeCheck();
      stopProgress();
      triggerRefreshRef.current = () => {};
      cloudController?.abort();
      clearTimers();
      window.removeEventListener('online', online);
    };
  }, []);
  return { ...state, refresh };
}
