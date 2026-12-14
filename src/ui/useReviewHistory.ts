import { useLayoutEffect, useEffectEvent } from 'react';
import type { AppView, ReviewStep } from './state';

function isStep(value: unknown): value is ReviewStep {
  return value === 'review' || value === 'changes' || value === 'ask';
}

/** Keep only navigation information in history. The current draft always stays in the reducer. */
export function useReviewHistory(
  project: string | null, view: AppView, go: (step: ReviewStep) => boolean,
) {
  const navigate = useEffectEvent(go);
  useLayoutEffect(() => {
    if (!project || !isStep(view)) return;
    const history = window.history;
    const previous = history.state?.briefReady;
    const entry = { ...history.state, briefReady: { project, view } };
    try {
      if (previous?.project !== project) history.replaceState(entry, '');
      else if (previous.view !== view) history.pushState(entry, '');
    } catch {
      return; // Some embedded browsers disallow writing session history.
    }
    const restore = (event: PopStateEvent) => {
      const target = event.state?.briefReady;
      if (target?.project !== project || !isStep(target.view) || target.view === view) return;
      if (!navigate(target.view)) {
        // The unsaved-edit dialog can be cancelled. Keep this entry on the current view until resolved.
        history.replaceState(entry, '');
      }
    };
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [project, view]);
}
