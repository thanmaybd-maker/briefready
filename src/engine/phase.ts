/**
 * Round 3 · Improvement 2 — launch scope vs later phases (contract frozen 10 Dec 2026).
 *
 * Owner: Claude (src/engine/**). Checklist items and brief values carry an optional `phase`; absent
 * means launch. Classification happens in the rules (clause phase cues); these helpers keep every
 * reader of the review and the draft consistent.
 */
import type { ScopeGroup } from './types';

/** The scope of an item. Anything without `phase: 'later'` belongs to the launch scope. */
export function scopeOf(item: { phase?: ScopeGroup }): ScopeGroup {
  return item.phase === 'later' ? 'later' : 'launch';
}

/** Splits items into launch scope and later, keeping their order. */
export function splitByScope<T extends { phase?: ScopeGroup }>(items: readonly T[]): { launch: T[]; later: T[] } {
  const launch: T[] = [];
  const later: T[] = [];
  for (const item of items) (scopeOf(item) === 'later' ? later : launch).push(item);
  return { launch, later };
}
