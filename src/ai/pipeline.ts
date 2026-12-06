/**
 * Orchestrates the 3-stage on-device neural ensemble over a Stage 0 `Review`.
 *
 * Memory profiles (empirically calibrated in Phase 1):
 *   - 'warm':    loads all 3 quantized ONNX models once and reuses sessions
 *                (avoids ONNX Runtime arena fragmentation across repeated calls).
 *   - 'compact': loads Stage 1 (23 MB) + Stage 2 (87.2 MB) and skips Stage 3 (125.3 MB)
 *                on constrained mobile devices (<= 4 GB RAM) to stay well below
 *                mobile browser tab memory ceilings without dispose/reload thrashing.
 */
import type { ClauseContext, Review } from '../engine/types';
import { mergeNeuralIntoReviewWithTrace } from './merge';
import { Stage1Router } from './stage1-router';
import { Stage2Nli, type ClauseNliScores } from './stage2-nli';
import { Stage3Qa, type Stage3Output } from './stage3-qa';
import {
  DEFAULT_NEURAL_CONFIG,
  type MergeTraceEntry,
  type NeuralBundle,
  type NeuralClauseDiagnostic,
  type NeuralConfig,
  type NeuralProgressEvent,
  type NeuralRunDiagnostics,
} from './types';

export interface PipelineRunResult {
  review: Review;
  bundle: NeuralBundle;
  clauseScores: ClauseNliScores[];
  qaDiagnostics: Stage3Output['diagnostics'];
  /** Present ONLY when `options.collectDiagnostics` is true; strictly in-memory. */
  diagnostics?: NeuralRunDiagnostics;
}

export class NeuralEnsemblePipeline {
  private readonly config: NeuralConfig;
  private router: Stage1Router;
  private nli: Stage2Nli;
  private qa: Stage3Qa;

  constructor(config: Partial<NeuralConfig> = {}) {
    this.config = { ...DEFAULT_NEURAL_CONFIG, ...config, models: { ...DEFAULT_NEURAL_CONFIG.models, ...config.models } };
    this.router = new Stage1Router(this.config.models.router);
    this.nli = new Stage2Nli(this.config.models.nli);
    this.qa = new Stage3Qa(this.config.models.qa);
  }

  async warmup(onProgress?: (ev: NeuralProgressEvent) => void): Promise<void> {
    await this.router.load(onProgress);
    await this.nli.load(onProgress);
    if (this.config.memoryProfile === 'warm') {
      await this.qa.load(onProgress);
    }
    onProgress?.({ stage: 'done', status: 'On-device AI models ready.' });
  }

  async enhance(
    baseReview: Review,
    options: {
      scoreAllClauses?: boolean;
      collectDiagnostics?: boolean;
      onProgress?: (ev: NeuralProgressEvent) => void;
    } = {},
  ): Promise<PipelineRunResult> {
    const t0 = performance.now();
    if (baseReview.isEmpty) {
      const empty: NeuralBundle = {
        routes: [],
        demotions: [],
        exclusions: [],
        rescues: [],
        conflicts: [],
        extractions: [],
        timingsMs: { router: 0, nli: 0, qa: 0, total: 0 },
        memoryProfile: this.config.memoryProfile,
      };
      return {
        review: baseReview,
        bundle: empty,
        clauseScores: [],
        qaDiagnostics: [],
        ...(options.collectDiagnostics ? { diagnostics: { clauses: [], qaDiagnostics: [], mergeTrace: [] } } : {}),
      };
    }

    const clauses = baseReview.clauses ?? [];
    const contexts = baseReview.clauseContexts;

    // Stage 1: MiniLM semantic router & embeddings (23.0 MB q8)
    const s1 = await this.router.run(clauses, baseReview.speakers, options.onProgress, contexts, this.config);

    // Stage 2: DeBERTa-v3-xsmall NLI demotions, missed exclusions, rescues, conflicts (87.2 MB q8)
    const s2 = await this.nli.run(baseReview, s1.clauseEmbeddings, s1.allClauseRoutes, s1.cleanSpans, this.config, {
      scoreAllClauses: options.scoreAllClauses,
      onProgress: options.onProgress,
      modelInputs: s1.modelInputs,
      clauseContexts: contexts,
    });

    // Stage 3: RoBERTa SQuAD 2.0 exact-span extractor (125.3 MB q8) — run in 'warm' profile.
    const s3: Stage3Output =
      this.config.memoryProfile === 'warm'
        ? await this.qa.run(baseReview, this.config, options.onProgress)
        : { extractions: [], diagnostics: [], elapsedMs: 0 };

    const total = Math.round(performance.now() - t0);
    const bundle: NeuralBundle = {
      routes: s1.routes,
      demotions: s2.demotions,
      exclusions: s2.exclusions,
      rescues: s2.rescues,
      conflicts: s2.conflicts,
      extractions: s3.extractions,
      timingsMs: { router: s1.elapsedMs, nli: s2.elapsedMs, qa: s3.elapsedMs, total },
      memoryProfile: this.config.memoryProfile,
    };

    const { review, trace } = mergeNeuralIntoReviewWithTrace(baseReview, bundle, this.config);
    options.onProgress?.({ stage: 'done', status: `On-device AI check complete (${total} ms).` });

    const diagnostics: NeuralRunDiagnostics | undefined = options.collectDiagnostics
      ? buildDiagnostics(clauses, contexts, s1, s2.clauseScores, s3.diagnostics, trace)
      : undefined;

    return {
      review,
      bundle,
      clauseScores: s2.clauseScores,
      qaDiagnostics: s3.diagnostics,
      ...(diagnostics ? { diagnostics } : {}),
    };
  }

  async dispose(): Promise<void> {
    await this.router.dispose();
    await this.nli.dispose();
    await this.qa.dispose();
  }
}

function buildDiagnostics(
  clauses: NonNullable<Review['clauses']>,
  contexts: ClauseContext[] | undefined,
  s1: Awaited<ReturnType<Stage1Router['run']>>,
  clauseScores: ClauseNliScores[],
  qaDiagnostics: Stage3Output['diagnostics'],
  trace: MergeTraceEntry[],
): NeuralRunDiagnostics {
  const ctxByIdx = new Map<number, ClauseContext>();
  if (contexts) {
    for (const c of contexts) ctxByIdx.set(c.clauseIndex, c);
  }
  const scoreByIdx = new Map(clauseScores.map((s) => [s.clauseIndex, s]));
  const traceByIdx = new Map<number, MergeTraceEntry[]>();
  for (const t of trace) {
    if (t.clauseIndex !== undefined) {
      const list = traceByIdx.get(t.clauseIndex) ?? [];
      list.push(t);
      traceByIdx.set(t.clauseIndex, list);
    }
  }

  const clauseDiags: NeuralClauseDiagnostic[] = clauses.map((cl, idx) => {
    const ctx = ctxByIdx.get(idx);
    const ranked = s1.allClauseRoutes.get(idx);
    const sc = scoreByIdx.get(idx);
    const entries = traceByIdx.get(idx) ?? [];
    const accepted = entries.find((e) => e.accepted);
    const rejected = entries.find((e) => !e.accepted);
    const mergeOutcome = accepted
      ? `accepted_${accepted.stage}`
      : rejected
        ? `rejected_${rejected.stage}`
        : 'none';

    return {
      clauseIndex: idx,
      rawClause: cl.text,
      modelInput: s1.modelInputs.get(idx) ?? s1.cleanSpans.get(idx)?.text ?? cl.text,
      ...(ctx?.speakerName ? { speakerName: ctx.speakerName } : {}),
      ...(ctx?.fieldLabel ? { fieldLabel: ctx.fieldLabel } : {}),
      ...(ctx?.antecedentSpan ? { antecedentText: ctx.antecedentSpan.text } : {}),
      top2Decisions: ranked?.top2 ?? (ranked ? [{ decision: ranked.decision, score: ranked.score, label: ranked.label }] : []),
      ...(ranked?.abstained ? { abstainedCategory: true } : {}),
      ...(ranked?.abstainReason ? { abstainReason: ranked.abstainReason } : {}),
      ...(sc ? { nli3Way: sc.threeWay } : {}),
      mergeOutcome,
      ...(rejected?.reason ? { mergeRejectionReason: rejected.reason } : {}),
    };
  });

  return { clauses: clauseDiags, qaDiagnostics, mergeTrace: trace };
}
