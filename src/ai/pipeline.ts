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
import { cosineSim, Stage1Router } from './stage1-router';
import { Stage2Nli, type ClauseNliScores } from './stage2-nli';
import { Stage3Qa, type Stage3Output } from './stage3-qa';
import {
  DEFAULT_NEURAL_CONFIG,
  type MergeTraceEntry,
  type NeuralBundle,
  type NeuralClauseDiagnostic,
  type LocalDecideAnswer,
  type LocalDecideInput,
  type LocalDecideResult,
  type LocalModelCheck,
  type LocalReadiness,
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

  /**
   * Loads each model on its own (so a failure names the model), runs BriefReady's synthetic sample through
   * all three, and checks each model's own output: the router ranks decisions, the NLI model returns a
   * probability distribution, the QA model scores an answer. On a phone ('compact') the QA model is loaded,
   * checked and released again, because a review there does not keep it in memory.
   */
  async selfTest(canary: Review, onProgress?: (ev: NeuralProgressEvent) => void): Promise<LocalReadiness> {
    const t0 = performance.now();
    const { models } = this.config;
    const checks: LocalModelCheck[] = [];
    const loadOne = async (stage: LocalModelCheck['stage'], model: string, load: () => Promise<void>): Promise<boolean> => {
      const s = performance.now();
      try {
        await load();
        return true;
      } catch (error) {
        checks.push({ stage, model, state: 'failed', ms: Math.round(performance.now() - s), detail: error instanceof Error ? error.message.slice(0, 160) : 'Could not load.' });
        return false;
      }
    };
    const routerOk = await loadOne('router', models.router, () => this.router.load(onProgress));
    const nliOk = await loadOne('nli', models.nli, () => this.nli.load(onProgress));
    const warm = this.config.memoryProfile === 'warm';
    const qaOk = warm ? await loadOne('qa', models.qa, () => this.qa.load(onProgress)) : true;

    if (routerOk && nliOk) {
      // With the QA model down, the router and NLI model are still proved on the sample (QA skipped).
      const profile = this.config.memoryProfile;
      if (!qaOk) this.config.memoryProfile = 'compact';
      try {
        const run = await this.enhance(canary, { scoreAllClauses: true, collectDiagnostics: true });
        const t = run.bundle.timingsMs;
        const ranked = run.diagnostics?.clauses.some((c) => c.top2Decisions.length > 0) ?? false;
        checks.push(ranked
          ? { stage: 'router', model: models.router, state: 'ready', ms: t.router }
          : { stage: 'router', model: models.router, state: 'failed', ms: t.router, detail: 'Loaded but ranked no decisions on the sample.' });
        const sane = (w: { entailment: number; neutral: number; contradiction: number }) =>
          [w.entailment, w.neutral, w.contradiction].every(Number.isFinite) && Math.abs(w.entailment + w.neutral + w.contradiction - 1) < 0.02;
        const scored = run.clauseScores.length > 0 && run.clauseScores.every((c) => Object.values(c.threeWay).every(sane));
        checks.push(scored
          ? { stage: 'nli', model: models.nli, state: 'ready', ms: t.nli }
          : { stage: 'nli', model: models.nli, state: 'failed', ms: t.nli, detail: 'Loaded but returned no valid probabilities on the sample.' });
        if (warm && qaOk) {
          const answered = run.qaDiagnostics.length > 0 && run.qaDiagnostics.every((d) => Number.isFinite(d.bestLogit) && Number.isFinite(d.nullLogit));
          checks.push(answered
            ? { stage: 'qa', model: models.qa, state: 'ready', ms: t.qa }
            : { stage: 'qa', model: models.qa, state: 'failed', ms: t.qa, detail: 'Loaded but scored no answer on the sample.' });
        }
      } catch (error) {
        const detail = error instanceof Error ? error.message.slice(0, 160) : 'The sample run failed.';
        for (const [stage, model] of [['router', models.router], ['nli', models.nli], ...(warm && qaOk ? [['qa', models.qa]] : [])] as [LocalModelCheck['stage'], string][]) {
          checks.push({ stage, model, state: 'failed', ms: 0, detail });
        }
      } finally {
        this.config.memoryProfile = profile;
      }
    }

    if (!(routerOk && nliOk)) {
      // Every model keeps its own line. The sample run needs the router and the NLI model together, so when one
      // of them did not load, the models that did load cannot be proved yet: say so instead of dropping them.
      const down = [!routerOk && 'topic model', !nliOk && 'wording model'].filter(Boolean).join(' and ');
      const waiting = (stage: LocalModelCheck['stage'], model: string) =>
        checks.push({ stage, model, state: 'failed', ms: 0, detail: `Loaded, but not checked: it needs the ${down}, which did not load.` });
      if (routerOk) waiting('router', models.router);
      if (nliOk) waiting('nli', models.nli);
      if (warm && qaOk) waiting('qa', models.qa);
    }

    if (!warm) {
      // Phone profile: prove the QA model works, then release it so the other two keep their memory.
      const s = performance.now();
      try {
        await this.qa.load(onProgress);
        const out = await this.qa.run(canary, this.config);
        const answered = out.diagnostics.length > 0 && out.diagnostics.every((d) => Number.isFinite(d.bestLogit));
        checks.push(answered
          ? { stage: 'qa', model: models.qa, state: 'verified-unloaded', ms: Math.round(performance.now() - s) }
          : { stage: 'qa', model: models.qa, state: 'failed', ms: Math.round(performance.now() - s), detail: 'Loaded but scored no answer on the sample.' });
      } catch (error) {
        checks.push({ stage: 'qa', model: models.qa, state: 'failed', ms: Math.round(performance.now() - s), detail: error instanceof Error ? error.message.slice(0, 160) : 'Could not load.' });
      } finally {
        await this.qa.dispose();
      }
    }

    const order = { router: 0, nli: 1, qa: 2 } as const;
    checks.sort((a, b) => order[a.stage] - order[b.stage]);
    onProgress?.({ stage: 'done', status: 'On-device AI models checked.' });
    return { profile: this.config.memoryProfile, checks, totalMs: Math.round(performance.now() - t0) };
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

  /**
   * "Let AI decide" on the device. For each open point the topic model (MiniLM) ranks the request's clauses
   * by how close they are to the question, and the wording model (DeBERTa NLI) scores every option against
   * the closest three: entailment minus contradiction. The best-supported option wins. When the client's
   * words argue against every option, the point is left to the rules instead of guessing.
   */
  async decide(input: LocalDecideInput): Promise<LocalDecideResult> {
    const t0 = performance.now();
    const models = [this.config.models.router, this.config.models.nli];
    const asked = input.questions.filter((q) => q.options.length >= 2);
    const abstained = input.questions.filter((q) => q.options.length < 2).map((q) => q.id);
    if (!asked.length) return { answers: [], abstained, ms: 0, models };
    let clauses = input.clauses.map((c) => c.trim()).filter(Boolean);
    if (!clauses.length) clauses = input.request.split(/(?<=[.!?\n])\s+/).map((c) => c.trim()).filter(Boolean);
    clauses = clauses.slice(0, DECIDE_MAX_CLAUSES);
    if (!clauses.length) return { answers: [], abstained: input.questions.map((q) => q.id), ms: 0, models };

    const vectors = await this.router.embed([...asked.map((q) => q.question), ...clauses]);
    const premises: string[] = [];
    const hypotheses: string[] = [];
    const evidence = asked.map((q, i) => {
      const near = clauses
        .map((_, j) => ({ j, sim: cosineSim(vectors[i]!, vectors[asked.length + j]!) }))
        .sort((a, b) => b.sim - a.sim)
        .slice(0, DECIDE_TOP_CLAUSES)
        .sort((a, b) => a.j - b.j); // in the client's own order
      const premise = near.map(({ j }) => clauses[j]).join(' ').slice(0, DECIDE_PREMISE_CHARS);
      for (const option of q.options) {
        premises.push(premise);
        hypotheses.push(option);
      }
      return premise;
    });

    const probs = await this.nli.scorePairs(premises, hypotheses);
    const answers: LocalDecideAnswer[] = [];
    let at = 0;
    asked.forEach((q, i) => {
      const scores = q.options.map((_, k) => {
        const p = probs[at + k];
        return p ? p.entailment - p.contradiction : Number.NEGATIVE_INFINITY;
      });
      at += q.options.length;
      // An option that states a fact about the client is only chosen when the client's words support it.
      const order = scores
        .map((s, k) => ({ s, k }))
        .filter(({ s, k }) => !CLIENT_CLAIM_RE.test(q.options[k]!) || s >= DECIDE_CLAIM_MIN)
        .sort((a, b) => b.s - a.s);
      const best = order[0];
      if (!best || !Number.isFinite(best.s) || best.s < DECIDE_ABSTAIN_BELOW) {
        abstained.push(q.id);
        return;
      }
      answers.push({ id: q.id, answer: q.options[best.k]!, score: best.s, margin: best.s - (order[1]?.s ?? -1), evidence: evidence[i]! });
    });
    return { answers, abstained, ms: Math.round(performance.now() - t0), models };
  }

  async dispose(): Promise<void> {
    await this.router.dispose();
    await this.nli.dispose();
    await this.qa.dispose();
  }
}

/** Clauses closest to the question that the options are compared with. */
export const DECIDE_TOP_CLAUSES = 3;
/** Keeps the premise and an option inside the wording model's 192-token window. */
export const DECIDE_PREMISE_CHARS = 420;
export const DECIDE_MAX_CLAUSES = 60;
/** Entailment minus contradiction below this for every option: the client's words argue against them all. */
export const DECIDE_ABSTAIN_BELOW = -0.5;
/** "The client already has hosting", "The client supplies the photos": a claim about the client, not a plan. */
export const CLIENT_CLAIM_RE = /^the client (?:already |will )?(?:has|have|supplies|supply|writes|sends|prefers|owns|provides)\b/i;
/** A claim about the client needs clear support (entailment minus contradiction) before the models pick it. */
export const DECIDE_CLAIM_MIN = 0.3;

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
