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
  /** Minimum NLI entailment probability to demote a Confirmed finding as tentative/context/exclusion. */
  nliDemoteThreshold: number;
  /** Minimum NLI entailment probability to flag an unmapped clause as a missed exclusion. */
  nliExclusionThreshold: number;
  /** Minimum NLI entailment probability to rescue an uncovered unresolved clause as a review item. */
  nliRequirementThreshold: number;
  /** Maximum NLI context/other probability allowed when rescuing an uncovered clause. */
  nliMaxContextForRescue: number;
  /** Minimum NLI contradiction probability to flag a semantic conflict. */
  nliConflictThreshold: number;
  /** Minimum SQuAD 2.0 (bestSpanLogit - nullLogit) margin to accept a Missing-slot extraction. */
  qaMinNullMargin: number;
  /** Minimum normalized softmax span confidence for Stage 3 QA. */
  qaMinScore: number;
  /** Max answer length in characters for Stage 3 QA extracted spans. */
  qaMaxSpanChars: number;
  /** Execution profile: 'compact' disposes each stage to cap RAM on phones; 'warm' caches models. */
  memoryProfile: NeuralMemoryProfile;
}

export const DEFAULT_NEURAL_CONFIG: NeuralConfig = {
  models: DEFAULT_NEURAL_MODELS,
  routerMinScore: 0.30,
  routerMinMargin: 0.02,
  nliDemoteThreshold: 0.94,
  nliExclusionThreshold: 0.72,
  nliRequirementThreshold: 0.50,
  nliMaxContextForRescue: 0.55,
  nliConflictThreshold: 0.90,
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
}

export interface NeuralRouteSuggestion {
  clauseIndex: number;
  clauseText: string;
  span: SourceSpan;
  decision: DecisionKey;
  score: number;
  margin: number;
  anchorLabel: string;
}

export interface NeuralDemotion {
  findingId: string;
  suggestedRole: 'tentative' | 'context' | 'exclusion';
  score: number;
  hypothesis: string;
}

export interface NeuralExclusionCandidate {
  clauseIndex: number;
  span: SourceSpan;
  score: number;
}

export interface NeuralRescueCandidate {
  clauseIndex: number;
  span: SourceSpan;
  decision: DecisionKey;
  requirementScore: number;
  contextScore: number;
  routeScore: number;
}

export interface NeuralConflictCandidate {
  decision: DecisionKey;
  spanA: SourceSpan;
  spanB: SourceSpan;
  /** Contradiction probability in [0, 1]. */
  score: number;
  /** Short human-readable summary of the conflicting topic. */
  summary: string;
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
  extractions: NeuralSpanExtraction[];
  timingsMs: NeuralTimingsMs;
  memoryProfile: NeuralMemoryProfile;
}
