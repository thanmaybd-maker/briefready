/**
 * Stage 1: Semantic Router & Clause Embedder (`Xenova/all-MiniLM-L6-v2`, q8, 23.0 MB).
 *
 * Consumes the shared `ClauseContext[]` emitted by `src/engine/` so speaker
 * prefixes, commercial field labels (`Budget:`, `Turnover:`, `Payment:`), and
 * bounded antecedents are unified across rules and neural stages.
 */
import { classifyMonetaryRole } from '../engine/extract';
import { pipeline, type FeatureExtractionPipeline } from '@huggingface/transformers';
import type { ClauseContext, ClauseReading, DecisionKey, SourceSpan } from '../engine/types';
import { DECISION_ANCHORS } from './anchors';
import {
  DEFAULT_NEURAL_CONFIG,
  type NeuralConfig,
  type NeuralDecisionCandidate,
  type NeuralProgressEvent,
  type NeuralRouteSuggestion,
} from './types';

interface EmbeddedAnchor {
  decision: DecisionKey;
  label: string;
  vectors: Float32Array[];
}

export interface RankedRoute {
  decision: DecisionKey;
  score: number;
  margin: number;
  label: string;
  secondDecision?: DecisionKey;
  secondScore?: number;
  abstained: boolean;
  abstainReason?: string;
  top2?: NeuralDecisionCandidate[];
}

export interface Stage1Output {
  routes: NeuralRouteSuggestion[];
  /** Top-2 decision candidates, scores, margin, and abstention status per clause index. */
  allClauseRoutes: Map<number, RankedRoute>;
  /** L2-normalized embedding vector per clause index. */
  clauseEmbeddings: Map<number, Float32Array>;
  /** Speaker-stripped exact SourceSpan per clause index. */
  cleanSpans: Map<number, SourceSpan>;
  /** Actual text fed to Stage 1 & Stage 2 per clause index (target alone or bounded context). */
  modelInputs: Map<number, string>;
  elapsedMs: number;
}

export const MAX_CONTEXT_CHARS = 160;

function dot(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i]! * b[i]!;
  return sum;
}

export function cosineSim(a: Float32Array, b: Float32Array): number {
  return dot(a, b);
}

/** Matches chat timestamps & speaker headers like "[10:02] Anita (Owner, Zest Fitness): " or "Vikram: ". */
const CHAT_HEADER_RE = /^(?:\[\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]m)?(?:,\s*\d{1,2}[/-]\d{1,2}[/-]\d{2,4})?\]\s*)?(?:[A-Z][a-zA-Z.'-]*(?:\s+[A-Z][a-zA-Z.'-]*){0,2}(?:\s*\([^)]{1,45}\))?\s*:\s*)/;
const PRESERVED_FIELD_LABEL_RE = /^(?:budget|turnover|revenue|sales|income|profit|rent|salary|expenses|payment|payments|deadline|timeline|pages|scope|features|platform|hosting|content|design|goal|deliverables|requirements|project|pricing|format|export|terms|billing|deposit|advance|installment|instalment|not needed|out of scope|excluded)\s*:/i;

const NON_PROJECT_MONEY_LABEL_RE = /^(?:turnover|revenue|sales|income|profit|valuation|funding|rent|salary|expenses)$/i;
const NON_PROJECT_MONEY_TEXT_RE = /\b(?:turnover|revenue|annual\s+sales|monthly\s+sales|sales\s+last|income|profit|valuation|funding|monthly\s+rent|rent\s+is|salary|salaries|payroll|operating\s+cost|overhead|expenses?)\b/i;
const PROJECT_BUDGET_EXPLICIT_RE = /\b(?:project\s+budget|our\s+budget|total\s+budget|budget\s*:|price\s+cap|spend\s+up\s+to)\b/i;

const BILLING_LABEL_RE = /^(?:payment|payments|billing|invoicing|invoice|deposit|advance|installment|instalment|terms)$/i;
const BILLING_TERMS_TEXT_RE = /\b(?:half\s+on\s+signing|on\s+signing|at\s+kickoff|on\s+handover|on\s+delivery|on\s+completion|on\s+sign-?off|payment\s+shall\s+be\s+made|paid\s+(?:quarterly|monthly|weekly|in\s+install?ments|in\s+milestones)|\d+%\s+(?:advance|upfront|deposit|before\s+work|on\s+signing|on\s+delivery|on\s+completion)|net\s*(?:15|30|45|60)|retainer\s+invoice)\b/i;
const USER_PAYMENT_EVIDENCE_RE = /\b(?:(?:customers?|users?|visitors?|buyers?|clients?|guests?|students?|patients?|members?|shoppers?|diners?)\s+(?:can\s+|should\s+|must\s+|will\s+|be\s+able\s+to\s+)?(?:pay|checkout|check\s+out|purchase|buy)|online\s+payments?|at\s+checkout|payment\s+gateway|stripe|razorpay|paypal|upi\s+checkout)\b/i;

const BARE_FORMAT_QUALIFIER_RE = /^(?:pdf|csv|xlsx|excel|json|xml|png|svg|mp3|mp4|html|docx)\s+only[.!?]?$/i;

/**
 * Strip leading speaker/timestamp prefix (fallback when `clauseContexts` is absent)
 * while preserving field labels (`Budget:`, `Turnover:`, `Payment:`) and exact UTF-16 offsets.
 */
export function stripSpeakerSpan(clause: ClauseReading, speakers: SourceSpan[]): SourceSpan {
  let start = clause.start;
  let end = clause.end;
  let text = clause.text;

  for (const sp of speakers) {
    if (sp.start <= start && sp.end > start && sp.end < end) {
      const cut = sp.end - start;
      start = sp.end;
      text = text.slice(cut);
      break;
    }
  }

  if (!PRESERVED_FIELD_LABEL_RE.test(text)) {
    const headerMatch = CHAT_HEADER_RE.exec(text);
    if (headerMatch && headerMatch[0].length < text.length) {
      const cut = headerMatch[0].length;
      start += cut;
      text = text.slice(cut);
    }
  }

  const bulletMatch = /^[-*•]\s+/.exec(text);
  if (bulletMatch && bulletMatch[0].length < text.length) {
    const cut = bulletMatch[0].length;
    start += cut;
    text = text.slice(cut);
  }

  const leadingWs = text.length - text.trimStart().length;
  if (leadingWs > 0) {
    start += leadingWs;
    text = text.slice(leadingWs);
  }
  const trailingWs = text.length - text.trimEnd().length;
  if (trailingWs > 0) {
    end -= trailingWs;
    text = text.slice(0, text.length - trailingWs);
  }

  return { doc: 'request', start, end, text };
}

/**
 * Prefer the single-parser `ClauseContext.cleanSpan` emitted by `src/engine/` whenever it
 * sits inside `clause`; fall back to `stripSpeakerSpan` for legacy reviews without contexts.
 */
export function resolveCleanSpan(
  clause: ClauseReading,
  clauseIndex: number,
  speakers: SourceSpan[],
  clauseContexts?: ClauseContext[],
): SourceSpan {
  const ctx = clauseContexts?.find((c) => c.clauseIndex === clauseIndex);
  if (
    ctx &&
    ctx.cleanSpan.start >= clause.start &&
    ctx.cleanSpan.end <= clause.end &&
    ctx.cleanSpan.start < ctx.cleanSpan.end
  ) {
    return ctx.cleanSpan;
  }
  return stripSpeakerSpan(clause, speakers);
}

/**
 * Build the text fed to Stage 1 and Stage 2.
 * Defaults strictly to `ctx.cleanSpan.text` so neighbours never donate facts to standalone clauses.
 * Adds one bounded antecedent prefix ONLY when `ctx.needsContext && ctx.antecedentSpan`.
 */
export function buildContextualModelInput(ctx: ClauseContext): string {
  const target = ctx.cleanSpan.text;
  if (!ctx.needsContext || !ctx.antecedentSpan) return target;
  const raw = ctx.antecedentSpan.text.trim();
  if (!raw) return target;

  let bounded = raw;
  if (raw.length > MAX_CONTEXT_CHARS) {
    const slice = raw.slice(0, MAX_CONTEXT_CHARS);
    const lastSpace = slice.lastIndexOf(' ');
    bounded = lastSpace > 0 ? slice.slice(0, lastSpace).trimEnd() : slice.trimEnd();
  }
  if (!bounded) return target;
  return `[Context: ${bounded}] ${target}`;
}

export function isNonProjectMoneyClause(text: string, fieldLabel?: string): boolean {
  if (fieldLabel && NON_PROJECT_MONEY_LABEL_RE.test(fieldLabel.trim())) return true;
  if (PROJECT_BUDGET_EXPLICIT_RE.test(text)) return false;
  // The rules' own reading of money decides too, so a fee, a past quote or a per-copy price is never
  // a budget on one path and a budget on the other.
  const role = classifyMonetaryRole(text, '', '', fieldLabel);
  if (role === 'turnover' || role === 'operating_cost' || role === 'installment' || role === 'other_price') return true;
  return NON_PROJECT_MONEY_TEXT_RE.test(text);
}

export function isBillingTermsClause(text: string, fieldLabel?: string): boolean {
  if (USER_PAYMENT_EVIDENCE_RE.test(text)) return false;
  if (fieldLabel && BILLING_LABEL_RE.test(fieldLabel.trim())) return true;
  return BILLING_TERMS_TEXT_RE.test(text);
}

export function routeIncompatibility(decision: DecisionKey, text: string, fieldLabel?: string): string | null {
  if (decision === 'budget' && isNonProjectMoneyClause(text, fieldLabel)) {
    return 'non_project_money';
  }
  if (
    (decision === 'acceptance' || decision === 'features' || decision === 'integrations' || decision === 'budget') &&
    isBillingTermsClause(text, fieldLabel)
  ) {
    return 'billing_terms';
  }
  if (decision === 'platform' && BARE_FORMAT_QUALIFIER_RE.test(text.trim())) {
    return 'bare_format_qualifier';
  }
  return null;
}

export function rankDecisionCandidates(
  candidates: NeuralDecisionCandidate[],
  text: string,
  fieldLabel: string | undefined,
  thresholds: { minScore: number; minMargin: number },
): RankedRoute {
  const nonProjectMoney = isNonProjectMoneyClause(text, fieldLabel);
  const filtered = candidates
    .filter((c) => !(nonProjectMoney && c.decision === 'budget'))
    .slice()
    .sort((a, b) => b.score - a.score);

  const pool = filtered.length > 0 ? filtered : candidates.slice().sort((a, b) => b.score - a.score);
  const top1 = pool[0] ?? { decision: 'features' as DecisionKey, score: 0, label: '' };
  const top2 = pool[1];
  const margin = top1.score - Math.max(0, top2?.score ?? 0);

  const incompat = routeIncompatibility(top1.decision, text, fieldLabel);
  if (incompat) {
    return {
      decision: top1.decision,
      score: top1.score,
      margin,
      label: top1.label,
      secondDecision: top2?.decision,
      secondScore: top2?.score,
      abstained: true,
      abstainReason: incompat,
      top2: pool.slice(0, 2),
    };
  }

  const belowScore = top1.score < thresholds.minScore;
  const belowMargin = margin < thresholds.minMargin;
  const abstained = belowScore || belowMargin;

  return {
    decision: top1.decision,
    score: top1.score,
    margin,
    label: top1.label,
    secondDecision: top2?.decision,
    secondScore: top2?.score,
    abstained,
    ...(abstained ? { abstainReason: belowScore ? 'low_score' : 'low_margin' } : {}),
    top2: pool.slice(0, 2),
  };
}

interface ProgressPayload {
  file?: string;
  status?: string;
  progress?: number;
  loaded?: number;
  total?: number;
}

export class Stage1Router {
  private extractor: FeatureExtractionPipeline | null = null;
  private loadingPromise: Promise<void> | null = null;
  private anchors: EmbeddedAnchor[] | null = null;
  private readonly modelId: string;

  constructor(modelId: string) {
    this.modelId = modelId;
  }

  async load(onProgress?: (ev: NeuralProgressEvent) => void): Promise<void> {
    if (this.extractor) return;
    if (this.loadingPromise) return this.loadingPromise;
    this.loadingPromise = (async () => {
      onProgress?.({ stage: 'router', modelId: this.modelId, status: 'Loading semantic router (MiniLM)...' });
      this.extractor = await pipeline('feature-extraction', this.modelId, {
        dtype: 'q8',
        progress_callback: (info: ProgressPayload) => {
          if (info.status === 'progress' && typeof info.progress === 'number') {
            onProgress?.({
              stage: 'router',
              modelId: this.modelId,
              status: 'Downloading semantic router...',
              progress: Math.round(info.progress),
              loadedBytes: info.loaded,
              totalBytes: info.total,
              ...(info.file ? { file: info.file } : {}),
            });
          }
        },
      });
      await this.ensureAnchors();
    })().finally(() => {
      this.loadingPromise = null;
    });
    return this.loadingPromise;
  }

  private async ensureAnchors(): Promise<void> {
    if (this.anchors || !this.extractor) return;
    const flatPhrases: string[] = [];
    for (const a of DECISION_ANCHORS) {
      for (const p of a.phrases) flatPhrases.push(p);
    }
    const tensor = await this.extractor(flatPhrases, { pooling: 'mean', normalize: true });
    const dim = tensor.dims[1] ?? 384;
    const data = tensor.data as Float32Array;

    const out: EmbeddedAnchor[] = [];
    let offset = 0;
    for (const a of DECISION_ANCHORS) {
      const vectors: Float32Array[] = [];
      for (let i = 0; i < a.phrases.length; i++) {
        vectors.push(new Float32Array(data.subarray(offset * dim, (offset + 1) * dim)));
        offset += 1;
      }
      out.push({ decision: a.decision, label: a.label, vectors });
    }
    this.anchors = out;
  }

  async run(
    clauses: ClauseReading[],
    speakers: SourceSpan[] = [],
    onProgress?: (ev: NeuralProgressEvent) => void,
    clauseContexts?: ClauseContext[],
    config: Pick<NeuralConfig, 'routerMinScore' | 'routerMinMargin'> = DEFAULT_NEURAL_CONFIG,
  ): Promise<Stage1Output> {
    const t0 = performance.now();
    await this.load(onProgress);
    if (!this.extractor || !this.anchors || clauses.length === 0) {
      return {
        routes: [],
        allClauseRoutes: new Map(),
        clauseEmbeddings: new Map(),
        cleanSpans: new Map(),
        modelInputs: new Map(),
        elapsedMs: Math.round(performance.now() - t0),
      };
    }

    onProgress?.({ stage: 'router', modelId: this.modelId, status: 'Routing unmapped clauses...' });

    const cleanSpans = new Map<number, SourceSpan>();
    const modelInputs = new Map<number, string>();
    const ctxByIndex = new Map<number, ClauseContext>();
    if (clauseContexts) {
      for (const c of clauseContexts) ctxByIndex.set(c.clauseIndex, c);
    }

    const texts: string[] = [];
    for (let i = 0; i < clauses.length; i++) {
      const sp = resolveCleanSpan(clauses[i]!, i, speakers, clauseContexts);
      cleanSpans.set(i, sp);
      const ctx = ctxByIndex.get(i);
      const modelInput = ctx && ctx.cleanSpan.start === sp.start && ctx.cleanSpan.end === sp.end
        ? buildContextualModelInput(ctx)
        : sp.text;
      modelInputs.set(i, modelInput);
      texts.push(modelInput || ' ');
    }

    const BATCH_SIZE = 32;
    const clauseEmbeddings = new Map<number, Float32Array>();
    const allClauseRoutes = new Map<number, RankedRoute>();
    const routes: NeuralRouteSuggestion[] = [];
    const thresholds = { minScore: config.routerMinScore, minMargin: config.routerMinMargin };

    for (let start = 0; start < texts.length; start += BATCH_SIZE) {
      const slice = texts.slice(start, start + BATCH_SIZE);
      const tensor = await this.extractor(slice, { pooling: 'mean', normalize: true });
      const dim = tensor.dims[1] ?? 384;
      const data = tensor.data as Float32Array;

      for (let local = 0; local < slice.length; local++) {
        const idx = start + local;
        const span = cleanSpans.get(idx)!;
        const vec = new Float32Array(data.subarray(local * dim, (local + 1) * dim));
        clauseEmbeddings.set(idx, vec);

        if (span.text.length < 6) continue;

        const candidates: NeuralDecisionCandidate[] = [];
        for (const anchor of this.anchors) {
          let maxPhraseSim = -1;
          for (const av of anchor.vectors) {
            const s = dot(vec, av);
            if (s > maxPhraseSim) maxPhraseSim = s;
          }
          candidates.push({ decision: anchor.decision, score: maxPhraseSim, label: anchor.label });
        }

        const ctx = ctxByIndex.get(idx);
        const ranked = rankDecisionCandidates(candidates, span.text, ctx?.fieldLabel, thresholds);
        allClauseRoutes.set(idx, ranked);
        routes.push({
          clauseIndex: idx,
          clauseText: span.text,
          span,
          decision: ranked.decision,
          score: ranked.score,
          margin: ranked.margin,
          anchorLabel: ranked.label,
          secondDecision: ranked.secondDecision,
          secondScore: ranked.secondScore,
          abstained: ranked.abstained,
          ...(ranked.abstainReason ? { abstainReason: ranked.abstainReason } : {}),
        });
      }
    }

    return {
      routes,
      allClauseRoutes,
      clauseEmbeddings,
      cleanSpans,
      modelInputs,
      elapsedMs: Math.round(performance.now() - t0),
    };
  }

  /** Embeds arbitrary texts using the loaded MiniLM ONNX model (L2-normalized vectors). */
  async embedTexts(texts: string[], onProgress?: (ev: NeuralProgressEvent) => void): Promise<Float32Array[]> {
    await this.load(onProgress);
    if (!this.extractor || texts.length === 0) return [];
    const BATCH_SIZE = 32;
    const out: Float32Array[] = [];
    for (let start = 0; start < texts.length; start += BATCH_SIZE) {
      const slice = texts.slice(start, start + BATCH_SIZE).map((t) => t.trim() || ' ');
      const tensor = await this.extractor(slice, { pooling: 'mean', normalize: true });
      const dim = tensor.dims[1] ?? 384;
      const data = tensor.data as Float32Array;
      for (let i = 0; i < slice.length; i++) {
        out.push(new Float32Array(data.subarray(i * dim, (i + 1) * dim)));
      }
    }
    return out;
  }

  async dispose(): Promise<void> {
    if (this.extractor) {
      await this.extractor.dispose();
      this.extractor = null;
    }
    this.anchors = null;
  }
}
