import { useCallback, useEffect, useRef, useState } from 'react';
import { browserAiReady } from '../ai/browserAi';
import { modelsVerified } from '../ai/client';
import { checkCloudReadiness, type CloudReadiness } from '../ai/cloud';
import { deviceCheckState, localClient, subscribeDeviceCheck } from '../ai/localClient';
import type { LocalReadiness } from '../ai/types';
import { needsCloudCheck } from './readinessProof';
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
  offline?: boolean;
  chrome: boolean | null;
  refresh?: () => void;
}

const START: Readiness = { local: { state: 'checking', report: null }, cloud: { state: 'checking', result: null }, chrome: null };

/** Start checks immediately (100 ms) so opening animation time is utilized to finish loading all models. */
export const READINESS_DELAY_MS = 100;
export const RETRY_MS = 10_000;

export function useReadiness(): Readiness {
  const [state, setState] = useState<Readiness>(START);
  const triggerRefreshRef = useRef<() => void>(() => {});
  const refresh = useCallback(() => triggerRefreshRef.current(), []);

  useEffect(() => {
    let live = true;
    let latest = START;
    let online = navigator.onLine !== false;
    let localRun = 0;
    let localBusy = false;
    let queuedRefresh = false;
    let cloudController: AbortController | undefined;
    let cooldown = 0;
    let chromeStarted = false;
    let unsubProgress: (() => void) | undefined;
    const localAllowed = typeof Worker !== 'undefined' && window.__BRIEFREADY_TEST_NO_LOCAL_AI__ !== true;
    type Timer = 'start' | 'local' | 'cloud';
    const timers: Partial<Record<Timer, number>> = {};
    const clear = (key: Timer) => {
      window.clearTimeout(timers[key]);
      delete timers[key];
    };
    const later = (key: Timer, fn: () => void, ms: number) => {
      clear(key);
      timers[key] = window.setTimeout(() => {
        delete timers[key];
        if (live) fn();
      }, ms);
    };
    const set = (patch: Partial<Readiness>) => {
      if (!live) return;
      latest = { ...latest, ...patch, offline: !online };
      setState(latest);
    };
    const runLocal = () => {
      clear('local');
      if (!live || !localAllowed || deviceCheckState().running || localBusy) return;
      const run = ++localRun;
      localBusy = true;
      const client = localClient();
      const failed = (report: LocalReadiness | null, detail?: string) => {
        if (!live || run !== localRun) return;
        unsubProgress?.();
        unsubProgress = undefined;
        if (!report) client.dispose();
        set({ local: {
          state: 'failed', report, detail, retrying: online,
          retryingNow: false, nextRetryAt: online ? Date.now() + RETRY_MS : null,
        } });
        if (online) later('local', runLocal, RETRY_MS);
      };
      if (latest.local.state === 'failed') {
        set({ local: { ...latest.local, retryingNow: true, nextRetryAt: null } });
      }
      unsubProgress?.();
      unsubProgress = client.onProgress?.(ev => {
        if (!live || run !== localRun) return;
        if (latest.local.state === 'done') {
          if (ev.stage === 'error' && !client.lastReadiness) failed(null, ev.status);
          return;
        }
        const pct = typeof ev.progress === 'number' && Number.isFinite(ev.progress)
          ? Math.max(0, Math.min(100, Math.round(ev.progress))) : null;
        const last = latest.local.progress;
        if (last?.stage === ev.stage && last.pct === pct && last.status === ev.status) return;
        set({ local: { ...latest.local, progress: { stage: ev.stage, pct, status: ev.status } } });
      });
      void client.warmup(analyze(CANARY_REQUEST)).then(report => {
        if (!live || run !== localRun || queuedRefresh) return;
        if (modelsVerified(report)) {
          // Keep the subscription alive to revoke proof immediately on a worker crash.
          set({ local: { state: 'done', report, retrying: false, retryingNow: false, nextRetryAt: null } });
        } else failed(report, report ? undefined : 'the self-test returned no report');
      }).catch((error: unknown) => {
        if (!queuedRefresh) failed(null, error instanceof Error ? error.message : 'the model worker did not start');
      }).finally(() => {
        if (!live || run !== localRun) return;
        localBusy = false;
        if (queuedRefresh) {
          queuedRefresh = false;
          runLocal();
        }
      });
    };

    const runCloud = () => {
      clear('cloud');
      if (!live || !online || cloudController) return;
      if (cooldown > Date.now()) {
        set({ cloud: { ...latest.cloud, retrying: true, nextRetryAt: cooldown } });
        later('cloud', runCloud, cooldown - Date.now());
        return;
      }
      const controller = new AbortController();
      cloudController = controller;
      set({ cloud: latest.cloud.retrying
        ? { ...latest.cloud, retryingNow: true, nextRetryAt: null }
        : { ...latest.cloud, state: 'checking', nextRetryAt: null } });
      const complete = (raw: CloudReadiness) => {
        if (!live || controller.signal.aborted) return;
        cloudController = undefined;
        // Keep earlier rows visible during a 429, without treating them as fresh passes.
        const previous = latest.cloud.result;
        const result = raw.rateLimited && previous?.providers.length
          ? { ...previous, rateLimited: true, retryAfterMs: raw.retryAfterMs } : raw;
        const retry = needsCloudCheck(result);
        const wait = raw.rateLimited ? Math.max(RETRY_MS, raw.retryAfterMs ?? 15_000) : RETRY_MS;
        cooldown = raw.rateLimited ? Date.now() + wait : 0;
        set({ cloud: { state: 'done', result, retrying: retry, retryingNow: false,
          nextRetryAt: retry ? Date.now() + wait : null } });
        if (retry) later('cloud', runCloud, wait);
      };
      void checkCloudReadiness(undefined, controller.signal).then(complete, () =>
        complete({ gateway: true, providers: [], unverified: true }));
    };

    const unsubscribeCheck = subscribeDeviceCheck(() => {
      if (!localAllowed) return;
      clear('local');
      ++localRun;
      unsubProgress?.();
      localBusy = queuedRefresh = false;
      set({ local: { state: 'checking', report: null } });
      if (!deviceCheckState().running) runLocal();
    });
    const start = () => {
      if (!live) return;
      clear('start');
      if (!localAllowed) set({ local: { state: 'off', report: null } });
      else if (latest.local.state !== 'done') {
        if (localBusy) queuedRefresh = true;
        else runLocal();
      }
      cloudController?.abort();
      cloudController = undefined;
      if (online) runCloud();
      else pause();
      if (!chromeStarted) {
        chromeStarted = true;
        void browserAiReady().then(ok => set({ chrome: ok }), () => set({ chrome: false }));
      }
    };
    const pause = () => {
      online = false;
      clear('local');
      clear('cloud');
      cloudController?.abort();
      cloudController = undefined;
      set({
        local: { ...latest.local, retrying: false, nextRetryAt: null },
        cloud: { state: 'done', result: null },
      });
    };
    const resume = () => {
      online = true;
      set({});
      if (!chromeStarted) start();
      else {
        if (latest.local.state === 'failed') runLocal();
        if (!latest.cloud.result || needsCloudCheck(latest.cloud.result)) runCloud();
      }
    };
    triggerRefreshRef.current = start;
    later('start', start, READINESS_DELAY_MS);
    window.addEventListener('offline', pause);
    window.addEventListener('online', resume);
    return () => {
      live = false;
      unsubscribeCheck();
      unsubProgress?.();
      triggerRefreshRef.current = () => {};
      cloudController?.abort();
      clear('start');
      clear('local');
      clear('cloud');
      window.removeEventListener('offline', pause);
      window.removeEventListener('online', resume);
    };
  }, []);
  return { ...state, refresh };
}
