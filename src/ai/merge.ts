/**
 * Safety-bounded merger between Stage 0 deterministic `Review` and the
 * 3-stage on-device neural bundle (`src/ai/`).
 *
 * Non-negotiable safety rules (coordination/AI_LAYER_PLAN.md):
 *   1. The AI layer NEVER creates a `confirmed` finding. It may only add
 *      `unclear` findings (`source: 'ai'`), add `conflict` findings with two
 *      exact quotes, or demote a Stage 0 `confirmed` finding to `unclear`.
 *   2. Demote only: Stage 2 NLI ("tentative", "context", or "exclusion") can
 *      push a Stage 0 Confirmed finding down to Unclear, never promote one.
 *   3. Every AI span is exact: `request.slice(start, end) === text`, or dropped.
 *   4. Rules beat AI on negations, hedges and context clauses Stage 0 already caught.
 */
import { buildReview } from '../engine/build';
import { META } from '../engine/lexicon';
import type { ClauseReading, DecisionKey, Finding, Review, SourceSpan } from '../engine/types';
import type { NeuralBundle, NeuralConfig } from './types';
import { DEFAULT_NEURAL_CONFIG } from './types';

const PUNCT_ONLY_RE = /^[\s.,;:!?'"()[\]{}\-–—/\\]+$/;
const STOPWORD_ONLY_RE = /^(?:a|an|the|this|that|it|they|we|i|you|yes|no|not|none|n\/a|na|tbd|soon|later|maybe)$/i;

export const AI_CONFIRM_REASON = 'Found by on-device AI, please confirm.';

/** Verify that a span is an exact, non-empty slice of `request`. */
export function isValidSpan(request: string, span: SourceSpan): boolean {
  if (span.doc !== 'request') return false;
  if (!Number.isInteger(span.start) || !Number.isInteger(span.end)) return false;
  if (span.start < 0 || span.end > request.length || span.start >= span.end) return false;
  if (request.slice(span.start, span.end) !== span.text) return false;
  const trimmed = span.text.trim();
  if (!trimmed || PUNCT_ONLY_RE.test(trimmed)) return false;
  return true;
}

function spansOverlap(a: SourceSpan, b: SourceSpan): boolean {
  return a.start < b.end && b.start < a.end;
}

function enclosingClause(span: SourceSpan, clauses?: ClauseReading[]): ClauseReading | undefined {
  if (!clauses?.length) return undefined;
  return clauses.find((c) => span.start < c.end && c.start < span.end);
}

function isProtectedRuleClause(span: SourceSpan, clauses?: ClauseReading[]): boolean {
  const c = enclosingClause(span, clauses);
  return c?.role === 'context' || c?.role === 'tentative' || c?.role === 'exclusion';
}

function isInsideContextClause(span: SourceSpan, clauses?: ClauseReading[]): boolean {
  const c = enclosingClause(span, clauses);
  return c?.role === 'context';
}

function isInsideSpeakerPrefix(span: SourceSpan, speakers: SourceSpan[]): boolean {
  return speakers.some((s) => spansOverlap(span, s));
}

function hasFindingCoveringSpan(findings: Finding[], decision: DecisionKey, span: SourceSpan): boolean {
  return findings.some(
    (f) =>
      f.kind !== 'missing' &&
      !f.dismissed &&
      f.decision === decision &&
      f.spans.some((s) => spansOverlap(s, span)),
  );
}

function coveredFraction(span: SourceSpan, findings: Finding[], filterFn?: (f: Finding) => boolean): number {
  const len = span.end - span.start;
  if (len <= 0) return 1;
  const intervals: [number, number][] = [];
  for (const f of findings) {
    if (f.kind === 'missing' || f.dismissed) continue;
    if (filterFn && !filterFn(f)) continue;
    for (const s of f.spans) {
      const lo = Math.max(span.start, s.start);
      const hi = Math.min(span.end, s.end);
      if (lo < hi) intervals.push([lo, hi]);
    }
  }
  if (intervals.length === 0) return 0;
  intervals.sort((a, b) => a[0] - b[0]);
  let covered = 0;
  let curS = intervals[0]![0];
  let curE = intervals[0]![1];
  for (let i = 1; i < intervals.length; i++) {
    const [s, e] = intervals[i]!;
    if (s <= curE) curE = Math.max(curE, e);
    else {
      covered += curE - curS;
      curS = s;
      curE = e;
    }
  }
  covered += curE - curS;
  return covered / len;
}

function isContextOrTentativeClause(span: SourceSpan, clauses?: ClauseReading[]): boolean {
  const c = enclosingClause(span, clauses);
  return c?.role === 'context' || c?.role === 'tentative';
}

function hasConflictForPair(findings: Finding[], spanA: SourceSpan, spanB: SourceSpan): boolean {
  return findings.some(
    (f) =>
      f.kind === 'conflict' &&
      !f.dismissed &&
      f.spans.length >= 2 &&
      ((spansOverlap(f.spans[0]!, spanA) && spansOverlap(f.spans[1]!, spanB)) ||
        (spansOverlap(f.spans[0]!, spanB) && spansOverlap(f.spans[1]!, spanA))),
  );
}

/**
 * Runtime invariant guard: mathematically proves zero AI-confirmed findings,
 * zero decision promotions, and 100% exact verbatim spans on every AI output.
 */
export function assertAiSafetyInvariants(baseReview: Review, mergedReview: Review): void {
  for (const f of mergedReview.findings) {
    if (f.source === 'ai' && f.label === 'confirmed') {
      throw new Error(`AI safety violation: finding "${f.id}" was marked confirmed by AI.`);
    }
    if (f.source === 'ai' && f.userConfirmed) {
      throw new Error(`AI safety violation: finding "${f.id}" cannot set userConfirmed.`);
    }
    if (f.source === 'ai' && f.kind !== 'missing') {
      if (f.spans.length === 0) {
        throw new Error(`AI safety violation: finding "${f.id}" has no source span.`);
      }
      for (const s of f.spans) {
        if (!isValidSpan(mergedReview.request, s)) {
          throw new Error(`AI safety violation: finding "${f.id}" has ungrounded span "${s.text}".`);
        }
      }
    }
  }

  const baseStatus = new Map(baseReview.decisions.map((d) => [d.key, d.label]));
  for (const d of mergedReview.decisions) {
    if (d.label === 'confirmed' && baseStatus.get(d.key) !== 'confirmed') {
      throw new Error(`AI safety violation: decision "${d.key}" was promoted to confirmed.`);
    }
  }

  if (mergedReview.readiness.confirmed > baseReview.readiness.confirmed) {
    throw new Error(
      `AI safety violation: confirmed readiness rose from ${baseReview.readiness.confirmed} to ${mergedReview.readiness.confirmed}.`,
    );
  }

  if (!mergedReview.grounding.ok) {
    throw new Error('AI safety violation: merged review failed grounding verification.');
  }
}

/**
 * Pure additive merge of a `NeuralBundle` into a Stage 0 `Review`.
 * Re-runs `buildReview` so decisions, brief, checklist, questions, and grounding
 * remain 100% consistent with `src/engine/build.ts`.
 */
export function mergeNeuralIntoReview(
  baseReview: Review,
  bundle: NeuralBundle,
  config: Partial<NeuralConfig> = {},
): Review {
  if (baseReview.isEmpty) return baseReview;

  const cfg: NeuralConfig = { ...DEFAULT_NEURAL_CONFIG, ...config };
  const request = baseReview.request;

  // Clone Stage 0 live findings (never mutate input objects).
  const live: Finding[] = baseReview.findings
    .filter((f) => f.kind !== 'missing')
    .map((f) => ({ ...f, spans: f.spans.map((s) => ({ ...s })) }));

  const baseDecisionLabel = new Map(baseReview.decisions.map((d) => [d.key, d.label]));

  // 1. Stage 2 NLI downward demotions ONLY (Confirmed -> Unclear).
  //    Never promotes anything; never overrides explicit exclusions or user confirmations.
  const demotionById = new Map<string, (typeof bundle.demotions)[number]>();
  for (const d of bundle.demotions) {
    if (d.score < cfg.nliDemoteThreshold) continue;
    const prev = demotionById.get(d.findingId);
    if (!prev || d.score > prev.score) demotionById.set(d.findingId, d);
  }

  for (let i = 0; i < live.length; i++) {
    const f = live[i]!;
    const demotion = demotionById.get(f.id);
    if (!demotion) continue;
    if (f.label !== 'confirmed' || f.userConfirmed || f.dismissed) continue;
    // Safety rule 4: rules beat AI on explicit exclusions the lexicon already caught.
    if (f.kind === 'exclusion') continue;

    const kind: Finding['kind'] =
      demotion.suggestedRole === 'tentative'
        ? 'hedge'
        : demotion.suggestedRole === 'exclusion'
          ? 'exclusion'
          : 'review';

    const roleNote =
      demotion.suggestedRole === 'tentative'
        ? 'Found by on-device AI, please confirm: wording looks tentative rather than a firm decision.'
        : demotion.suggestedRole === 'exclusion'
          ? 'Found by on-device AI, please confirm: wording looks like an exclusion rather than included scope.'
          : 'Found by on-device AI, please confirm: wording looks like background or reference rather than new scope.';

    live[i] = {
      ...f,
      kind,
      label: 'unclear',
      reason: roleNote,
      source: 'ai',
    };
  }

  // 2. Stage 2 NLI semantic conflicts (label: 'unclear', kind: 'conflict', two exact verified spans).
  let conflictIdx = 0;
  for (const c of bundle.conflicts) {
    if (c.score < cfg.nliConflictThreshold) continue;
    if (!isValidSpan(request, c.spanA) || !isValidSpan(request, c.spanB)) continue;
    if (spansOverlap(c.spanA, c.spanB)) continue;
    if (isInsideSpeakerPrefix(c.spanA, baseReview.speakers) || isInsideSpeakerPrefix(c.spanB, baseReview.speakers)) {
      continue;
    }
    if (isInsideContextClause(c.spanA, baseReview.clauses) || isInsideContextClause(c.spanB, baseReview.clauses)) {
      continue;
    }
    if (hasConflictForPair(live, c.spanA, c.spanB)) continue;

    conflictIdx += 1;
    const [first, second] = c.spanA.start <= c.spanB.start ? [c.spanA, c.spanB] : [c.spanB, c.spanA];
    live.push({
      id: `ai-conflict-${c.decision}-${conflictIdx}`,
      decision: c.decision,
      kind: 'conflict',
      label: 'unclear',
      value: c.summary || `${META[c.decision].title} conflict`,
      spans: [first, second],
      reason: 'Found by on-device AI, please confirm: these two statements appear to conflict.',
      source: 'ai',
    });
  }

  // 3. Stage 2 NLI missed exclusions (or under-covered compound exclusions).
  //    Never overrides context/tentative clauses; never creates Confirmed exclusions.
  let exIdx = 0;
  for (const ex of bundle.exclusions) {
    if (ex.score < cfg.nliExclusionThreshold) continue;
    if (!isValidSpan(request, ex.span)) continue;
    if (isContextOrTentativeClause(ex.span, baseReview.clauses)) continue;
    if (isInsideSpeakerPrefix(ex.span, baseReview.speakers)) continue;
    if (coveredFraction(ex.span, live, (f) => f.kind === 'exclusion') >= 0.48) continue;

    exIdx += 1;
    live.push({
      id: `ai-exclusion-${exIdx}`,
      decision: 'exclusions',
      kind: 'exclusion',
      label: 'unclear',
      value: `Possible exclusion: "${ex.span.text.trim()}"`,
      spans: [ex.span],
      reason: AI_CONFIRM_REASON,
      source: 'ai',
      isExclusion: true,
    });
  }

  // 4. Stage 3 SQuAD 2.0 exact-span extractions on Missing slots ONLY (always label: 'unclear').
  let qaIdx = 0;
  for (const ex of bundle.extractions) {
    if (ex.nullMargin < cfg.qaMinNullMargin || ex.score < cfg.qaMinScore) continue;
    if (baseDecisionLabel.get(ex.decision) !== 'missing') continue;
    if (!isValidSpan(request, ex.span)) continue;
    if (ex.span.text.trim().length > cfg.qaMaxSpanChars) continue;
    if (STOPWORD_ONLY_RE.test(ex.span.text.trim())) continue;
    // Safety rule 4: never extract from context, tentative, or exclusion clauses already caught by Stage 0.
    if (isProtectedRuleClause(ex.span, baseReview.clauses)) continue;
    if (isInsideSpeakerPrefix(ex.span, baseReview.speakers)) continue;
    if (hasFindingCoveringSpan(live, ex.decision, ex.span)) continue;

    qaIdx += 1;
    const titleLower = META[ex.decision].title.toLowerCase();
    live.push({
      id: `ai-qa-${ex.decision}-${qaIdx}`,
      decision: ex.decision,
      kind: 'item',
      label: 'unclear',
      value: `Possible ${titleLower}: "${ex.span.text.trim()}"`,
      spans: [ex.span],
      reason: AI_CONFIRM_REASON,
      source: 'ai',
    });
  }

  // 5. Stage 1 + Stage 2 rescued uncovered or heavily under-covered requirements (< 40% covered by Stage 0).
  let rescueIdx = 0;
  for (const r of bundle.rescues) {
    if (r.requirementScore < cfg.nliRequirementThreshold) continue;
    if (r.contextScore > cfg.nliMaxContextForRescue) continue;
    if (!isValidSpan(request, r.span)) continue;
    // Safety rule 4: rules beat AI on context, tentative, and exclusion clauses.
    if (isProtectedRuleClause(r.span, baseReview.clauses)) continue;
    if (isInsideSpeakerPrefix(r.span, baseReview.speakers)) continue;
    if (coveredFraction(r.span, live) >= 0.40) continue;
    if (live.some((f) => f.kind === 'review' && f.spans.some((s) => spansOverlap(s, r.span)))) continue;

    rescueIdx += 1;
    live.push({
      id: `ai-rescue-${r.decision}-${rescueIdx}`,
      decision: r.decision,
      kind: 'review',
      label: 'unclear',
      value: r.span.text.trim(),
      spans: [r.span],
      reason: AI_CONFIRM_REASON,
      source: 'ai',
    });
  }

  // 6. Stage 1 MiniLM semantic re-routing of Stage 0 generic `review` findings onto Missing decisions.
  for (const r of bundle.routes) {
    if (r.score < cfg.routerMinScore || r.margin < cfg.routerMinMargin) continue;
    if (!isValidSpan(request, r.span)) continue;
    if (isProtectedRuleClause(r.span, baseReview.clauses)) continue;
    if (isInsideSpeakerPrefix(r.span, baseReview.speakers)) continue;

    const existingReviewIdx = live.findIndex(
      (f) => f.kind === 'review' && f.label === 'unclear' && f.spans.some((s) => spansOverlap(s, r.span)),
    );
    if (existingReviewIdx >= 0) {
      const existing = live[existingReviewIdx]!;
      if (existing.decision !== r.decision && baseDecisionLabel.get(r.decision) === 'missing') {
        live[existingReviewIdx] = {
          ...existing,
          decision: r.decision,
          label: 'unclear',
          reason: AI_CONFIRM_REASON,
          source: 'ai',
        };
      }
    }
  }

  const merged = buildReview(request, live, baseReview.speakers, baseReview.clauses);
  assertAiSafetyInvariants(baseReview, merged);
  return merged;
}
