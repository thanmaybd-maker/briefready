/**
 * BriefReady On-Device Neural Ensemble contract (`src/ai/`).
 *
 * Owner: Antigravity (Gemini). Consumes `Review` from `src/engine/` without
 * modifying `src/engine/**`.
 *
 * Hard safety invariant (enforced in `merge.ts`):
 * The AI layer NEVER creates a Confirmed finding and NEVER promotes an
 * Unclear or Missing finding to Confirmed. It may only:
 *   1. add Unclear findings backed by exact verbatim spans,
 *   2. add semantic Conflict findings backed by two exact verbatim spans, or
 *   3. demote a Stage 0 Confirmed finding to Unclear.
 */
import type { DecisionKey, SourceSpan } from '../engine/types';

export type NeuralMemoryProfile = 'compact' | 'warm';

export type NeuralStageId = 'router' | 'nli' | 'qa';

export interface NeuralModelIds {
  router: string;
  nli: string;
  qa: string;
}

export const DEFAULT_NEURAL_MODELS: NeuralModelIds = {
  router: 'Xenova/all-MiniLM-L6-v2',
  nli: 'Xenova/nli-deberta-v3-xsmall',
  qa: 'onnx-community/roberta-base-squad2-ONNX',
};

export interface NeuralConfig {
  models: NeuralModelIds;
  /** Minimum cosine similarity for Stage 1 MiniLM to route an unmapped clause. */
  routerMinScore: number;
  /** Minimum margin between top-1 and top-2 decision cosine scores. */
  routerMinMargin: number;
  /** Minimum NLI entailment probability to demote a Confirmed finding as tentative (>= 0.94). */
  nliDemoteThreshold: number;
  /** Minimum NLI entailment probability to flag an unmapped clause as a missed exclusion. */
  nliExclusionThreshold: number;
  /** Minimum NLI entailment probability to rescue an uncovered requirement clause. */
  nliRequirementThreshold: number;
  /** Maximum NLI context probability allowed when rescuing an uncovered clause. */
  nliMaxContextForRescue: number;
  /** Minimum NLI contradiction probability to flag a retraction conflict. */
  nliConflictThreshold: number;
  /** Keep general AI conflicts disabled in Round 2; allow only explicit retractions naming the same topic. */
  enableGeneralConflicts: boolean;
  /** Minimum SQuAD 2.0 (bestSpanLogit - nullLogit) margin to accept a Missing-slot extraction. */
  qaMinNullMargin: number;
  /** Minimum normalized softmax span confidence for Stage 3 QA. */
  qaMinScore: number;
  /** Max answer length in characters for Stage 3 QA extracted spans. */
  qaMaxSpanChars: number;
  /** Execution profile: 'compact' skips Stage 3 on <= 4 GB phones; 'warm' caches models. */
  memoryProfile: NeuralMemoryProfile;
}

export const DEFAULT_NEURAL_CONFIG: NeuralConfig = {
  models: DEFAULT_NEURAL_MODELS,
  routerMinScore: 0.38,
  routerMinMargin: 0.06,
  nliDemoteThreshold: 0.94,
  nliExclusionThreshold: 0.72,
  nliRequirementThreshold: 0.62,
  nliMaxContextForRescue: 0.55,
  nliConflictThreshold: 0.90,
  enableGeneralConflicts: false,
  qaMinNullMargin: 0.25,
  qaMinScore: 0.30,
  qaMaxSpanChars: 120,
  memoryProfile: 'compact',
};

export interface NeuralProgressEvent {
  stage: NeuralStageId | 'idle' | 'done' | 'error';
  modelId?: string;
  status: string;
  /** 0..100 when downloading weights. */
  progress?: number;
  loadedBytes?: number;
  totalBytes?: number;
  /** The model file this percentage belongs to (each model downloads several files). */
  file?: string;
}

/** Full 3-way NLI softmax probabilities retaining `neutral`. */
export interface NliThreeWay {
  entailment: number;
  neutral: number;
  contradiction: number;
}

export type ProposalPair = { premise: string; hypothesis: string };

/** Enforce the same small inference budget on each side of the worker boundary. */
export function validProposalPairs(pairs: ProposalPair[]): boolean {
  if (!Array.isArray(pairs) || !pairs.length || pairs.length > 24) return false;
  const valid = (s: string) => typeof s === 'string' && s.length <= 320 && s.trim().length > 0;
  for (const p of pairs) if (!p || !valid(p.premise) || !valid(p.hypothesis)) return false;
  return true;
}

/** Partial batches and invalid probabilities cannot establish that a proposal is safe. */
export function validProposalScores(scores: NliThreeWay[] | null, expected: number): scores is NliThreeWay[] {
  if (!Array.isArray(scores) || scores.length !== expected) return false;
  for (const row of scores) {
    if (!row) return false;
    const { entailment, neutral, contradiction } = row;
    if (![entailment, neutral, contradiction].every(p => Number.isFinite(p) && p >= 0 && p <= 1)) return false;
    if (Math.abs(entailment + neutral + contradiction - 1) > 0.001) return false;
  }
  return true;
}

export interface NeuralDecisionCandidate {
  decision: DecisionKey;
  score: number;
  label: string;
}

export interface NeuralRouteSuggestion {
  clauseIndex: number;
  clauseText: string;
  span: SourceSpan;
  decision: DecisionKey;
  score: number;
  margin: number;
  anchorLabel: string;
  secondDecision?: DecisionKey;
  secondScore?: number;
  abstained?: boolean;
  abstainReason?: string;
}

export interface NeuralDemotion {
  findingId: string;
  /** Context demotions disabled after Locked Set 3; only 'tentative' is accepted in merge.ts. */
  suggestedRole: 'tentative' | 'context' | 'exclusion';
  score: number;
  hypothesis: string;
  threeWay?: NliThreeWay;
}

export interface NeuralExclusionCandidate {
  clauseIndex: number;
  span: SourceSpan;
  score: number;
  threeWay?: NliThreeWay;
}

export interface NeuralRescueCandidate {
  clauseIndex: number;
  span: SourceSpan;
  decision: DecisionKey;
  requirementScore: number;
  contextScore: number;
  routeScore: number;
  abstainedCategory?: boolean;
  candidateDecisions?: DecisionKey[];
  requirement3Way?: NliThreeWay;
  context3Way?: NliThreeWay;
  qualifierRecovered?: string;
}

export interface NeuralConflictCandidate {
  decision: DecisionKey;
  spanA: SourceSpan;
  spanB: SourceSpan;
  /** Contradiction probability in [0, 1]. */
  score: number;
  /** Short human-readable summary of the conflicting topic. */
  summary: string;
  pairing?: 'retraction' | 'referent' | 'general';
  entailment?: number;
}

/** Round 3: an implied conflict the on-device models found for a dependency rule (src/ai/dependency-nli.ts). */
export interface NeuralDependencyCandidate {
  /** Rule id in src/engine/dependencies.ts. */
  rule: string;
  decision: DecisionKey;
  /** The clause asking for the feature. */
  want: SourceSpan;
  /** The clause ruling out what the feature needs. */
  out: SourceSpan;
  wantEntailment: number;
  /** Contradiction of the needed capability by the ruling-out clause. */
  outContradiction: number;
}

export interface NeuralSpanExtraction {
  decision: DecisionKey;
  span: SourceSpan;
  /** Softmax probability of the chosen span. */
  score: number;
  /** bestSpanLogit - nullLogit (SQuAD 2.0 unanswerable margin). */
  nullMargin: number;
  question: string;
}

export interface NeuralTimingsMs {
  router: number;
  nli: number;
  qa: number;
  total: number;
}

export interface NeuralBundle {
  routes: NeuralRouteSuggestion[];
  demotions: NeuralDemotion[];
  exclusions: NeuralExclusionCandidate[];
  rescues: NeuralRescueCandidate[];
  conflicts: NeuralConflictCandidate[];
  /** Round 3: implied conflicts from the dependency NLI check. Absent in bundles made before 11 Dec. */
  dependencies?: NeuralDependencyCandidate[];
  extractions: NeuralSpanExtraction[];
  timingsMs: NeuralTimingsMs;
  memoryProfile: NeuralMemoryProfile;
}

export interface MergeTraceEntry {
  stage: 'demotion' | 'conflict' | 'dependency' | 'exclusion' | 'qa' | 'rescue' | 'route';
  clauseIndex?: number;
  findingId?: string;
  spanText?: string;
  accepted: boolean;
  reason?: string;
}

export interface NeuralClauseDiagnostic {
  clauseIndex: number;
  rawClause: string;
  modelInput: string;
  speakerName?: string;
  fieldLabel?: string;
  antecedentText?: string;
  top2Decisions: NeuralDecisionCandidate[];
  abstainedCategory?: boolean;
  abstainReason?: string;
  nli3Way?: Record<'tentative' | 'context' | 'exclusion' | 'requirement', NliThreeWay>;
  mergeOutcome: string;
  mergeRejectionReason?: string;
}

export interface QaDiagnosticEntry {
  decision: DecisionKey;
  rawAnswer: string;
  bestLogit: number;
  nullLogit: number;
  nullMargin: number;
  score: number;
  accepted: boolean;
  windowStart?: number;
  windowEnd?: number;
  rejectionReason?: string;
}

/** Opt-in in-memory-only local diagnostics; never persisted or exported. */
export interface NeuralRunDiagnostics {
  clauses: NeuralClauseDiagnostic[];
  qaDiagnostics: QaDiagnosticEntry[];
  mergeTrace: MergeTraceEntry[];
}

/** One on-device model's readiness after its self-test on BriefReady's synthetic sample. */
export interface LocalModelCheck {
  stage: NeuralStageId;
  model: string;
  /** 'verified-unloaded': the model loaded and answered, then was released to fit a phone's memory. */
  state: 'ready' | 'failed' | 'verified-unloaded';
  ms: number;
  loadMs?: number;
  detail?: string;
}

export interface LocalReadiness {
  profile: NeuralMemoryProfile;
  checks: LocalModelCheck[];
  totalMs: number;
}

export interface LocalDecideQuestion {
  id: string;
  decision: DecisionKey;
  question: string;
  candidates: string[];
}

export interface LocalDecideAnswer {
  id: string;
  answer: string;
  similarity: number;
  nli: NliThreeWay;
  fromQa?: boolean;
  qaSpan?: string;
}

export interface LocalDecideResult {
  answers: LocalDecideAnswer[];
  /** Which on-device ONNX stages actually ran inference ('router', 'nli', and optionally 'qa'). */
  modelsUsed: ('router' | 'nli' | 'qa')[];
  elapsedMs: number;
}
