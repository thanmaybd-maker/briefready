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
import type { Review } from '../engine/types';
import { mergeNeuralIntoReview } from './merge';
import { Stage1Router } from './stage1-router';
import { Stage2Nli, type ClauseNliScores } from './stage2-nli';
import { Stage3Qa, type Stage3Output } from './stage3-qa';
import {
  DEFAULT_NEURAL_CONFIG,
  type NeuralBundle,
  type NeuralConfig,
  type NeuralProgressEvent,
} from './types';

export interface PipelineRunResult {
  review: Review;
  bundle: NeuralBundle;
  clauseScores: ClauseNliScores[];
  qaDiagnostics: Stage3Output['diagnostics'];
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
    options: { scoreAllClauses?: boolean; onProgress?: (ev: NeuralProgressEvent) => void } = {},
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
      return { review: baseReview, bundle: empty, clauseScores: [], qaDiagnostics: [] };
    }

    const clauses = baseReview.clauses ?? [];

    // Stage 1: MiniLM semantic router & embeddings (23.0 MB q8)
    const s1 = await this.router.run(clauses, baseReview.speakers, options.onProgress);

    // Stage 2: DeBERTa-v3-xsmall NLI demotions, missed exclusions, rescues, conflicts (87.2 MB q8)
    const s2 = await this.nli.run(baseReview, s1.clauseEmbeddings, s1.allClauseRoutes, s1.cleanSpans, this.config, {
      scoreAllClauses: options.scoreAllClauses,
      onProgress: options.onProgress,
    });

    // Stage 3: RoBERTa SQuAD 2.0 exact-span extractor (125.3 MB q8) — run in 'warm' profile.
    // In 'compact' mobile profile (<= 4 GB devices), we skip Stage 3 to avoid crossing ~1 GB iOS tab ceilings.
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

    const review = mergeNeuralIntoReview(baseReview, bundle, this.config);
    options.onProgress?.({ stage: 'done', status: `On-device AI check complete (${total} ms).` });

    return { review, bundle, clauseScores: s2.clauseScores, qaDiagnostics: s3.diagnostics };
  }

  async dispose(): Promise<void> {
    await this.router.dispose();
    await this.nli.dispose();
    await this.qa.dispose();
  }
}
