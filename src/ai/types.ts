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

export interface MergeTraceEntry {
  stage: 'demotion' | 'conflict' | 'exclusion' | 'qa' | 'rescue' | 'route';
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
  detail?: string;
}

export interface LocalReadiness {
  profile: NeuralMemoryProfile;
  checks: LocalModelCheck[];
  totalMs: number;
}

/**
 * "Let AI decide" on the device: for each open point the topic model finds what the client said about it
 * and the wording model picks the option the client's words support best. The options are answers
 * BriefReady already checked against the client's words, so nothing here can invent a fact.
 */
export interface LocalDecideQuestion {
  id: string;
  decision: DecisionKey;
  question: string;
  /** At least two checked answers; a point with one option is left to the rules (nothing to choose). */
  options: string[];
}

export interface LocalDecideInput {
  request: string;
  /** The request's clauses as the rules read them, so the models compare options with the client's own words. */
  clauses: string[];
  questions: LocalDecideQuestion[];
}

export interface LocalDecideAnswer {
  id: string;
  answer: string;
  /** Entailment minus contradiction for the chosen option, -1..1. */
  score: number;
  /** Lead of the chosen option over the runner-up. */
  margin: number;
  /** The client's words the options were compared with. */
  evidence: string;
}

export interface LocalDecideResult {
  answers: LocalDecideAnswer[];
  /** Points left to the rules: every option contradicted the client's words, or there was nothing to choose. */
  abstained: string[];
  ms: number;
  /** The models that ran, for the label and the proof. */
  models: string[];
}
