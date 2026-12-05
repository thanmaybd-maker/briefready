/**
 * Stage 2: Clause-Role & Semantic Contradiction Engine
 * (`Xenova/nli-deberta-v3-xsmall`, q8, 87.2 MB).
 *
 * Uses calibrated declarative hypotheses (H3_calibrated_direct) and binary
 * entailment-vs-contradiction probability per hypothesis (proven to beat
 * 3-way softmax on DeBERTa-v3 NLI zero-shot role checks).
 *
 * Safety rules enforced:
 *   - Demote only: never promotes anything to Confirmed.
 *   - Missed exclusions: flags uncovered clauses whose exclusion probability
 *     clearly wins over requirement/context/tentative.
 *   - Uncovered requirements: rescues clauses Stage 0 dropped (both 'unresolved'
 *     AND 'request' clauses with zero covering findings) as Unclear `review`.
 *   - Semantic conflicts: checks MiniLM-filtered speaker-stripped clause pairs
 *     bidirectionally for contradiction.
 */
import {
  AutoModelForSequenceClassification,
  AutoTokenizer,
  type PreTrainedModel,
  type PreTrainedTokenizer,
} from '@huggingface/transformers';
import type { ClauseReading, DecisionKey, Finding, Review, SourceSpan } from '../engine/types';
import { NLI_HYPOTHESES } from './anchors';
import { cosineSim, stripSpeakerSpan } from './stage1-router';
import type {
  NeuralConfig,
  NeuralConflictCandidate,
  NeuralDemotion,
  NeuralExclusionCandidate,
  NeuralProgressEvent,
  NeuralRescueCandidate,
} from './types';

export interface ClauseNliScores {
  clauseIndex: number;
  tentative: number;
  context: number;
  exclusion: number;
  requirement: number;
  /** Winner among the 4 hypotheses by binary entailment-vs-contradiction score. */
  winner: 'tentative' | 'context' | 'exclusion' | 'requirement';
}

export interface Stage2Output {
  demotions: NeuralDemotion[];
  exclusions: NeuralExclusionCandidate[];
  rescues: NeuralRescueCandidate[];
  conflicts: NeuralConflictCandidate[];
  clauseScores: ClauseNliScores[];
  elapsedMs: number;
}

interface LabelIndices {
  contradiction: number;
  entailment: number;
  neutral: number;
}

interface ProgressPayload {
  status?: string;
  progress?: number;
  loaded?: number;
  total?: number;
}

const MIN_SUBSTANTIVE_CHARS = 12;
const MAX_CONFLICT_PAIRS = 6;
const CONFLICT_MIN_SIM_SAME_OR_EXCL = 0.41;
const CONFLICT_MIN_SIM_CROSS_DECISION = 0.42;
const RESCUE_MAX_COVERAGE_RATIO = 0.40;
const RESCUE_MIN_UNCOVERED_CHARS = 20;
const EXCLUSION_MAX_COVERAGE_RATIO = 0.48;

/** Greetings, sign-offs, and polite filler that must never be rescued as requirements. */
const GREETING_OR_SIGN_OFF_RE = /^(?:hi|hello|hey|dear\s+\w+|greetings|thanks?|thanking\s+you|regards|best\s+regards|warm\s+regards|cheers|subject\s*:|ok(?:ay)?|sure|fine|sounds\s+good|got\s+it)\b/i;
/** Pure company/person intro without any action or requirement cue. */
const SELF_INTRO_RE = /^(?:i\s+(?:am|'m|run|own|work\s+(?:at|for))|we\s+(?:are|'re|run|own)|my\s+name\s+is)\b/i;
const REQUIREMENT_ACTION_RE = /\b(?:need|needs|want|wants|require|requires|must|should|has\s+to|have\s+to|build|create|make|design|deliver|include|allow|support|track|book|send|approve|sign\s+off|export|import|max|under|within|at\s+most|at\s+least|only)\b/i;
const STRONG_OBLIGATION_RE = /\b(?:must|shall|has\s+to|have\s+to|needs\s+to|required|mandatory)\b/i;

function softmax(values: number[]): number[] {
  const m = Math.max(...values);
  const exps = values.map((v) => Math.exp(v - m));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((v) => v / sum);
}

function binaryEntailProb(entailLogit: number, contraLogit: number): number {
  const m = Math.max(entailLogit, contraLogit);
  const e = Math.exp(entailLogit - m);
  const c = Math.exp(contraLogit - m);
  return e / (e + c);
}

function resolveLabelIndices(id2label: Record<string, string> | undefined): LabelIndices {
  let contradiction = 0;
  let entailment = 1;
  let neutral = 2;
  if (id2label) {
    for (const [k, raw] of Object.entries(id2label)) {
      const idx = Number(k);
      const name = String(raw).toLowerCase();
      if (name.includes('contra')) contradiction = idx;
      else if (name.includes('entail')) entailment = idx;
      else if (name.includes('neutral')) neutral = idx;
    }
  }
  return { contradiction, entailment, neutral };
}

function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/** Fraction of `span` characters already covered by matching Stage 0 findings (union of intervals). */
function coveredCharFraction(span: SourceSpan, findings: Finding[], filterFn?: (f: Finding) => boolean): number {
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
  let curStart = intervals[0]![0];
  let curEnd = intervals[0]![1];
  for (let i = 1; i < intervals.length; i++) {
    const [s, e] = intervals[i]!;
    if (s <= curEnd) curEnd = Math.max(curEnd, e);
    else {
      covered += curEnd - curStart;
      curStart = s;
      curEnd = e;
    }
  }
  covered += curEnd - curStart;
  return covered / len;
}

function clauseForFinding(f: Finding, clauses: ClauseReading[]): { clause: ClauseReading; index: number } | null {
  const s = f.spans[0];
  if (!s) return null;
  for (let i = 0; i < clauses.length; i++) {
    const c = clauses[i]!;
    if (overlaps(s.start, s.end, c.start, c.end)) return { clause: c, index: i };
  }
  return null;
}

export class Stage2Nli {
  private tokenizer: PreTrainedTokenizer | null = null;
  private model: PreTrainedModel | null = null;
  private labels: LabelIndices = { contradiction: 0, entailment: 1, neutral: 2 };
  private readonly modelId: string;

  constructor(modelId: string) {
    this.modelId = modelId;
  }

  async load(onProgress?: (ev: NeuralProgressEvent) => void): Promise<void> {
    if (this.model && this.tokenizer) return;
    onProgress?.({ stage: 'nli', modelId: this.modelId, status: 'Loading NLI verifier (DeBERTa-v3)...' });
    this.tokenizer = await AutoTokenizer.from_pretrained(this.modelId);
    this.model = await AutoModelForSequenceClassification.from_pretrained(this.modelId, {
      dtype: 'q8',
      progress_callback: (info: ProgressPayload) => {
        if (info.status === 'progress' && typeof info.progress === 'number') {
          onProgress?.({
            stage: 'nli',
            modelId: this.modelId,
            status: 'Downloading NLI verifier...',
            progress: Math.round(info.progress),
            loadedBytes: info.loaded,
            totalBytes: info.total,
          });
        }
      },
    });
    const cfg = this.model.config as { id2label?: Record<string, string> };
    this.labels = resolveLabelIndices(cfg.id2label);
  }

  private async inferBatch(premises: string[], hypotheses: string[]): Promise<number[][]> {
    if (!this.tokenizer || !this.model || premises.length === 0) return [];
    const encoded = this.tokenizer(premises, {
      text_pair: hypotheses,
      padding: true,
      truncation: true,
      max_length: 192,
    });
    const out = (await this.model(encoded)) as { logits: { dims: number[]; data: Float32Array } };
    const cols = out.logits.dims[1] ?? 3;
    const rows: number[][] = [];
    for (let r = 0; r < premises.length; r++) {
      rows.push(Array.from(out.logits.data.subarray(r * cols, (r + 1) * cols)));
    }
    return rows;
  }

  /** Score a set of speaker-stripped clauses against all 4 role hypotheses in ONE batch. */
  async scoreClauses(cleanSpans: Map<number, SourceSpan>, indices: number[]): Promise<ClauseNliScores[]> {
    if (indices.length === 0) return [];
    const hypKeys = ['tentative', 'context', 'exclusion', 'requirement'] as const;
    const premises: string[] = [];
    const hypotheses: string[] = [];

    for (const idx of indices) {
      const text = cleanSpans.get(idx)?.text ?? '';
      for (const k of hypKeys) {
        premises.push(text);
        hypotheses.push(NLI_HYPOTHESES[k]);
      }
    }

    const logits = await this.inferBatch(premises, hypotheses);
    const results: ClauseNliScores[] = [];
    const { contradiction, entailment } = this.labels;

    for (let i = 0; i < indices.length; i++) {
      const base = i * hypKeys.length;
      const bin: number[] = [];
      for (let h = 0; h < hypKeys.length; h++) {
        const row = logits[base + h]!;
        bin.push(binaryEntailProb(row[entailment]!, row[contradiction]!));
      }
      const pairs = hypKeys.map((k, h) => ({ k, v: bin[h]! })).sort((a, b) => b.v - a.v);
      results.push({
        clauseIndex: indices[i]!,
        tentative: bin[0]!,
        context: bin[1]!,
        exclusion: bin[2]!,
        requirement: bin[3]!,
        winner: pairs[0]!.k,
      });
    }

    return results;
  }

  async run(
    review: Review,
    clauseEmbeddings: Map<number, Float32Array>,
    allClauseRoutes: Map<number, { decision: DecisionKey; score: number; margin: number; label: string }>,
    cleanSpansInput: Map<number, SourceSpan>,
    config: NeuralConfig,
    options: { scoreAllClauses?: boolean; onProgress?: (ev: NeuralProgressEvent) => void } = {},
  ): Promise<Stage2Output> {
    const t0 = performance.now();
    await this.load(options.onProgress);

    const clauses = review.clauses ?? [];
    if (!this.model || !this.tokenizer || clauses.length === 0) {
      return {
        demotions: [],
        exclusions: [],
        rescues: [],
        conflicts: [],
        clauseScores: [],
        elapsedMs: Math.round(performance.now() - t0),
      };
    }

    options.onProgress?.({ stage: 'nli', modelId: this.modelId, status: 'Checking clause roles & conflicts...' });

    const cleanSpans = new Map<number, SourceSpan>();
    for (let i = 0; i < clauses.length; i++) {
      cleanSpans.set(i, cleanSpansInput.get(i) ?? stripSpeakerSpan(clauses[i]!, review.speakers));
    }

    const confirmedFindings = review.findings.filter(
      (f) => f.label === 'confirmed' && f.kind !== 'missing' && f.kind !== 'exclusion' && !f.dismissed && !f.userConfirmed,
    );

    const targetClauseSet = new Set<number>();
    const findingToClause = new Map<string, number>();

    for (const f of confirmedFindings) {
      const match = clauseForFinding(f, clauses);
      if (match && (cleanSpans.get(match.index)?.text.length ?? 0) >= MIN_SUBSTANTIVE_CHARS) {
        targetClauseSet.add(match.index);
        findingToClause.set(f.id, match.index);
      }
    }

    for (let i = 0; i < clauses.length; i++) {
      const c = clauses[i]!;
      const cleanText = cleanSpans.get(i)?.text ?? '';
      if (cleanText.length < MIN_SUBSTANTIVE_CHARS) continue;
      if (options.scoreAllClauses) {
        targetClauseSet.add(i);
        continue;
      }
      if (c.role === 'unresolved' || c.role === 'request' || c.role === 'exclusion') {
        targetClauseSet.add(i);
      }
    }

    const targetIndices = [...targetClauseSet].sort((a, b) => a - b);
    const clauseScores = await this.scoreClauses(cleanSpans, targetIndices);
    const scoreByClause = new Map(clauseScores.map((s) => [s.clauseIndex, s]));

    // 2A. Downward demotions ONLY (Stage 0 Confirmed -> Unclear).
    //     Requires high confidence + clear margin over requirement; never demotes
    //     explicit obligation clauses ("must sign off") as context unless Stage 0 itself marked the clause context.
    const demotions: NeuralDemotion[] = [];
    for (const f of confirmedFindings) {
      const cIdx = findingToClause.get(f.id);
      if (cIdx === undefined) continue;
      const sc = scoreByClause.get(cIdx);
      if (!sc) continue;
      const clause = clauses[cIdx]!;
      const cleanText = cleanSpans.get(cIdx)?.text ?? clause.text;

      if (sc.winner === 'requirement') continue;
      const winnerScore = sc[sc.winner];
      if (sc.winner === 'context' && clause.role !== 'context' && STRONG_OBLIGATION_RE.test(cleanText)) {
        continue;
      }
      const marginNeeded = clause.role === 'context' && sc.winner === 'context' ? 0.15 : 0.25;
      if (winnerScore >= config.nliDemoteThreshold && winnerScore - sc.requirement >= marginNeeded) {
        demotions.push({
          findingId: f.id,
          suggestedRole: sc.winner,
          score: winnerScore,
          hypothesis: NLI_HYPOTHESES[sc.winner],
        });
      }
    }

    // 2B. Missed exclusions & 2C. Uncovered/under-covered requirement rescues.
    const exclusions: NeuralExclusionCandidate[] = [];
    const rescues: NeuralRescueCandidate[] = [];

    for (const sc of clauseScores) {
      const clause = clauses[sc.clauseIndex]!;
      const span = cleanSpans.get(sc.clauseIndex)!;
      if (span.text.length < MIN_SUBSTANTIVE_CHARS) continue;
      if (GREETING_OR_SIGN_OFF_RE.test(span.text)) continue;

      // Safety rule 4: rules beat AI on context, tentative, and question clauses.
      if (clause.role === 'context' || clause.role === 'tentative' || clause.role === 'question') {
        continue;
      }

      // 2B: Missed exclusion (or dropped second half of a compound exclusion clause).
      const exclCov = coveredCharFraction(span, review.findings, (f) => f.kind === 'exclusion');
      if (
        exclCov < EXCLUSION_MAX_COVERAGE_RATIO &&
        sc.winner === 'exclusion' &&
        sc.exclusion >= config.nliExclusionThreshold &&
        sc.exclusion - sc.requirement >= 0.10
      ) {
        exclusions.push({
          clauseIndex: sc.clauseIndex,
          span,
          score: sc.exclusion,
        });
        continue;
      }

      // Safety rule 4: never turn a Stage 0 exclusion clause into a rescued requirement.
      if (clause.role === 'exclusion') continue;

      // Skip pure self-introductions with no requirement verb ("I run a bakery in Pune").
      if (SELF_INTRO_RE.test(span.text) && !REQUIREMENT_ACTION_RE.test(span.text)) continue;

      // 2C: Uncovered or heavily under-covered requirement clause (< 40% covered by Stage 0).
      const covRatio = coveredCharFraction(span, review.findings);
      const uncoveredChars = Math.round(span.text.length * (1 - covRatio));
      if (covRatio < RESCUE_MAX_COVERAGE_RATIO && uncoveredChars >= RESCUE_MIN_UNCOVERED_CHARS) {
        const secondBest = Math.max(sc.context, sc.tentative, sc.exclusion);
        if (
          sc.winner === 'requirement' &&
          sc.requirement >= config.nliRequirementThreshold &&
          sc.requirement - secondBest >= 0.18 &&
          sc.context <= config.nliMaxContextForRescue
        ) {
          const routed = allClauseRoutes.get(sc.clauseIndex);
          const decision: DecisionKey =
            routed && routed.score >= config.routerMinScore && routed.decision !== 'exclusions'
              ? routed.decision
              : 'features';
          rescues.push({
            clauseIndex: sc.clauseIndex,
            span,
            decision,
            requirementScore: sc.requirement,
            contextScore: sc.context,
            routeScore: routed?.score ?? 0,
          });
        }
      }
    }

    // 2D. Semantic conflict detection on MiniLM-filtered, speaker-stripped clause pairs.
    const conflictCandidates: { i: number; j: number; sim: number; decision: DecisionKey; crossOnly: boolean }[] = [];
    const eligibleIndices = clauses
      .map((c, i) => ({ c, i, text: cleanSpans.get(i)?.text ?? '' }))
      .filter(
        ({ c, text }) =>
          text.length >= MIN_SUBSTANTIVE_CHARS &&
          !GREETING_OR_SIGN_OFF_RE.test(text) &&
          c.role !== 'context' &&
          c.role !== 'tentative' &&
          c.role !== 'question',
      )
      .map(({ i }) => i);

    for (let a = 0; a < eligibleIndices.length; a++) {
      const i = eligibleIndices[a]!;
      const vi = clauseEmbeddings.get(i);
      if (!vi) continue;
      for (let b = a + 1; b < eligibleIndices.length; b++) {
        const j = eligibleIndices[b]!;
        const vj = clauseEmbeddings.get(j);
        if (!vj) continue;
        const sim = cosineSim(vi, vj);
        if (sim < CONFLICT_MIN_SIM_SAME_OR_EXCL) continue;

        const ri = allClauseRoutes.get(i);
        const rj = allClauseRoutes.get(j);
        const ci = clauses[i]!;
        const cj = clauses[j]!;
        const oneIsExclusion =
          ci.role === 'exclusion' ||
          cj.role === 'exclusion' ||
          scoreByClause.get(i)?.winner === 'exclusion' ||
          scoreByClause.get(j)?.winner === 'exclusion';
        const sameDecision = ri && rj && ri.decision === rj.decision;

        if (!oneIsExclusion && !sameDecision && sim < CONFLICT_MIN_SIM_CROSS_DECISION) continue;

        const decision: DecisionKey =
          sameDecision && ri
            ? ri.decision
            : ri && ri.decision !== 'exclusions'
              ? ri.decision
              : rj && rj.decision !== 'exclusions'
                ? rj.decision
                : 'features';
        conflictCandidates.push({ i, j, sim, decision, crossOnly: !oneIsExclusion && !sameDecision });
      }
    }

    conflictCandidates.sort((x, y) => y.sim - x.sim);
    const topPairs = conflictCandidates.slice(0, MAX_CONFLICT_PAIRS);

    const conflicts: NeuralConflictCandidate[] = [];
    if (topPairs.length > 0) {
      const premises: string[] = [];
      const hypotheses: string[] = [];
      for (const pair of topPairs) {
        const ti = cleanSpans.get(pair.i)!.text;
        const tj = cleanSpans.get(pair.j)!.text;
        premises.push(ti, tj);
        hypotheses.push(tj, ti);
      }

      const logits = await this.inferBatch(premises, hypotheses);
      const { contradiction } = this.labels;

      for (let p = 0; p < topPairs.length; p++) {
        const pair = topPairs[p]!;
        const probsAB = softmax(logits[p * 2]!);
        const probsBA = softmax(logits[p * 2 + 1]!);
        const contraAB = probsAB[contradiction]!;
        const contraBA = probsBA[contradiction]!;
        // Cross-decision pairs require strong bidirectional contradiction; exclusion/same-decision pairs use max.
        const score = pair.crossOnly ? Math.min(contraAB, contraBA) : Math.max(contraAB, contraBA);

        if (score >= config.nliConflictThreshold) {
          conflicts.push({
            decision: pair.decision,
            spanA: cleanSpans.get(pair.i)!,
            spanB: cleanSpans.get(pair.j)!,
            score,
            summary: `Conflicting statements about ${pair.decision}`,
          });
        }
      }
    }

    return {
      demotions,
      exclusions,
      rescues,
      conflicts,
      clauseScores,
      elapsedMs: Math.round(performance.now() - t0),
    };
  }

  async dispose(): Promise<void> {
    if (this.model) {
      await this.model.dispose();
      this.model = null;
    }
    this.tokenizer = null;
  }
}
