import { useEffect, useRef, useState, useSyncExternalStore, type Dispatch } from 'react';
import type { NeuralAiClient } from '../ai/client';
import { deviceCheckState, disposeLocalClient, localClient, subscribeDeviceCheck } from '../ai/localClient';
import type { NeuralProgressEvent } from '../ai/types';
import { analyze } from '../engine';
import { CANARY_REQUEST } from '../engine/policy';
import type { AiEnhancedRecord, AppAction, ReviewedRecord } from './state';

/**
 * The on-device models are part of every review (Thanmay's rule, 7 Dec): they start downloading as soon
 * as someone types, run on every review, and their extra findings merge into the result before Gemini
 * refines it. If the browser cannot run them (no Worker, offline, blocked download) the rules result
 * stands on its own and nothing is shown as broken.
 */
export type LocalAiPhase = 'idle' | 'loading' | 'checking' | 'done' | 'unavailable';

export interface LocalAiState {
  phase: LocalAiPhase;
  /** 0..100 while model files download, when the worker reports it. */
  progress: number | null;
  /** The request text the local check finished for (successfully or not). Gemini waits for this. */
  settledFor: string | null;
  /** Optional project/review-scoped settlement key to isolate identical request text across projects. */
  settledKey?: string | null;
}

/** How long Gemini waits for the local models on a first, still-downloading visit before going ahead. */
export const LOCAL_AI_PATIENCE_MS = 12_000;

/** After a failed load or run, how long before the next review may try the models again. */
export const RETRY_AFTER_MS = 30_000;

declare global {
  interface Window {
    /** Set by the browser tests that exercise the rules path alone. Never set by the app. */
    __BRIEFREADY_TEST_NO_LOCAL_AI__?: boolean;
  }
}

function localAiAllowed(): boolean {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') return false;
  return window.__BRIEFREADY_TEST_NO_LOCAL_AI__ !== true;
}

interface Inputs {
  projectId?: string;
  reviewSeq?: number;
  composerText: string;
  reviewed: ReviewedRecord | null;
  aiEnhanced: AiEnhancedRecord | null;
  dispatch: Dispatch<AppAction>;
}

export function useLocalAi({ projectId, reviewSeq = 0, composerText, reviewed, aiEnhanced, dispatch }: Inputs): LocalAiState {
  const [phase, setPhase] = useState<LocalAiPhase>('idle');
  const [progress, setProgress] = useState<number | null>(null);
  const [settledFor, setSettledFor] = useState<string | null>(null);
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const clientRef = useRef<NeuralAiClient | null>(null);
  // A failed load or run is tried again after a short pause (a dropped download should not stick for the session).
  const failedAtRef = useRef(0);
  const blocked = () => failedAtRef.current > 0 && Date.now() - failedAtRef.current < RETRY_AFTER_MS;
  const allowed = useRef(localAiAllowed()).current;
  const check = useSyncExternalStore(subscribeDeviceCheck, deviceCheckState, deviceCheckState);

  const unsubscribeRef = useRef<(() => void) | null>(null);
  const ensureClient = (): NeuralAiClient => {
    if (clientRef.current) return clientRef.current;
    // The same client the readiness check warmed on entry: its models are already loaded and proven.
    const client = localClient();
    unsubscribeRef.current = client.onProgress((ev: NeuralProgressEvent) => {
      if (typeof ev.progress === 'number' && ev.stage !== 'done') setProgress(Math.round(ev.progress));
    });
    clientRef.current = client;
    return client;
  };

  useEffect(() => () => {
    unsubscribeRef.current?.();
    disposeLocalClient();
    clientRef.current = null;
  }, []);

  // Preload while the person is still typing, so the models are ready when they press Review.
  const typing = composerText.trim().length > 0;
  useEffect(() => {
    if (check.running) {
      unsubscribeRef.current?.();
      unsubscribeRef.current = null;
      clientRef.current = null;
      setPhase('idle');
      setProgress(null);
      return;
    }
    if (!allowed || blocked() || clientRef.current || (!typing && !reviewed)) return;
    setPhase((p) => (p === 'idle' ? 'loading' : p));
    // Always the proving warm-up: it loads the same models, and the readiness check shares it.
    const client = ensureClient();
    void client
      .warmup(analyze(CANARY_REQUEST))
      .then(() => {
        if (deviceCheckState() === check && clientRef.current === client) setPhase((p) => (p === 'loading' ? 'idle' : p));
      })
      .catch(() => {
        if (deviceCheckState() !== check || clientRef.current !== client) return;
        unsubscribeRef.current?.();
        unsubscribeRef.current = null;
        failedAtRef.current = Date.now();
        clientRef.current = null;
        setPhase((p) => (p === 'loading' ? 'unavailable' : p));
      });
  }, [allowed, typing, reviewed, check]); // eslint-disable-line react-hooks/exhaustive-deps

  // Run on every new review. Always feed a fresh rules review (the worker's safety invariant).
  const text = reviewed?.text ?? null;
  const currentRunKey = text !== null ? `${projectId ?? ''}:${reviewSeq}:${text}` : null;
  const alreadyFor =
    aiEnhanced && aiEnhanced.text === text && (!aiEnhanced.projectId || !projectId || aiEnhanced.projectId === projectId)
      ? text
      : null;
  useEffect(() => {
    if (check.running) return;
    if (text === null) {
      setSettledFor(null);
      setSettledKey(null);
      setPhase((p) => p === 'loading' ? p : 'idle');
      setProgress(null);
      return;
    }
    if (alreadyFor !== null) {
      setSettledFor(text);
      setSettledKey(currentRunKey);
      return;
    }
    if (!allowed || blocked()) {
      setSettledFor(text);
      setSettledKey(currentRunKey);
      if (allowed) setPhase('unavailable');
      return;
    }
    let current = true;
    setSettledFor(null);
    setSettledKey(null);
    setPhase('checking');
    void ensureClient()
      .enhance(analyze(text))
      .then((res) => {
        if (!current || deviceCheckState() !== check) return;
        dispatch({
          type: 'APPLY_AI_REVIEW',
          record: {
            ...(projectId ? { projectId } : {}),
            text,
            review: res.review,
            totalMs: res.bundle.timingsMs.total,
            memoryProfile: res.bundle.memoryProfile,
            addedCount: res.review.findings.filter((f) => f.source === 'ai').length,
          },
        });
        setPhase('done');
        setProgress(null);
        setSettledFor(text);
        setSettledKey(currentRunKey);
      })
      .catch(() => {
        if (!current || deviceCheckState() !== check) return;
        failedAtRef.current = Date.now();
        setPhase('unavailable');
        setProgress(null);
        setSettledFor(text);
        setSettledKey(currentRunKey);
      });
    return () => { current = false; };
  }, [allowed, text, projectId, reviewSeq, alreadyFor, check]); // eslint-disable-line react-hooks/exhaustive-deps

  return { phase, progress, settledFor, settledKey };
}

/** True once Gemini may refine this review: the local check finished, or it has had its fair wait. */
export function useLocalAiSettled(state: LocalAiState, text: string | null, runScope?: string): boolean {
  const token = text !== null ? (runScope ? `${runScope}:${text}` : text) : null;
  const [waited, setWaited] = useState<string | null>(null);
  useEffect(() => {
    setWaited(null);
    if (token === null) return;
    const t = window.setTimeout(() => setWaited(token), LOCAL_AI_PATIENCE_MS);
    return () => window.clearTimeout(t);
  }, [token]);
  if (text === null || token === null) return false;
  if (runScope && state.settledKey !== undefined) {
    return state.settledKey === token || waited === token;
  }
  return state.settledFor === text || waited === token;
}
