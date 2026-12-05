/**
 * Stage 3: Unanswerable-Aware Exact-Span Extractor
 * (`onnx-community/roberta-base-squad2-ONNX`, q8, ~125.3 MB).
 *
 * Runs ONLY on Missing decision slots, computes the exact SQuAD 2.0
 * unanswerable margin (`bestSpanLogit - nullLogit` from token 0 `<s>`),
 * and maps every accepted answer back to exact UTF-16 character offsets in
 * `review.request` (rejecting spans inside Stage 0 context/tentative/exclusion clauses).
 */
import {
  AutoModelForQuestionAnswering,
  AutoTokenizer,
  type PreTrainedModel,
  type PreTrainedTokenizer,
} from '@huggingface/transformers';
import type { ClauseReading, DecisionKey, Review, SourceSpan } from '../engine/types';
import { QA_SLOT_PROMPTS } from './anchors';
import type { NeuralConfig, NeuralProgressEvent, NeuralSpanExtraction } from './types';

export interface Stage3Output {
  extractions: NeuralSpanExtraction[];
  /** Diagnostic raw scores for calibration in Phase 1 benchmark. */
  diagnostics: {
    decision: DecisionKey;
    rawAnswer: string;
    bestLogit: number;
    nullLogit: number;
    nullMargin: number;
    score: number;
    accepted: boolean;
  }[];
  elapsedMs: number;
}

interface ProgressPayload {
  status?: string;
  progress?: number;
  loaded?: number;
  total?: number;
}

const WEB_HEAD_RE = /\b(?:web ?sites?|site|app|application|portal|platform|store|shop|page|dashboard|extension|plugin|software|system|tool)\b/i;
const WEB_ONLY_SLOTS = new Set<DecisionKey>(['hosting', 'platform']);
const MAX_ANSWER_TOKENS = 18;

function isNonWebDeliverable(review: Review): boolean {
  const confirmed = review.findings.filter(
    (f) => f.decision === 'deliverable' && f.label === 'confirmed' && f.kind === 'item' && !f.dismissed,
  );
  if (confirmed.length === 0) return false;
  return !confirmed.some((f) => WEB_HEAD_RE.test(f.value));
}

function overlapsExistingOtherFinding(span: SourceSpan, targetDecision: DecisionKey, review: Review): boolean {
  return review.findings.some(
    (f) =>
      f.kind !== 'missing' &&
      !f.dismissed &&
      (f.decision !== targetDecision || f.facet === 'responsibility') &&
      f.spans.some((s) => s.start < span.end && span.start < s.end),
  );
}

function isInsideProtectedClause(start: number, end: number, clauses?: ClauseReading[]): boolean {
  if (!clauses?.length) return false;
  return clauses.some(
    (c) => (c.role === 'context' || c.role === 'tentative' || c.role === 'exclusion') && start < c.end && c.start < end,
  );
}

/**
 * Find the exact verbatim slice of `request` matching `rawAnswer`, preferring
 * occurrences outside Stage 0 context/tentative/exclusion clauses and closest to
 * the expected relative character position in the text.
 */
function locateVerbatimSpan(
  request: string,
  rawAnswer: string,
  approxCharPos: number,
  clauses?: ClauseReading[],
): SourceSpan | null {
  const cleaned = rawAnswer.trim().replace(/^[\s.,;:!?'"()[\]-]+|[\s.,;:!?'"()[\]-]+$/g, '');
  if (cleaned.length < 2) return null;

  const candidates: number[] = [];
  let idx = request.indexOf(cleaned);
  while (idx !== -1) {
    candidates.push(idx);
    idx = request.indexOf(cleaned, idx + 1);
  }

  // Case-insensitive fallback while preserving original request casing verbatim.
  if (candidates.length === 0) {
    const lowerReq = request.toLowerCase();
    const lowerAns = cleaned.toLowerCase();
    let ci = lowerReq.indexOf(lowerAns);
    while (ci !== -1) {
      candidates.push(ci);
      ci = lowerReq.indexOf(lowerAns, ci + 1);
    }
  }

  if (candidates.length === 0) return null;

  const allowed = candidates.filter((pos) => !isInsideProtectedClause(pos, pos + cleaned.length, clauses));
  const pool = allowed.length > 0 ? allowed : candidates;

  let bestPos = pool[0]!;
  let bestDist = Math.abs(bestPos - approxCharPos);
  for (const pos of pool) {
    const dist = Math.abs(pos - approxCharPos);
    if (dist < bestDist) {
      bestDist = dist;
      bestPos = pos;
    }
  }

  const end = bestPos + cleaned.length;
  const text = request.slice(bestPos, end);
  if (text.length === 0) return null;
  return { doc: 'request', start: bestPos, end, text };
}

export class Stage3Qa {
  private tokenizer: PreTrainedTokenizer | null = null;
  private model: PreTrainedModel | null = null;
  private readonly modelId: string;

  constructor(modelId: string) {
    this.modelId = modelId;
  }

  async load(onProgress?: (ev: NeuralProgressEvent) => void): Promise<void> {
    if (this.model && this.tokenizer) return;
    onProgress?.({ stage: 'qa', modelId: this.modelId, status: 'Loading span extractor (RoBERTa SQuAD2)...' });
    this.tokenizer = await AutoTokenizer.from_pretrained(this.modelId);
    this.model = await AutoModelForQuestionAnswering.from_pretrained(this.modelId, {
      dtype: 'q8',
      progress_callback: (info: ProgressPayload) => {
        if (info.status === 'progress' && typeof info.progress === 'number') {
          onProgress?.({
            stage: 'qa',
            modelId: this.modelId,
            status: 'Downloading span extractor...',
            progress: Math.round(info.progress),
            loadedBytes: info.loaded,
            totalBytes: info.total,
          });
        }
      },
    });
  }

  async run(
    review: Review,
    config: NeuralConfig,
    onProgress?: (ev: NeuralProgressEvent) => void,
  ): Promise<Stage3Output> {
    const t0 = performance.now();
    const missingSet = new Set(review.decisions.filter((d) => d.label === 'missing').map((d) => d.key));
    const nonWeb = isNonWebDeliverable(review);

    const prompts = QA_SLOT_PROMPTS.filter((p) => {
      if (!missingSet.has(p.decision)) return false;
      if (nonWeb && WEB_ONLY_SLOTS.has(p.decision)) return false;
      return true;
    });

    if (prompts.length === 0) {
      return { extractions: [], diagnostics: [], elapsedMs: Math.round(performance.now() - t0) };
    }

    await this.load(onProgress);
    if (!this.model || !this.tokenizer) {
      return { extractions: [], diagnostics: [], elapsedMs: Math.round(performance.now() - t0) };
    }

    onProgress?.({ stage: 'qa', modelId: this.modelId, status: 'Checking missing decisions for exact quotes...' });

    const request = review.request;
    const extractions: NeuralSpanExtraction[] = [];
    const diagnostics: Stage3Output['diagnostics'] = [];

    // Run all missing-slot questions in a single batched pass for low latency.
    const questions = prompts.map((p) => p.question);
    const contexts = prompts.map(() => request);
    const encoded = this.tokenizer(questions, {
      text_pair: contexts,
      padding: true,
      truncation: true,
      max_length: 384,
    });

    const out = (await this.model(encoded)) as {
      start_logits: { dims: number[]; data: Float32Array };
      end_logits: { dims: number[]; data: Float32Array };
    };

    const seqLen = out.start_logits.dims[1] ?? 0;
    const inputIdsAll = encoded.input_ids.data as BigInt64Array | Int32Array | number[];
    const attnAll = encoded.attention_mask.data as BigInt64Array | Int32Array | number[];
    const sepId = this.tokenizer.sep_token_id ?? 2;

    for (let b = 0; b < prompts.length; b++) {
      const prompt = prompts[b]!;
      const rowOffset = b * seqLen;
      const startLogits = out.start_logits.data.subarray(rowOffset, rowOffset + seqLen);
      const endLogits = out.end_logits.data.subarray(rowOffset, rowOffset + seqLen);

      const ids: number[] = [];
      let activeLen = seqLen;
      for (let t = 0; t < seqLen; t++) {
        ids.push(Number(inputIdsAll[rowOffset + t]));
        if (Number(attnAll[rowOffset + t]) === 0 && activeLen === seqLen) {
          activeLen = t;
        }
      }

      // RoBERTa format: <s> question </s> </s> context </s>
      const firstSep = ids.indexOf(sepId);
      let ctxStart = firstSep >= 0 ? firstSep + 1 : 1;
      while (ctxStart < activeLen && ids[ctxStart] === sepId) ctxStart += 1;
      const ctxEnd = activeLen - 1; // exclude trailing </s>

      const nullLogit = startLogits[0]! + endLogits[0]!;

      let bestLogit = -Infinity;
      let bestStart = ctxStart;
      let bestEnd = ctxStart;
      const topScores: number[] = [nullLogit];

      for (let i = ctxStart; i < ctxEnd; i++) {
        const sVal = startLogits[i]!;
        const limit = Math.min(i + MAX_ANSWER_TOKENS, ctxEnd);
        for (let j = i; j < limit; j++) {
          const score = sVal + endLogits[j]!;
          if (score > bestLogit) {
            bestLogit = score;
            bestStart = i;
            bestEnd = j;
          }
          if (score > nullLogit - 6) topScores.push(score);
        }
      }

      const nullMargin = bestLogit - nullLogit;
      // Softmax probability of the winning span relative to null + high-scoring spans.
      const maxS = Math.max(bestLogit, ...topScores);
      const denom = topScores.reduce((acc, v) => acc + Math.exp(v - maxS), 0);
      const spanProb = Number.isFinite(bestLogit) && denom > 0 ? Math.exp(bestLogit - maxS) / denom : 0;

      const rawAnswer =
        bestStart < ctxEnd
          ? this.tokenizer.decode(ids.slice(bestStart, bestEnd + 1), { skip_special_tokens: true }).trim()
          : '';

      const approxPos =
        ctxEnd > ctxStart ? Math.round(((bestStart - ctxStart) / Math.max(1, ctxEnd - ctxStart)) * request.length) : 0;

      const accepted =
        nullMargin >= config.qaMinNullMargin &&
        spanProb >= config.qaMinScore &&
        rawAnswer.length >= 2 &&
        rawAnswer.length <= config.qaMaxSpanChars;

      diagnostics.push({
        decision: prompt.decision,
        rawAnswer,
        bestLogit: Number(bestLogit.toFixed(2)),
        nullLogit: Number(nullLogit.toFixed(2)),
        nullMargin: Number(nullMargin.toFixed(2)),
        score: Number(spanProb.toFixed(3)),
        accepted,
      });

      if (!accepted) continue;

      const span = locateVerbatimSpan(request, rawAnswer, approxPos, review.clauses);
      if (!span) continue;
      // Never poach a handoff date ("Meena supplies photos by 3 Feb") into launch deadline
      // or steal a person/entity already bound to a different Stage 0 decision.
      if (isInsideProtectedClause(span.start, span.end, review.clauses)) continue;
      if (overlapsExistingOtherFinding(span, prompt.decision, review)) continue;

      extractions.push({
        decision: prompt.decision,
        span,
        score: spanProb,
        nullMargin,
        question: prompt.question,
      });
    }

    return { extractions, diagnostics, elapsedMs: Math.round(performance.now() - t0) };
  }

  async dispose(): Promise<void> {
    if (this.model) {
      await this.model.dispose();
      this.model = null;
    }
    this.tokenizer = null;
  }
}
