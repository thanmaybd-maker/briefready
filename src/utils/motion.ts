import { flushSync } from 'react-dom';

/**
 * Motion helpers for the few effects CSS cannot express on its own.
 * Every helper is a no-op when the user asks for reduced motion or the
 * browser lacks the API, so the interface behaves the same without it.
 */

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

type TransitionResult = { ready?: Promise<unknown>; finished?: Promise<unknown> } | undefined;
type TransitionStarter = (update: () => void) => TransitionResult;

function viewTransitionStarter(): TransitionStarter | null {
  if (typeof document === 'undefined') return null;
  if (document.visibilityState === 'hidden') return null;
  const start = (document as Document & { startViewTransition?: TransitionStarter }).startViewTransition;
  if (typeof start !== 'function') return null;
  if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') return null;
  // Rows are named with `match-element`; without it only a page crossfade would play.
  if (!CSS.supports('view-transition-name', 'match-element')) return null;
  return start.bind(document);
}

/** Runs a state update inside a View Transition where supported, otherwise directly. */
export function withViewTransition(update: () => void): void {
  const start = viewTransitionStarter();
  if (!start || prefersReducedMotion()) {
    update();
    return;
  }
  try {
    const vt = start(() => flushSync(update));
    vt?.ready?.catch(() => {});
    vt?.finished?.catch(() => {});
  } catch {
    update();
  }
}

const SHAKE_FRAMES: Keyframe[] = [
  { transform: 'translateX(0)' },
  { transform: 'translateX(-4px)' },
  { transform: 'translateX(4px)' },
  { transform: 'translateX(-3px)' },
  { transform: 'translateX(3px)' },
  { transform: 'translateX(0)' },
];

/** A short horizontal shake that marks an input as needing attention. */
export function shake(el: HTMLElement | null): void {
  if (!el || prefersReducedMotion() || typeof el.animate !== 'function') return;
  el.animate(SHAKE_FRAMES, { duration: 240, easing: 'ease-out' });
}
