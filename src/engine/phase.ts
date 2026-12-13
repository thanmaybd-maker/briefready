/**
 * Round 3 · Improvement 2 — launch scope vs later phases (contract frozen 10 Dec 2026).
 *
 * Owner: Claude (src/engine/**). Checklist items and brief values carry an optional `phase`; absent
 * means launch. Classification happens in the rules (clause phase cues); these helpers keep every
 * reader of the review and the draft consistent.
 */
import { NON_COMMITTING_ANSWER_RE } from './draft';
import type { ChecklistKind, DecisionKey, Draft, DraftChecklistItem, DraftField, Review, ScopeGroup } from './types';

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
  const removed = new Set<string>();
  const removedText = new Set<string>();
  for (const r of draft.removedChecklist ?? []) {
    const rk = KEY_OF_KIND[r.kind];
    if (!rk) continue;
    const rt = norm(r.text);
    const ro = norm(r.original);
    if (rt) {
      removed.add(`${rk}|${rt}`);
      removedText.add(rt);
    }
    if (ro) {
      removed.add(`${rk}|${ro}`);
      removedText.add(ro);
    }
  }
  const boundary = draft.fields.find((f) => f.key === 'exclusions');
  const excluded = new Set(boundary ? partsOf(splitLaunchField(draft, boundary, review).confirmed).map(norm) : []);
  const out: LaterEntry[] = [];
  const seen = new Set<string>();
  // A later item the person reworded is listed once, under their wording, from the checklist below.
  const reworded = new Set(draft.checklist.filter((c) => c.edited && norm(c.original) !== norm(c.text)).map((c) => norm(c.original)));
  for (const b of review?.brief ?? []) {
    for (const l of b.later ?? []) {
      const n = norm(l.value);
      if (
        !n ||
        movedBackText.has(n) ||
        movedBack.has(`${b.key}|${n}`) ||
        removed.has(`${b.key}|${n}`) ||
        removedText.has(n) ||
        excluded.has(n) ||
        reworded.has(n)
      ) continue;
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
    if (!n || excluded.has(n) || seen.has(`${key}|${n}`)) continue;
    seen.add(`${key}|${n}`);
    out.push({ key, value: c.text.trim(), findingIds: [...(byId.get(c.id)?.findingIds ?? [])] });
  }
  return out;
}

const exclusionText = (s: string) => s.replace(/^Not included:\s*/i, '').trim();
const partsOf = (s?: string | null) => (s ?? '').split(/;\s*/).map(p => p.trim()).filter(Boolean);
const keyFor = (kind: ChecklistKind) => kind === 'exclusion' ? 'exclusions' : KEY_OF_KIND[kind];

/**
 * Single shared Launch-scope value for a DraftField across Brief, Exports, SPEC.md, Print, and What Changed.
 * - Subtracts whole items moved to Later (`phase: 'later'`, matching exact semicolon items, never substrings).
 * - Subtracts items explicitly removed via `removeChecklistItem`.
 * - Preserves edits and `customWording`.
 * - Adds promoted and manually added checklist items once.
 * - Excludes non-committing placeholders ("Not sure", "TBD", etc.).
 */
export function launchFieldValue(draft: Draft, field: DraftField, _review?: Review): string {
  const raw = field.value?.trim() ?? '';
  if (NON_COMMITTING_ANSWER_RE.test(raw)) return '';
  if (field.key !== 'exclusions' && !Object.values(KEY_OF_KIND).includes(field.key)) {
    return raw;
  }
  const ofKey = draft.checklist.filter((c) => !c.open && keyFor(c.kind) === field.key);
  const boundary = field.key !== 'exclusions' && draft.fields.find(f => f.key === 'exclusions');
  const excluded = new Set(boundary ? partsOf(splitLaunchField(draft, boundary).confirmed).map(norm) : []);
  const movedLaterSet = new Set<string>();
  const removedSet = new Set<string>();
  for (const r of draft.removedChecklist ?? []) {
    if (keyFor(r.kind) !== field.key) continue;
    const rt = exclusionText(r.text);
    const ro = exclusionText(r.original);
    if (rt) removedSet.add(norm(rt));
    if (ro) removedSet.add(norm(ro));
  }
  const editedMap = new Map<string, string>();
  const promoted: string[] = [];
  for (const c of ofKey) {
    const t = exclusionText(c.text);
    const o = exclusionText(c.original);
    if (scopeOf(c) === 'later') {
      if (t) movedLaterSet.add(norm(t));
      if (o) movedLaterSet.add(norm(o));
    } else {
      if (c.edited && o && norm(o) !== norm(t)) editedMap.set(norm(o), t);
      if ((c.movedByPerson || c.added) && t) promoted.push(t);
    }
  }
  const parts = partsOf(raw);
  const kept: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const pNorm = norm(part);
    if (movedLaterSet.has(pNorm) || removedSet.has(pNorm)) continue;
    const mapped = editedMap.get(pNorm) ?? part;
    const mNorm = norm(mapped);
    if (!mNorm || removedSet.has(mNorm) || excluded.has(mNorm) || seen.has(mNorm)) continue;
    seen.add(mNorm);
    kept.push(mapped);
  }
  for (const p of promoted) {
    const pNorm = norm(p);
    if (movedLaterSet.has(pNorm) || excluded.has(pNorm) || seen.has(pNorm)) continue;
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
  const aiPartsRaw = partsOf(field.reviewAnswer);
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
    if (decision && decision.label !== 'confirmed') {
      return draft.checklist.some(c => (c.movedByPerson || c.added) && keyFor(c.kind) === field.key && scopeOf(c) === 'launch'
        && partsOf(confirmed).some(value => norm(value) === norm(c.text)));
    }
  }
  return true;
}

/** Count of settled Launch decisions (0..12) shared identically across screens and exports. */
export function settledLaunchCount(draft: Draft, review?: Review): number {
  return draft.fields.filter((f) => isSettledLaunchField(draft, f, review)).length;
}

/** Open checklist placeholders (`check-open-*`) whose underlying launch decision is still unsettled. */
export function openChecklistItems(draft: Draft, review?: Review): DraftChecklistItem[] {
  return draft.checklist.filter((c) => {
    if (!c.open || !c.text.trim()) return false;
    if (c.id.startsWith('check-open-')) {
      const key = c.id.slice('check-open-'.length) as DecisionKey;
      const field = draft.fields.find((f) => f.key === key);
      if (field) {
        const userSettled = Boolean(
          field.edited ||
          field.answeredInReview ||
          field.customWording ||
          draft.checklist.some((x) => !x.open && (x.movedByPerson || x.added) && keyFor(x.kind) === key && scopeOf(x) === 'launch'),
        );
        if ((review || userSettled) && isSettledLaunchField(draft, field, review)) {
          return false;
        }
      }
    }
    return true;
  });
}

/** Project only shareable scope. Keep the raw evidence, edits, progress and Later rows on the draft.
 * Never copy the whole brief into a link: private budget, dates and notes are not deliverables. */
export function projectScope(draft: Draft, review?: Review) {
  const fields = draft.fields.map(field => ({
    field, ...splitLaunchField(draft, field, review), settled: isSettledLaunchField(draft, field, review),
  }));
  const settledDecisions = fields.filter(f => f.settled).map(f => f.field.key);
  const openDecisions = fields.filter(f => !f.settled).map(f => f.field.key);
  const exclusions = new Set(partsOf(fields.find(f => f.field.key === 'exclusions')?.confirmed).map(norm));
  const launch: DraftChecklistItem[] = [];
  const excluded: DraftChecklistItem[] = [];
  const projected = new Map<DecisionKey, DraftChecklistItem[]>();
  const usedIds = new Set(draft.checklist.map((c) => c.id));
  for (const { field, confirmed } of fields) {
    if (!field.edited && !field.answeredInReview && !field.customWording) continue;
    const kind = field.key === 'exclusions' ? 'exclusion'
      : (Object.keys(KEY_OF_KIND) as ChecklistKind[]).find(k => KEY_OF_KIND[k] === field.key);
    if (!kind) continue;
    const rows = draft.checklist.filter(c => !c.open && !c.added && c.kind === kind && scopeOf(c) === 'launch');
    const addedNorms = new Set(
      draft.checklist.filter(c => c.added && !c.open && c.kind === kind && scopeOf(c) === 'launch').map(c => norm(exclusionText(c.text))),
    );
    const values = partsOf(confirmed).filter(value => {
      if (kind === 'exclusion' && /^nothing(?: is)? (?:ruled out|excluded)\b/i.test(value)) return false;
      // Added checklist rows are appended once at the end; avoid duplicating them as synthetic field-* rows.
      if (addedNorms.has(norm(value))) return false;
      return true;
    });
    projected.set(field.key, values.map((value) => {
      const row = rows.find(c => norm(exclusionText(c.text)) === norm(value));
      if (row) return row;
      // Only persisted when the person interacts with this checklist row.
      let idx = 0;
      let nextId = 'field-' + field.key + '-' + idx;
      while (usedIds.has(nextId)) {
        idx++;
        nextId = 'field-' + field.key + '-' + idx;
      }
      usedIds.add(nextId);
      const text = kind === 'exclusion' ? 'Not included: ' + value : value;
      return { id: nextId, kind, text, original: text, open: false, done: false, edited: false, added: false };
    }));
  }
  const append = (c: DraftChecklistItem) => {
    if (!c.text.trim()) return;
    if (c.kind === 'exclusion') {
      if (exclusionText(c.text)) excluded.push(c);
    } else if (!SIDE_KINDS.has(c.kind) && !exclusions.has(norm(c.text))) launch.push(c);
  };
  const flush = (key: DecisionKey) => {
    projected.get(key)?.forEach(append);
    projected.set(key, []);
  };
  for (const c of draft.checklist) {
    if (c.open || scopeOf(c) === 'later' || c.added) continue;
    const key = keyFor(c.kind);
    if (key && projected.has(key)) flush(key);
    else append(c);
  }
  for (const key of projected.keys()) flush(key);
  draft.checklist.filter(c => c.added && !c.open && scopeOf(c) === 'launch').forEach(append);
  return {
    launch, exclusions: excluded, fields, later: laterEntries(draft, review), openDecisions, settledDecisions,
    assumptions: fields.filter(f => f.assumed), readiness: Math.round(settledDecisions.length / 12 * 100),
  };
}
