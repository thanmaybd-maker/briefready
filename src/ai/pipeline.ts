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
import { findDependencyConflicts } from './dependency-nli';
import type { ClauseContext, Review } from '../engine/types';
import { mergeNeuralIntoReviewWithTrace } from './merge';
import { cosineSim, Stage1Router } from './stage1-router';
import { Stage2Nli, type ClauseNliScores } from './stage2-nli';
import { Stage3Qa, type Stage3Output } from './stage3-qa';
import {
  DEFAULT_NEURAL_CONFIG,
  validProposalPairs,
  validProposalScores,
  type ProposalPair,
  type LocalDecideAnswer,
  type LocalDecideQuestion,
  type LocalDecideResult,
  type MergeTraceEntry,
  type NeuralBundle,
  type NeuralClauseDiagnostic,
  type LocalModelCheck,
  type LocalReadiness,
  type NeuralConfig,
  type NeuralProgressEvent,
  type NeuralRunDiagnostics,
  type NliThreeWay,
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

  /** Optional cloud audit uses the resident NLI session on either profile, even when QA is unloaded. */
  async verifyProposals(pairs: ProposalPair[]): Promise<NliThreeWay[] | null> {
    if (!validProposalPairs(pairs)) return null;
    try {
      const scores = await this.nli.scorePairsIfLoaded(pairs);
      return validProposalScores(scores, pairs.length) ? scores : null;
    } catch {
      // Inference could not complete. Return an explicit abstention to the caller's scope checks.
      return null;
    }
  }

  async warmup(onProgress?: (ev: NeuralProgressEvent) => void, parallelLoad = this.config.memoryProfile === 'compact'): Promise<void> {
    if (parallelLoad) {
      // Finish both attempts before the worker handles a retry or disposes either session.
      const results = await Promise.allSettled([this.router.load(onProgress), this.nli.load(onProgress)]);
      for (const result of results) {
        if (result.status === 'rejected') throw result.reason;
      }
    } else {
      await this.router.load(onProgress);
      await this.nli.load(onProgress);
    }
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
  async selfTest(
    canary: Review,
    onProgress?: (ev: NeuralProgressEvent) => void,
    parallelLoad = this.config.memoryProfile === 'compact',
  ): Promise<LocalReadiness> {
    const t0 = performance.now();
    const { models } = this.config;
    const checks: LocalModelCheck[] = [];
    const loadTimes: Partial<Record<LocalModelCheck['stage'], number>> = {};
    const loadOne = async (stage: LocalModelCheck['stage'], model: string, load: () => Promise<void>): Promise<boolean> => {
      const s = performance.now();
      try {
        await load();
        loadTimes[stage] = Math.round(performance.now() - s);
        return true;
      } catch (error) {
        const dt = Math.round(performance.now() - s);
        loadTimes[stage] = dt;
        checks.push({ stage, model, state: 'failed', ms: dt, loadMs: dt, detail: error instanceof Error ? error.message.slice(0, 160) : 'Could not load.' });
        return false;
      }
    };
    const loadRouter = () => loadOne('router', models.router, () => this.router.load(onProgress));
    const loadNli = () => loadOne('nli', models.nli, () => this.nli.load(onProgress));
    // Overlap the two resident models only. Keep the larger QA check separate on phones.
    const [routerOk, nliOk] = parallelLoad
      ? await Promise.all([loadRouter(), loadNli()])
      : [await loadRouter(), await loadNli()];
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
          ? { stage: 'router', model: models.router, state: 'ready', ms: t.router, ...(loadTimes.router !== undefined ? { loadMs: loadTimes.router } : {}) }
          : { stage: 'router', model: models.router, state: 'failed', ms: t.router, ...(loadTimes.router !== undefined ? { loadMs: loadTimes.router } : {}), detail: 'Loaded but ranked no decisions on the sample.' });
        const sane = (w: { entailment: number; neutral: number; contradiction: number }) =>
          [w.entailment, w.neutral, w.contradiction].every(p => Number.isFinite(p) && p >= 0 && p <= 1)
          && Math.abs(w.entailment + w.neutral + w.contradiction - 1) < 0.02;
        const scored = run.clauseScores.length > 0 && run.clauseScores.every((c) => Object.values(c.threeWay).every(sane));
        checks.push(scored
          ? { stage: 'nli', model: models.nli, state: 'ready', ms: t.nli, ...(loadTimes.nli !== undefined ? { loadMs: loadTimes.nli } : {}) }
          : { stage: 'nli', model: models.nli, state: 'failed', ms: t.nli, ...(loadTimes.nli !== undefined ? { loadMs: loadTimes.nli } : {}), detail: 'Loaded but returned no valid probabilities on the sample.' });
        if (warm && qaOk) {
          const answered = run.qaDiagnostics.length > 0 && run.qaDiagnostics.every((d) => Number.isFinite(d.bestLogit) && Number.isFinite(d.nullLogit));
          checks.push(answered
            ? { stage: 'qa', model: models.qa, state: 'ready', ms: t.qa, ...(loadTimes.qa !== undefined ? { loadMs: loadTimes.qa } : {}) }
            : { stage: 'qa', model: models.qa, state: 'failed', ms: t.qa, ...(loadTimes.qa !== undefined ? { loadMs: loadTimes.qa } : {}), detail: 'Loaded but scored no answer on the sample.' });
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
        const loadOnly = Math.round(performance.now() - s);
        const rStart = performance.now();
        const out = await this.qa.run(canary, this.config);
        const runMs = Math.round(performance.now() - rStart);
        const answered = out.diagnostics.length > 0 && out.diagnostics.every((d) => Number.isFinite(d.bestLogit) && Number.isFinite(d.nullLogit));
        checks.push(answered
          ? { stage: 'qa', model: models.qa, state: 'verified-unloaded', ms: runMs, loadMs: loadOnly }
          : { stage: 'qa', model: models.qa, state: 'failed', ms: runMs, loadMs: loadOnly, detail: 'Loaded but scored no answer on the sample.' });
      } catch (error) {
        const dt = Math.round(performance.now() - s);
        checks.push({ stage: 'qa', model: models.qa, state: 'failed', ms: dt, loadMs: dt, detail: error instanceof Error ? error.message.slice(0, 160) : 'Could not load.' });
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

    // Stage 2b: implied conflicts the rule table cannot see (MiniLM shortlist + DeBERTa entailment, at most 16 pairs).
    const tDep = performance.now();
    const dependencies = await findDependencyConflicts({
      review: baseReview,
      cleanSpans: s1.cleanSpans,
      clauseEmbeddings: s1.clauseEmbeddings,
      embed: (texts) => this.router.embedTexts(texts),
      score: (pairs) => this.nli.scorePairs(pairs),
    });
    const depMs = Math.round(performance.now() - tDep);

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
      dependencies,
      extractions: s3.extractions,
      timingsMs: { router: s1.elapsedMs, nli: s2.elapsedMs + depMs, qa: s3.elapsedMs, total },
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
   * Real on-device neural inference for "Let AI decide" when cloud AI is unavailable:
   * - Stage 3 (RoBERTa SQuAD2, warm profile) checks open budget/deadline slots for grounded spans.
   * - Stage 1 (MiniLM) embeds each question context and candidate answer to rank semantic fit.
   * - Stage 2 (DeBERTa-v3 NLI) scores entailment vs contradiction against the request and client exclusions.
   * Never fakes rules-only as local AI: if models fail to load or run, throws cleanly so callers fall back.
   */
  async decide(
    review: Review,
    questions: LocalDecideQuestion[],
    excluded: string,
    onProgress?: (ev: NeuralProgressEvent) => void,
  ): Promise<LocalDecideResult> {
    const t0 = performance.now();
    const active = questions.filter((q) => q.candidates.length > 0);
    if (!active.length) {
      return { answers: [], modelsUsed: [], elapsedMs: 0 };
    }

    await this.router.load(onProgress);
    await this.nli.load(onProgress);
    const modelsUsed: ('router' | 'nli' | 'qa')[] = ['router', 'nli'];

    // Optional Stage 3 RoBERTa exact-span grounding for open budget/deadline points on warm devices.
    const qaProposals = new Map<string, { answer: string; span: string }>();
    const wantsQa = this.config.memoryProfile === 'warm'
      && active.some((q) => q.decision === 'budget' || q.decision === 'deadline');
    if (wantsQa) {
      try {
        const s3 = await this.qa.run(review, this.config, onProgress);
        modelsUsed.push('qa');
        for (const ext of s3.extractions) {
          const spanText = ext.span.text.trim();
          if (!spanText) continue;
          if (ext.decision === 'budget' && !qaProposals.has('budget')) {
            qaProposals.set('budget', { answer: `${spanText}, as mentioned in the request; confirm the exact budget ceiling with the client.`, span: spanText });
          } else if (ext.decision === 'deadline' && !qaProposals.has('deadline')) {
            qaProposals.set('deadline', { answer: `Target ${spanText} as mentioned in the request; confirm the exact launch date with the client.`, span: spanText });
          }
        }
      } catch {
        // Keep going with MiniLM + DeBERTa if RoBERTa is unavailable.
      }
    }

    const reqSnippet = review.request.replace(/\s+/g, ' ').trim().slice(0, 1600);
    const exclSnippet = excluded.replace(/\s+/g, ' ').trim().slice(0, 800);

    // Prepare flat texts for one batched MiniLM forward pass.
    const enriched = active.map((q) => {
      const qaProp = qaProposals.get(q.decision);
      const list = qaProp ? [qaProp.answer, ...q.candidates.filter((c) => c !== qaProp.answer)] : [...q.candidates];
      return { ...q, candidates: list, qaSpan: qaProp?.span };
    });

    const textsToEmbed: string[] = [];
    const ctxIdx: number[] = [];
    const candIdx: number[][] = [];
    for (const q of enriched) {
      ctxIdx.push(textsToEmbed.length);
      textsToEmbed.push(`${reqSnippet} | ${q.question}`);
      const idxs: number[] = [];
      for (const c of q.candidates) {
        idxs.push(textsToEmbed.length);
        textsToEmbed.push(c);
      }
      candIdx.push(idxs);
    }

    onProgress?.({ stage: 'router', modelId: this.config.models.router, status: 'Scoring options with MiniLM...' });
    const vectors = await this.router.embedTexts(textsToEmbed, onProgress);

    // Take top-3 MiniLM candidates per question and run one batched DeBERTa-v3 NLI check.
    interface RankedCand { qIndex: number; text: string; sim: number; isQa: boolean }
    const shortlisted: RankedCand[][] = [];
    const reqPairs: { premise: string; hypothesis: string }[] = [];
    const exclPairs: { premise: string; hypothesis: string }[] = [];

    for (let qi = 0; qi < enriched.length; qi++) {
      const q = enriched[qi]!;
      const cVec = vectors[ctxIdx[qi]!]!;
      const scored = q.candidates.map((text, ci) => {
        const v = vectors[candIdx[qi]![ci]!]!;
        return { qIndex: qi, text, sim: cosineSim(cVec, v), isQa: ci === 0 && qaProposals.has(q.decision) };
      });
      scored.sort((a, b) => (b.sim + (b.isQa ? 0.12 : 0)) - (a.sim + (a.isQa ? 0.12 : 0)));
      const top = scored.slice(0, 3);
      shortlisted.push(top);
      for (const item of top) {
        reqPairs.push({ premise: reqSnippet || q.question, hypothesis: item.text });
        if (exclSnippet && q.decision !== 'exclusions') {
          exclPairs.push({ premise: `The client explicitly ruled out: ${exclSnippet}`, hypothesis: item.text });
        }
      }
    }

    onProgress?.({ stage: 'nli', modelId: this.config.models.nli, status: 'Checking fit and exclusions with DeBERTa...' });
    const reqNli = await this.nli.scorePairs(reqPairs, onProgress);
    const exclNli = exclPairs.length ? await this.nli.scorePairs(exclPairs, onProgress) : [];

    let reqCursor = 0;
    let exclCursor = 0;
    const answers: LocalDecideAnswer[] = [];
    for (let qi = 0; qi < enriched.length; qi++) {
      const q = enriched[qi]!;
      const top = shortlisted[qi]!;
      let best: { text: string; score: number; sim: number; nli: NliThreeWay; isQa: boolean; qaSpan?: string } | null = null;
      let support = Number.NEGATIVE_INFINITY;
      for (const item of top) {
        const rn = reqNli[reqCursor++] ?? { entailment: 0, neutral: 1, contradiction: 0 };
        const en = exclSnippet && q.decision !== 'exclusions' ? exclNli[exclCursor++] : undefined;
        const fit = rn.entailment - rn.contradiction;
        // A claim about the client, or a new exclusion, is only picked with clear support in their words.
        if (needsSupport(item.text, q.decision) && !item.isQa && fit < DECIDE_CLAIM_MIN) continue;
        support = Math.max(support, fit);
        // Reject candidates that DeBERTa flags as strongly contradicting an explicit client exclusion.
        const exclContra = en && en.contradiction >= 0.72 && en.contradiction > en.entailment + 0.35;
        if (exclContra) continue;
        const combined = 0.65 * item.sim + 0.35 * fit + (item.isQa ? 0.15 : 0);
        if (!best || combined > best.score) {
          best = { text: item.text, score: combined, sim: item.sim, nli: rn, isQa: item.isQa, ...(item.isQa && q.qaSpan ? { qaSpan: q.qaSpan } : {}) };
        }
      }
      // The client's words argue against every option: leave the point to the rules rather than guess.
      if (best && support >= DECIDE_ABSTAIN_BELOW) {
        answers.push({ id: q.id, answer: best.text, similarity: best.sim, nli: best.nli, ...(best.isQa ? { fromQa: true, ...(best.qaSpan ? { qaSpan: best.qaSpan } : {}) } : {}) });
      }
    }

    onProgress?.({ stage: 'done', status: 'On-device AI decisions ready.' });
    return { answers, modelsUsed, elapsedMs: Math.round(performance.now() - t0) };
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

/** Entailment minus contradiction below this for every option: the client's words argue against them all. */
export const DECIDE_ABSTAIN_BELOW = -0.5;
/** A claim about the client or a new exclusion needs at least this much support before it is picked. */
export const DECIDE_CLAIM_MIN = 0.3;
/** "The client already has hosting", "The client supplies the photos": a claim about the client, not a plan. */
export const CLIENT_CLAIM_RE = /^the client (?:already |will )?(?:has|have|supplies|supply|writes|sends|prefers|owns|provides)\b/i;

function needsSupport(option: string, decision: string): boolean {
  return CLIENT_CLAIM_RE.test(option) || (decision === 'exclusions' && /^no\b/i.test(option.trim()));
}
