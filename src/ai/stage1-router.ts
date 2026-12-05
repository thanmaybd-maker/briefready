/**
 * Stage 1: Semantic Router & Clause Embedder (`Xenova/all-MiniLM-L6-v2`, q8, 23.0 MB).
 *
 * Strips chat speaker prefixes before embedding so WhatsApp timestamps and
 * sender names never inflate cosine similarity between unrelated lines.
 */
import { pipeline, type FeatureExtractionPipeline } from '@huggingface/transformers';
import type { ClauseReading, DecisionKey, SourceSpan } from '../engine/types';
import { DECISION_ANCHORS } from './anchors';
import type { NeuralProgressEvent, NeuralRouteSuggestion } from './types';

interface EmbeddedAnchor {
  decision: DecisionKey;
  label: string;
  vectors: Float32Array[];
}

export interface Stage1Output {
  routes: NeuralRouteSuggestion[];
  /** Best decision + cosine score for every clause index (even below route threshold). */
  allClauseRoutes: Map<number, { decision: DecisionKey; score: number; margin: number; label: string }>;
  /** L2-normalized embedding vector per clause index. */
  clauseEmbeddings: Map<number, Float32Array>;
  /** Speaker-stripped exact SourceSpan per clause index. */
  cleanSpans: Map<number, SourceSpan>;
  elapsedMs: number;
}

function dot(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i]! * b[i]!;
  return sum;
}

export function cosineSim(a: Float32Array, b: Float32Array): number {
  return dot(a, b);
}

/** Matches chat timestamps & speaker headers like "[10:02] Anita (Owner, Zest Fitness): " or "Vikram: ". */
const CHAT_HEADER_RE = /^(?:\[\d{1,2}:\d{2}(?:\s*[ap]m)?\]\s*)?(?:[A-Z][a-zA-Z.'-]*(?:\s+[A-Z][a-zA-Z.'-]*){0,2}(?:\s*\([^)]{1,45}\))?\s*:\s*)/;

/**
 * Strip leading speaker/timestamp prefix (from `review.speakers` or chat header regex)
 * while preserving exact UTF-16 character offsets in `request`.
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

  const headerMatch = CHAT_HEADER_RE.exec(text);
  if (headerMatch && headerMatch[0].length < text.length) {
    const cut = headerMatch[0].length;
    start += cut;
    text = text.slice(cut);
  }

  // Strip leading bullet markers ("- ", "* ") from offsets so spans match clean prose.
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

interface ProgressPayload {
  status?: string;
  progress?: number;
  loaded?: number;
  total?: number;
}

export class Stage1Router {
  private extractor: FeatureExtractionPipeline | null = null;
  private anchors: EmbeddedAnchor[] | null = null;
  private readonly modelId: string;

  constructor(modelId: string) {
    this.modelId = modelId;
  }

  async load(onProgress?: (ev: NeuralProgressEvent) => void): Promise<void> {
    if (this.extractor) return;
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
          });
        }
      },
    });
    await this.ensureAnchors();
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
  ): Promise<Stage1Output> {
    const t0 = performance.now();
    await this.load(onProgress);
    if (!this.extractor || !this.anchors || clauses.length === 0) {
      return {
        routes: [],
        allClauseRoutes: new Map(),
        clauseEmbeddings: new Map(),
        cleanSpans: new Map(),
        elapsedMs: Math.round(performance.now() - t0),
      };
    }

    onProgress?.({ stage: 'router', modelId: this.modelId, status: 'Routing unmapped clauses...' });

    const cleanSpans = new Map<number, SourceSpan>();
    const texts: string[] = [];
    for (let i = 0; i < clauses.length; i++) {
      const sp = stripSpeakerSpan(clauses[i]!, speakers);
      cleanSpans.set(i, sp);
      texts.push(sp.text || ' ');
    }

    const tensor = await this.extractor(texts, { pooling: 'mean', normalize: true });
    const dim = tensor.dims[1] ?? 384;
    const data = tensor.data as Float32Array;

    const clauseEmbeddings = new Map<number, Float32Array>();
    const allClauseRoutes = new Map<number, { decision: DecisionKey; score: number; margin: number; label: string }>();
    const routes: NeuralRouteSuggestion[] = [];

    for (let idx = 0; idx < clauses.length; idx++) {
      const span = cleanSpans.get(idx)!;
      const vec = new Float32Array(data.subarray(idx * dim, (idx + 1) * dim));
      clauseEmbeddings.set(idx, vec);

      if (span.text.length < 6) continue;

      let bestDecision: DecisionKey = 'features';
      let bestLabel = '';
      let bestScore = -1;
      let secondScore = -1;

      for (const anchor of this.anchors) {
        let maxPhraseSim = -1;
        for (const av of anchor.vectors) {
          const s = dot(vec, av);
          if (s > maxPhraseSim) maxPhraseSim = s;
        }
        if (maxPhraseSim > bestScore) {
          secondScore = bestScore;
          bestScore = maxPhraseSim;
          bestDecision = anchor.decision;
          bestLabel = anchor.label;
        } else if (maxPhraseSim > secondScore) {
          secondScore = maxPhraseSim;
        }
      }

      const margin = bestScore - Math.max(0, secondScore);
      allClauseRoutes.set(idx, { decision: bestDecision, score: bestScore, margin, label: bestLabel });
      routes.push({
        clauseIndex: idx,
        clauseText: span.text,
        span,
        decision: bestDecision,
        score: bestScore,
        margin,
        anchorLabel: bestLabel,
      });
    }

    return { routes, allClauseRoutes, clauseEmbeddings, cleanSpans, elapsedMs: Math.round(performance.now() - t0) };
  }

  async dispose(): Promise<void> {
    if (this.extractor) {
      await this.extractor.dispose();
      this.extractor = null;
    }
    this.anchors = null;
  }
}
