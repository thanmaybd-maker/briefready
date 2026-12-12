/**
 * Round 3 · Improvement 2 — launch scope vs later phases (contract frozen 10 Dec 2026).
 *
 * Owner: Claude (src/engine/**). Checklist items and brief values carry an optional `phase`; absent
 * means launch. Classification happens in the rules (clause phase cues); these helpers keep every
 * reader of the review and the draft consistent.
 */
import { NON_COMMITTING_ANSWER_RE } from './draft';
import type { ChecklistKind, DecisionKey, Draft, DraftField, Review, ScopeGroup } from './types';

/** Checklist item kinds that render in their own sections (never mixed into Launch deliverables). */
export const SIDE_KINDS = new Set<ChecklistKind>(['exclusion', 'responsibility', 'constraint']);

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

const KEY_FROM_CHECKLIST: Partial<Record<ChecklistKind, DecisionKey>> = {
  deliverable: 'deliverable',
  page: 'pages',
  feature: 'features',
  integration: 'integrations',
};

/**
 * Single shared Launch-scope value for a DraftField across Brief, Exports, SPEC.md, Print, and What Changed.
 * - Subtracts whole items moved to Later (`phase: 'later'`, matching exact semicolon items, never substrings).
 * - Preserves edits and `customWording`.
 * - Adds promoted checklist items (`movedByPerson && phase === 'launch'`) once.
 * - Excludes non-committing placeholders ("Not sure", "TBD", etc.).
 */
export function launchFieldValue(draft: Draft, field: DraftField, _review?: Review): string {
  const raw = field.value?.trim() ?? '';
  if (NON_COMMITTING_ANSWER_RE.test(raw)) return '';
  if (!KEY_FROM_CHECKLIST[field.key as ChecklistKind] && !Object.values(KEY_FROM_CHECKLIST).includes(field.key)) {
    return raw;
  }
  const ofKey = draft.checklist.filter((c) => !c.open && !SIDE_KINDS.has(c.kind) && KEY_FROM_CHECKLIST[c.kind] === field.key);
  const movedLaterSet = new Set<string>();
  const editedMap = new Map<string, string>();
  const promoted: string[] = [];
  for (const c of ofKey) {
    const t = c.text.trim();
    const o = c.original.trim();
    if (scopeOf(c) === 'later') {
      if (t) movedLaterSet.add(norm(t));
      if (o) movedLaterSet.add(norm(o));
    } else {
      if (c.edited && o && t && norm(o) !== norm(t)) editedMap.set(norm(o), t);
      if (c.movedByPerson && t) promoted.push(t);
    }
  }
  const parts = raw ? raw.split(/;\s*/).map((p) => p.trim()).filter(Boolean) : [];
  const kept: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const pNorm = norm(part);
    if (movedLaterSet.has(pNorm)) continue;
    const mapped = editedMap.get(pNorm) ?? part;
    const mNorm = norm(mapped);
    if (seen.has(mNorm)) continue;
    seen.add(mNorm);
    kept.push(mapped);
  }
  for (const p of promoted) {
    const pNorm = norm(p);
    if (movedLaterSet.has(pNorm) || seen.has(pNorm)) continue;
    seen.add(pNorm);
    kept.push(p);
  }
  return kept.join('; ');
}

/** Splits a Launch-scoped field into confirmed values (client/person/custom) vs AI assumptions. */
export function splitLaunchField(
  draft: Draft,
  field: DraftField,
  review?: Review,
): { confirmed: string; assumed: string; combined: string } {
  const combined = launchFieldValue(draft, field, review);
  if (!combined) return { confirmed: '', assumed: '', combined: '' };
  if (!field.decidedByAi) return { confirmed: combined, assumed: '', combined };
  const aiPartsRaw = (field.reviewAnswer ?? '').split(/;\s*/).map((p) => p.trim()).filter(Boolean);
  if (aiPartsRaw.length === 0) return { confirmed: '', assumed: combined, combined };
  const aiSet = new Set(aiPartsRaw.map(norm));
  const confirmedParts: string[] = [];
  const assumedParts: string[] = [];
  for (const part of combined.split(/;\s*/)) {
    const clean = part.trim();
    if (!clean) continue;
    if (aiSet.has(norm(clean))) assumedParts.push(clean);
    else confirmedParts.push(clean);
  }
  return {
    confirmed: confirmedParts.join('; '),
    assumed: assumedParts.join('; '),
    combined,
  };
}

/** True when a decision is settled in Launch scope by confirmed client words or an explicit person answer (never AI or non-committing text). */
export function isSettledLaunchField(draft: Draft, field: DraftField, review?: Review): boolean {
  const { confirmed } = splitLaunchField(draft, field, review);
  if (confirmed.length === 0) return false;
  if (review && !field.edited && !field.answeredInReview && !field.customWording) {
    const decision = review.decisions.find((d) => d.key === field.key);
    if (decision && decision.label !== 'confirmed') return false;
  }
  return true;
}

/** Count of settled Launch decisions (0..12) shared identically across screens and exports. */
export function settledLaunchCount(draft: Draft, review?: Review): number {
  return draft.fields.filter((f) => isSettledLaunchField(draft, f, review)).length;
}
