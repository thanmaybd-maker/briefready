/**
 * Safety-bounded merger between a fresh Stage 0 deterministic `Review` and the
 * 3-stage on-device neural bundle (`src/ai/`).
 *
 * Non-negotiable safety rules:
 *   1. The AI layer NEVER creates a `confirmed` finding.
 *   2. Demote only: ONLY high-confidence `tentative` demotions (>= 0.94) that clear
 *      `neutral` may push a Stage 0 Confirmed finding to Unclear.
 *   3. Every AI span is exact: `request.slice(start, end) === text`, or dropped.
 *   4. Rules beat AI on context, tentative, and exclusion clauses.
 *   5. Stage 3 QA is restricted to `budget` and `deadline` with >= 2 words or numeric/currency token.
 *   6. AI questions (including unassigned abstained clarifications) always rank below rules
 *      P0 and rules Unclear questions in the 7-question cap.
 *   7. Must start from a fresh Stage 0 review (never re-merged on an AI review).
 */
import { buildReview } from '../engine/build';
import { DEPENDENCIES } from '../engine/dependencies';
import { aiEvidenceVerdict } from '../engine/policy';
import { META } from '../engine/lexicon';
import type { ClauseContext, ClauseReading, ClientQuestion, DecisionKey, Finding, Review, SourceSpan } from '../engine/types';
import { isBillingTermsClause, isNonProjectMoneyClause, routeIncompatibility } from './stage1-router';
import {
  clearsNeutral,
  conflictPairBlockReason,
  findUncoveredQualifier,
  isAlreadySettledDeliverableClause,
  isDescriptiveBackgroundClause,
  isExclusionReasonClause,
  isNonActionableForRescue,
  isReferentRetraction,
  passesCalibratedThreeWay,
  RETRACTION_RE,
  sharesContentTopic,
} from './stage2-nli';
import { isValidQaSpanText } from './stage3-qa';
import type { MergeTraceEntry, NeuralBundle, NeuralConfig } from './types';
import { DEFAULT_NEURAL_CONFIG } from './types';

const MAX_QUESTIONS = 7;
const ALLOWED_QA_DECISIONS = new Set<DecisionKey>(['budget', 'deadline']);
const PUNCT_ONLY_RE = /^[\s.,;:!?'"()[\]{}\-–—/\\]+$/;
const STOPWORD_ONLY_RE = /^(?:a|an|the|this|that|it|they|we|i|you|yes|no|not|none|n\/a|na|tbd|soon|later|maybe)$/i;

export const AI_CONFIRM_REASON = 'Found by on-device AI, please confirm.';

/** The decision a close-call rescue is filed under: the router's best safe pick, never Exclusions. */
export function fileUnder(decision: DecisionKey, candidates: DecisionKey[] = []): DecisionKey {
  if (decision !== 'exclusions') return decision;
  return candidates.find((d) => d !== 'exclusions') ?? 'features';
}

/** "Filed under Features — check": the wording for a close call, naming the runner-up when there is one. */
export function filedUnderReason(filed: DecisionKey, candidates: DecisionKey[] = []): string {
  const other = candidates.find((d) => d !== filed && d !== 'exclusions');
  return `Filed under ${META[filed].title} — check. Found by on-device AI${other ? `; it may belong under ${META[other].title}` : ''}.`;
}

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

function contextForSpan(span: SourceSpan, contexts?: ClauseContext[]): ClauseContext | undefined {
  if (!contexts?.length) return undefined;
  return contexts.find((c) => span.start < c.rawSpan.end && c.rawSpan.start < span.end);
}

function isProtectedRuleClause(span: SourceSpan, clauses?: ClauseReading[]): boolean {
  const c = enclosingClause(span, clauses);
  return c?.role === 'context' || c?.role === 'tentative' || c?.role === 'exclusion';
}

function isContextOrTentativeClause(span: SourceSpan, clauses?: ClauseReading[]): boolean {
  const c = enclosingClause(span, clauses);
  return c?.role === 'context' || c?.role === 'tentative';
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
      f.spans.some((s) => s.doc === span.doc && spansOverlap(s, span)),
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
      if (s.doc !== span.doc) continue;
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
 * Mirrors `build.ts` decisionStatus eligibility (including `abstainedCategory` and soft vague
 * deadline/budget findings) to check whether removing `excludeId` from `decision` would promote
 * that decision to `confirmed`.
 */
function wouldDecisionBeConfirmedWithout(decision: DecisionKey, excludeId: string, findings: Finding[]): boolean {
  const mine = findings.filter(
    (f) =>
      f.id !== excludeId &&
      f.decision === decision &&
      !f.dismissed &&
      !f.supersededBy &&
      f.kind !== 'missing' &&
      !((f.abstainedCategory || f.tentativeFiling) && !f.userConfirmed),
  );
  const effective = (f: Finding): 'confirmed' | 'unclear' | null =>
    f.userConfirmed ? 'confirmed' : f.label === 'confirmed' ? 'confirmed' : f.label === 'unclear' ? 'unclear' : null;
  const hasConfirmedItem = mine.some((f) => f.kind === 'item' && effective(f) === 'confirmed');
  const isSoft = (f: Finding): boolean =>
    f.kind === 'vague' && (f.decision === 'deadline' || f.decision === 'budget') && hasConfirmedItem;
  if (mine.some((f) => effective(f) === 'unclear' && !isSoft(f))) return false;
  return mine.some((f) => effective(f) === 'confirmed');
}

/**
 * Rank AI-only questions (including unassigned abstained clarifications) strictly
 * below Rules P0 and Rules Unclear findings, and above generic P1/P2 Missing prompts,
 * before capping at 7 questions.
 */
function rankQuestionsRulesFirst(baseReview: Review, merged: Review): ClientQuestion[] {
  const baseByDecision = new Map(baseReview.decisions.map((d) => [d.key, d]));
  const baseQByDecision = new Map(
    baseReview.questions.filter((q) => !q.id.startsWith('q-unassigned-')).map((q) => [q.decision, q]),
  );
  const mergedQByDecision = new Map(
    merged.questions.filter((q) => !q.id.startsWith('q-unassigned-')).map((q) => [q.decision, q]),
  );

  const candidateKeys = new Set<DecisionKey>();
  for (const q of baseReview.questions) {
    if (!q.id.startsWith('q-unassigned-')) candidateKeys.add(q.decision);
  }
  for (const q of merged.questions) {
    if (!q.id.startsWith('q-unassigned-')) candidateKeys.add(q.decision);
  }

  const scored: { rank: number; order: number; q: ClientQuestion }[] = [];

  for (const key of candidateKeys) {
    const baseDec = baseByDecision.get(key);
    const mergedDec = merged.decisions.find((d) => d.key === key);
    if (!baseDec || !mergedDec || mergedDec.label === 'confirmed') continue;

    const baseQ = baseQByDecision.get(key);
    const mergedQ = mergedQByDecision.get(key);
    const meta = META[key];

    if (baseDec.tier === 'P0' && baseDec.label !== 'confirmed') {
      const chosen = baseDec.label === 'unclear' && baseQ ? baseQ : (mergedQ ?? baseQ);
      if (chosen) scored.push({ rank: 0, order: meta.order, q: chosen });
      continue;
    }

    if (baseDec.label === 'unclear' && baseQ) {
      scored.push({ rank: 1, order: meta.order, q: baseQ });
      continue;
    }

    const hasAiUnclear = merged.findings.some(
      (f) => f.decision === key && f.source === 'ai' && f.label === 'unclear' && !f.dismissed && !f.abstainedCategory && !f.tentativeFiling,
    );
    if (hasAiUnclear && mergedQ) {
      scored.push({ rank: 2, order: meta.order, q: mergedQ });
      continue;
    }

    const fallback = baseQ ?? mergedQ;
    if (fallback) scored.push({ rank: 3, order: meta.order, q: fallback });
  }

  // Unassigned abstained clarifications (rules or AI): rank below Rules P0 & Rules Unclear,
  // above generic P1/P2 Missing prompts.
  const unassignedQs = merged.questions.filter((q) => q.id.startsWith('q-unassigned-'));
  for (let i = 0; i < unassignedQs.length; i++) {
    const q = unassignedQs[i]!;
    const findingId = q.id.slice('q-unassigned-'.length);
    const finding = merged.findings.find((f) => f.id === findingId);
    const rank = finding?.source === 'ai' ? 2 : 1;
    scored.push({ rank, order: 100 + i, q });
  }

  scored.sort((a, b) => a.rank - b.rank || a.order - b.order);
  return scored.slice(0, MAX_QUESTIONS).map((item) => item.q);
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
 * Pure additive merge returning both the safety-verified `Review` and an in-memory
 * `trace` of accepted and rejected AI proposals for opt-in diagnostics.
 */
export function mergeNeuralIntoReviewWithTrace(
  baseReview: Review,
  bundle: NeuralBundle,
  config: Partial<NeuralConfig> = {},
): { review: Review; trace: MergeTraceEntry[] } {
  if (baseReview.findings.some((f) => f.source === 'ai')) {
    throw new Error(
      'mergeNeuralIntoReview must start from a fresh Stage 0 rules review (received findings with source="ai").',
    );
  }

  const trace: MergeTraceEntry[] = [];
  if (baseReview.isEmpty) return { review: baseReview, trace };

  const cfg: NeuralConfig = { ...DEFAULT_NEURAL_CONFIG, ...config };
  const request = baseReview.request;

  const live: Finding[] = baseReview.findings
    .filter((f) => f.kind !== 'missing')
    .map((f) => ({ ...f, spans: f.spans.map((s) => ({ ...s })) }));

  const baseDecisionLabel = new Map(baseReview.decisions.map((d) => [d.key, d.label]));

  // 1. Tentative downward demotions ONLY (>= 0.94 and clearing neutral in 3-way NLI).
  const demotionById = new Map<string, (typeof bundle.demotions)[number]>();
  for (const d of bundle.demotions) {
    if (d.suggestedRole !== 'tentative') {
      trace.push({ stage: 'demotion', findingId: d.findingId, accepted: false, reason: 'non_tentative_disabled' });
      continue;
    }
    if (d.threeWay && !clearsNeutral(d.threeWay)) {
      trace.push({ stage: 'demotion', findingId: d.findingId, accepted: false, reason: 'neutral_dominant' });
      continue;
    }
    if (d.score < cfg.nliDemoteThreshold) {
      trace.push({ stage: 'demotion', findingId: d.findingId, accepted: false, reason: 'below_threshold' });
      continue;
    }
    const prev = demotionById.get(d.findingId);
    if (!prev || d.score > prev.score) demotionById.set(d.findingId, d);
  }

  for (let i = 0; i < live.length; i++) {
    const f = live[i]!;
    const demotion = demotionById.get(f.id);
    if (!demotion) continue;
    if (
      f.label !== 'confirmed' ||
      f.userConfirmed ||
      f.dismissed ||
      f.kind === 'exclusion' ||
      !f.spans.some((s) => s.doc === 'request') ||
      !f.spans.every((s) => s.doc === 'request')
    ) {
      trace.push({ stage: 'demotion', findingId: f.id, accepted: false, reason: 'target_not_demotable' });
      continue;
    }

    live[i] = {
      ...f,
      kind: 'hedge',
      label: 'unclear',
      reason: 'Found by on-device AI, please confirm: wording looks tentative rather than a firm decision.',
      source: 'ai',
    };
    trace.push({ stage: 'demotion', findingId: f.id, spanText: f.spans[0]?.text, accepted: true });
  }

  // 2. Retraction & validated referent-aware conflicts.
  let conflictIdx = 0;
  for (const c of bundle.conflicts) {
    if (!isValidSpan(request, c.spanA) || !isValidSpan(request, c.spanB)) {
      trace.push({ stage: 'conflict', spanText: c.spanB.text, accepted: false, reason: 'invalid_span' });
      continue;
    }
    if (spansOverlap(c.spanA, c.spanB)) {
      trace.push({ stage: 'conflict', spanText: c.spanB.text, accepted: false, reason: 'overlapping_spans' });
      continue;
    }
    if (isInsideSpeakerPrefix(c.spanA, baseReview.speakers) || isInsideSpeakerPrefix(c.spanB, baseReview.speakers)) {
      trace.push({ stage: 'conflict', spanText: c.spanB.text, accepted: false, reason: 'inside_speaker_prefix' });
      continue;
    }

    const [first, second] = c.spanA.start <= c.spanB.start ? [c.spanA, c.spanB] : [c.spanB, c.spanA];
    const blockReason = conflictPairBlockReason(first.text, second.text);
    if (blockReason) {
      trace.push({ stage: 'conflict', spanText: second.text, accepted: false, reason: blockReason });
      continue;
    }

    if (hasConflictForPair(live, first, second)) {
      trace.push({ stage: 'conflict', spanText: second.text, accepted: false, reason: 'already_flagged' });
      continue;
    }

    if (c.pairing === 'referent') {
      if (isInsideContextClause(first, baseReview.clauses)) {
        trace.push({ stage: 'conflict', spanText: second.text, accepted: false, reason: 'antecedent_is_context' });
        continue;
      }
      const ctxB = contextForSpan(second, baseReview.clauseContexts);
      const validReferent = isReferentRetraction(ctxB, first) && (c.entailment ?? 0) < 0.5 && c.score >= 0.35;
      if (!validReferent) {
        trace.push({ stage: 'conflict', spanText: second.text, accepted: false, reason: 'referent_not_validated' });
        continue;
      }
    } else {
      if (c.score < cfg.nliConflictThreshold) {
        trace.push({ stage: 'conflict', spanText: second.text, accepted: false, reason: 'below_threshold' });
        continue;
      }
      if (isInsideContextClause(first, baseReview.clauses) || isInsideContextClause(second, baseReview.clauses)) {
        trace.push({ stage: 'conflict', spanText: second.text, accepted: false, reason: 'inside_context_clause' });
        continue;
      }
      if (!cfg.enableGeneralConflicts) {
        const isRetraction = RETRACTION_RE.test(second.text) && !RETRACTION_RE.test(first.text);
        if (!isRetraction || !sharesContentTopic(first.text, second.text)) {
          trace.push({ stage: 'conflict', spanText: second.text, accepted: false, reason: 'not_topic_retraction' });
          continue;
        }
      }
    }

    conflictIdx += 1;
    live.push({
      id: `ai-conflict-${c.decision}-${conflictIdx}`,
      decision: c.decision,
      kind: 'conflict',
      label: 'unclear',
      value: c.summary || `${META[c.decision].title} conflict`,
      spans: [first, second],
      reason: 'Found by on-device AI, please confirm: a later message appears to retract this.',
      source: 'ai',
    });
    trace.push({ stage: 'conflict', spanText: second.text, accepted: true });
  }

  // 2b. Round 3 implied conflicts from the dependency NLI check: one Unclear tension quoting both clauses.
  let depIdx = 0;
  for (const d of bundle.dependencies ?? []) {
    const rule = DEPENDENCIES.find((r) => r.id === d.rule);
    if (!rule) {
      trace.push({ stage: 'dependency', spanText: d.out.text, accepted: false, reason: 'unknown_rule' });
      continue;
    }
    if (!isValidSpan(request, d.want) || !isValidSpan(request, d.out) || spansOverlap(d.want, d.out)) {
      trace.push({ stage: 'dependency', spanText: d.out.text, accepted: false, reason: 'invalid_span' });
      continue;
    }
    if (isInsideSpeakerPrefix(d.want, baseReview.speakers) || isInsideSpeakerPrefix(d.out, baseReview.speakers)) {
      trace.push({ stage: 'dependency', spanText: d.out.text, accepted: false, reason: 'inside_speaker_prefix' });
      continue;
    }
    const spanBadRole = (sp: { start: number; end: number }) =>
      (baseReview.clauses ?? []).some((cl) => cl.start < sp.end && sp.start < cl.end && (cl.role === 'context' || cl.role === 'question' || cl.role === 'tentative'));
    if (spanBadRole(d.want) || spanBadRole(d.out)) {
      trace.push({ stage: 'dependency', spanText: d.out.text, accepted: false, reason: 'excluded_clause_role' });
      continue;
    }
    const flagged = live.some((f) => !f.dismissed && (f.kind === 'conflict' || f.kind === 'tension') && (f.dependency === d.rule
      || (f.spans.some((s) => spansOverlap(s, d.want)) && f.spans.some((s) => spansOverlap(s, d.out)))));
    if (flagged) {
      trace.push({ stage: 'dependency', spanText: d.out.text, accepted: false, reason: 'already_flagged' });
      continue;
    }
    depIdx += 1;
    live.push({
      id: `ai-tension-${rule.decision}-${depIdx}`,
      decision: rule.decision,
      kind: 'tension',
      label: 'unclear',
      value: rule.title,
      spans: [d.want, d.out],
      reason: `Found by on-device AI, please confirm: this needs ${rule.needs}, but another part of the request seems to rule that out.`,
      source: 'ai',
      dependency: rule.id,
      relation: { subject: rule.title, polarity: 'unclear', phase: 'current', ambiguous: true },
    });
    trace.push({ stage: 'dependency', spanText: d.out.text, accepted: true });
  }

  // 3. Stage 2 NLI missed exclusions — reject neutral-dominant and reason/justification clauses.
  const prevExclIndices = new Set<number>();
  (baseReview.clauses ?? []).forEach((cl, idx) => {
    if (cl.role === 'exclusion') prevExclIndices.add(idx);
  });

  let exIdx = 0;
  for (const ex of bundle.exclusions) {
    if (ex.threeWay && !passesCalibratedThreeWay(ex.threeWay, 'exclusion')) {
      trace.push({ stage: 'exclusion', clauseIndex: ex.clauseIndex, spanText: ex.span.text, accepted: false, reason: 'neutral_dominant' });
      continue;
    }
    if (ex.score < cfg.nliExclusionThreshold) {
      trace.push({ stage: 'exclusion', clauseIndex: ex.clauseIndex, spanText: ex.span.text, accepted: false, reason: 'below_threshold' });
      continue;
    }
    if (!isValidSpan(request, ex.span)) {
      trace.push({ stage: 'exclusion', clauseIndex: ex.clauseIndex, spanText: ex.span.text, accepted: false, reason: 'invalid_span' });
      continue;
    }
    if (isContextOrTentativeClause(ex.span, baseReview.clauses)) {
      trace.push({ stage: 'exclusion', clauseIndex: ex.clauseIndex, spanText: ex.span.text, accepted: false, reason: 'protected_clause' });
      continue;
    }
    {
      const verdict = aiEvidenceVerdict(baseReview, ex.span.start, ex.span.end, 'exclusions');
      if (verdict !== 'ok') {
        trace.push({ stage: 'exclusion', clauseIndex: ex.clauseIndex, spanText: ex.span.text, accepted: false, reason: `policy_${verdict}` });
        continue;
      }
    }
    if (isInsideSpeakerPrefix(ex.span, baseReview.speakers)) {
      trace.push({ stage: 'exclusion', clauseIndex: ex.clauseIndex, spanText: ex.span.text, accepted: false, reason: 'inside_speaker_prefix' });
      continue;
    }
    if (coveredFraction(ex.span, live, (f) => f.kind === 'exclusion') >= 0.48) {
      trace.push({ stage: 'exclusion', clauseIndex: ex.clauseIndex, spanText: ex.span.text, accepted: false, reason: 'already_covered' });
      continue;
    }
    const prevWasExcl = ex.clauseIndex > 0 && prevExclIndices.has(ex.clauseIndex - 1);
    if (isExclusionReasonClause(ex.span.text, prevWasExcl)) {
      trace.push({ stage: 'exclusion', clauseIndex: ex.clauseIndex, spanText: ex.span.text, accepted: false, reason: 'exclusion_reason_clause' });
      continue;
    }

    prevExclIndices.add(ex.clauseIndex);
    exIdx += 1;
    live.push({
      id: `ai-exclusion-${exIdx}`,
      decision: 'exclusions',
      kind: 'exclusion',
      label: 'unclear',
      value: ex.span.text.trim(),
      spans: [ex.span],
      reason: AI_CONFIRM_REASON,
      source: 'ai',
      isExclusion: true,
    });
    trace.push({ stage: 'exclusion', clauseIndex: ex.clauseIndex, spanText: ex.span.text, accepted: true });
  }

  // 4. Stage 3 QA restricted strictly to missing `budget` & `deadline`, always label: 'unclear'.
  let qaIdx = 0;
  for (const ex of bundle.extractions) {
    if (!ALLOWED_QA_DECISIONS.has(ex.decision)) {
      trace.push({ stage: 'qa', spanText: ex.span.text, accepted: false, reason: 'disallowed_decision' });
      continue;
    }
    if (ex.nullMargin < cfg.qaMinNullMargin || ex.score < cfg.qaMinScore) {
      trace.push({ stage: 'qa', spanText: ex.span.text, accepted: false, reason: 'below_threshold' });
      continue;
    }
    if (baseDecisionLabel.get(ex.decision) !== 'missing') {
      trace.push({ stage: 'qa', spanText: ex.span.text, accepted: false, reason: 'decision_not_missing' });
      continue;
    }
    if (!isValidSpan(request, ex.span)) {
      trace.push({ stage: 'qa', spanText: ex.span.text, accepted: false, reason: 'invalid_span' });
      continue;
    }
    const trimmed = ex.span.text.trim();
    if (trimmed.length > cfg.qaMaxSpanChars || !isValidQaSpanText(trimmed) || STOPWORD_ONLY_RE.test(trimmed)) {
      trace.push({ stage: 'qa', spanText: ex.span.text, accepted: false, reason: 'invalid_span_text' });
      continue;
    }
    if (isProtectedRuleClause(ex.span, baseReview.clauses) || isInsideSpeakerPrefix(ex.span, baseReview.speakers)) {
      trace.push({ stage: 'qa', spanText: ex.span.text, accepted: false, reason: 'protected_clause' });
      continue;
    }
    if (aiEvidenceVerdict(baseReview, ex.span.start, ex.span.end, ex.decision) !== 'ok') {
      trace.push({ stage: 'qa', spanText: ex.span.text, accepted: false, reason: 'policy_clause_role' });
      continue;
    }
    if (hasFindingCoveringSpan(live, ex.decision, ex.span)) {
      trace.push({ stage: 'qa', spanText: ex.span.text, accepted: false, reason: 'already_covered' });
      continue;
    }

    qaIdx += 1;
    live.push({
      id: `ai-qa-${ex.decision}-${qaIdx}`,
      decision: ex.decision,
      kind: 'item',
      label: 'unclear',
      value: trimmed,
      spans: [ex.span],
      reason: AI_CONFIRM_REASON,
      source: 'ai',
    });
    trace.push({ stage: 'qa', spanText: ex.span.text, accepted: true });
  }

  // 5. Rescues — reject neutral-dominant, billing terms, non-project money, and non-actionable chatter.
  let rescueIdx = 0;
  for (const r of bundle.rescues) {
    const ctx = contextForSpan(r.span, baseReview.clauseContexts);
    if (r.requirement3Way && !passesCalibratedThreeWay(r.requirement3Way, 'rescue')) {
      trace.push({ stage: 'rescue', clauseIndex: r.clauseIndex, spanText: r.span.text, accepted: false, reason: 'neutral_dominant' });
      continue;
    }
    if (isBillingTermsClause(r.span.text, ctx?.fieldLabel)) {
      trace.push({ stage: 'rescue', clauseIndex: r.clauseIndex, spanText: r.span.text, accepted: false, reason: 'billing_terms' });
      continue;
    }
    if (r.decision === 'budget' && isNonProjectMoneyClause(r.span.text, ctx?.fieldLabel)) {
      trace.push({ stage: 'rescue', clauseIndex: r.clauseIndex, spanText: r.span.text, accepted: false, reason: 'non_project_money' });
      continue;
    }
    const strongReq = r.requirementScore >= cfg.nliRequirementThreshold && r.contextScore <= cfg.nliMaxContextForRescue;
    const cleanZeroContextReq = r.requirementScore >= 0.42 && r.contextScore <= 0.15;
    if (!strongReq && !cleanZeroContextReq) {
      trace.push({ stage: 'rescue', clauseIndex: r.clauseIndex, spanText: r.span.text, accepted: false, reason: 'below_threshold' });
      continue;
    }
    if (!isValidSpan(request, r.span)) {
      trace.push({ stage: 'rescue', clauseIndex: r.clauseIndex, spanText: r.span.text, accepted: false, reason: 'invalid_span' });
      continue;
    }
    const hasUncoveredQualifier = Boolean(r.qualifierRecovered) && findUncoveredQualifier(r.span, live) !== null;
    if (!hasUncoveredQualifier && (isNonActionableForRescue(r.span.text, r.clauseIndex) || isDescriptiveBackgroundClause(r.span.text) || isAlreadySettledDeliverableClause(r.span, live))) {
      trace.push({ stage: 'rescue', clauseIndex: r.clauseIndex, spanText: r.span.text, accepted: false, reason: 'non_actionable' });
      continue;
    }
    if (isProtectedRuleClause(r.span, baseReview.clauses)) {
      trace.push({ stage: 'rescue', clauseIndex: r.clauseIndex, spanText: r.span.text, accepted: false, reason: 'protected_clause' });
      continue;
    }
    {
      const verdict = aiEvidenceVerdict(baseReview, r.span.start, r.span.end, r.decision);
      if (verdict !== 'ok') {
        trace.push({ stage: 'rescue', clauseIndex: r.clauseIndex, spanText: r.span.text, accepted: false, reason: `policy_${verdict}` });
        continue;
      }
    }
    if (isInsideSpeakerPrefix(r.span, baseReview.speakers)) {
      trace.push({ stage: 'rescue', clauseIndex: r.clauseIndex, spanText: r.span.text, accepted: false, reason: 'inside_speaker_prefix' });
      continue;
    }
    if (!hasUncoveredQualifier && coveredFraction(r.span, live) >= 0.40) {
      trace.push({ stage: 'rescue', clauseIndex: r.clauseIndex, spanText: r.span.text, accepted: false, reason: 'already_covered' });
      continue;
    }
    if (live.some((f) => f.kind === 'review' && f.spans.some((s) => spansOverlap(s, r.span)))) {
      trace.push({ stage: 'rescue', clauseIndex: r.clauseIndex, spanText: r.span.text, accepted: false, reason: 'duplicate_review' });
      continue;
    }

    rescueIdx += 1;
    // Round 3: no uncategorised bucket. A close call is filed under its best decision and says so.
    const filed = r.abstainedCategory ? fileUnder(r.decision, r.candidateDecisions) : r.decision;
    live.push({
      id: `ai-rescue-${filed}-${rescueIdx}`,
      decision: filed,
      kind: 'review',
      label: 'unclear',
      value: r.span.text.trim(),
      spans: [r.span],
      reason: r.abstainedCategory ? filedUnderReason(filed, r.candidateDecisions) : AI_CONFIRM_REASON,
      source: 'ai',
      ...(r.abstainedCategory ? { tentativeFiling: true } : {}),
      ...(r.candidateDecisions?.length ? { candidateDecisions: r.candidateDecisions } : {}),
    });
    trace.push({ stage: 'rescue', clauseIndex: r.clauseIndex, spanText: r.span.text, accepted: true });
  }

  // 6. Stage 1 MiniLM semantic re-routing of Stage 0 generic `review` findings onto Missing decisions.
  for (const r of bundle.routes) {
    if (r.abstained || r.score < cfg.routerMinScore || r.margin < cfg.routerMinMargin) continue;
    if (!isValidSpan(request, r.span)) continue;
    if (isProtectedRuleClause(r.span, baseReview.clauses)) continue;
    if (isInsideSpeakerPrefix(r.span, baseReview.speakers)) continue;
    if (aiEvidenceVerdict(baseReview, r.span.start, r.span.end, r.decision) !== 'ok') continue;
    const ctx = contextForSpan(r.span, baseReview.clauseContexts);
    const incompat = routeIncompatibility(r.decision, r.span.text, ctx?.fieldLabel);
    if (incompat) {
      trace.push({ stage: 'route', clauseIndex: r.clauseIndex, spanText: r.span.text, accepted: false, reason: incompat });
      continue;
    }

    const existingReviewIdx = live.findIndex(
      (f) => f.kind === 'review' && f.label === 'unclear' && !f.abstainedCategory && !f.tentativeFiling && f.spans.some((s) => spansOverlap(s, r.span)),
    );
    if (existingReviewIdx >= 0) {
      const existing = live[existingReviewIdx]!;
      const wouldPromoteOldDecision =
        baseDecisionLabel.get(existing.decision) !== 'confirmed' &&
        wouldDecisionBeConfirmedWithout(existing.decision, existing.id, live);
      if (wouldPromoteOldDecision) {
        trace.push({ stage: 'route', clauseIndex: r.clauseIndex, spanText: r.span.text, accepted: false, reason: 'would_promote_decision' });
        continue;
      }
      if (existing.decision !== r.decision && baseDecisionLabel.get(r.decision) === 'missing') {
        live[existingReviewIdx] = {
          ...existing,
          decision: r.decision,
          label: 'unclear',
          reason: AI_CONFIRM_REASON,
          source: 'ai',
        };
        trace.push({ stage: 'route', clauseIndex: r.clauseIndex, spanText: r.span.text, accepted: true });
      }
    }
  }

  // Reply documents stay attached, or quotes from a merged client reply fail grounding (review C3, 11 Dec).
  const built = buildReview(request, live, baseReview.speakers, baseReview.clauses, baseReview.clauseContexts, baseReview.replies);
  const questions = rankQuestionsRulesFirst(baseReview, built);
  // Re-ranking keeps every open point: whatever the client message does not take waits in reserve, once.
  const chosen = new Set(questions.map((q) => q.id));
  const waiting: ClientQuestion[] = [];
  for (const q of [...built.questions, ...(built.laterQuestions ?? [])]) {
    if (!chosen.has(q.id) && !waiting.some((w) => w.id === q.id)) waiting.push(q);
  }
  const { laterQuestions: _unused, ...rest } = built;
  void _unused;
  const merged: Review = { ...rest, questions, ...(waiting.length ? { laterQuestions: waiting } : {}) };
  assertAiSafetyInvariants(baseReview, merged);
  return { review: merged, trace };
}

/**
 * Pure additive merge of a `NeuralBundle` into a FRESH Stage 0 `Review`.
 * Throws immediately if `baseReview` already contains `source === 'ai'` findings.
 */
export function mergeNeuralIntoReview(
  baseReview: Review,
  bundle: NeuralBundle,
  config: Partial<NeuralConfig> = {},
): Review {
  return mergeNeuralIntoReviewWithTrace(baseReview, bundle, config).review;
}
