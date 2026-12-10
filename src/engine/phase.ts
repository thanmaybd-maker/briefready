/**
 * Round 3 · Improvement 2 — launch scope vs later phases (contract frozen 10 Dec 2026).
 *
 * Owner: Claude (src/engine/**). Checklist items and brief values carry an optional `phase`; absent
 * means launch. Classification happens in the rules (clause phase cues); these helpers keep every
 * reader of the review and the draft consistent.
 */
import type { ChecklistKind, DecisionKey, Draft, Review, ScopeGroup } from './types';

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

/** One thing planned for a later phase, with the decision it belongs to and the findings that quote it. */
export interface LaterEntry {
  key: DecisionKey;
  value: string;
  findingIds: string[];
}

const KEY_OF_KIND: Partial<Record<ChecklistKind, DecisionKey>> = {
  deliverable: 'deliverable',
  page: 'pages',
  feature: 'features',
  integration: 'integrations',
};

const norm = (s: string) => s.trim().toLowerCase();

/**
 * Everything planned for a later phase, in decision order. The review's later values come first, minus
 * anything the person moved back to the launch scope, then checklist items the person moved (or that
 * came in as later) and that the review does not already list. Without a review only the draft's own
 * later items are known. Every export reads this one list, so they cannot disagree.
 */
export function laterEntries(draft: Draft, review?: Review): LaterEntry[] {
  const movedBack = new Set(
    draft.checklist.filter((c) => c.movedByPerson && scopeOf(c) === 'launch').map((c) => `${KEY_OF_KIND[c.kind] ?? ''}|${norm(c.text)}`),
  );
  const movedBackText = new Set(
    draft.checklist.filter((c) => c.movedByPerson && scopeOf(c) === 'launch').map((c) => norm(c.text)),
  );
  const out: LaterEntry[] = [];
  const seen = new Set<string>();
  // A later item the person reworded is listed once, under their wording, from the checklist below.
  const reworded = new Set(draft.checklist.filter((c) => c.edited && norm(c.original) !== norm(c.text)).map((c) => norm(c.original)));
  for (const b of review?.brief ?? []) {
    for (const l of b.later ?? []) {
      const n = norm(l.value);
      if (!n || movedBackText.has(n) || movedBack.has(`${b.key}|${n}`) || reworded.has(n)) continue;
      const id = `${b.key}|${n}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ key: b.key, value: l.value, findingIds: [...l.findingIds] });
    }
  }
  const byId = new Map((review?.checklist ?? []).map((c) => [c.id, c] as const));
  for (const c of draft.checklist) {
    const key = KEY_OF_KIND[c.kind];
    if (!key || c.open || scopeOf(c) !== 'later') continue;
    const n = norm(c.text);
    if (!n || seen.has(`${key}|${n}`)) continue;
    seen.add(`${key}|${n}`);
    out.push({ key, value: c.text.trim(), findingIds: [...(byId.get(c.id)?.findingIds ?? [])] });
  }
  return out;
}
