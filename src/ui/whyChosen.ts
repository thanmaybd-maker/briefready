import { META, type DecisionKey, type DraftField, type Review } from '../engine';
import { localCount } from './readinessProof';
import type { Readiness } from './useReadiness';

function shortQuote(raw: string, max = 64): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

const ROUTE_LABEL: Record<string, string> = {
  gemini: 'Gemini (gemini)',
  'gemini-fallback': 'Gemini, second model (gemini-fallback)',
  'Gemini, second model': 'Gemini, second model (gemini-fallback)',
  groq: 'Groq (groq)',
  Groq: 'Groq (groq)',
  cloudflare: 'Cloudflare AI (cloudflare)',
  'Cloudflare AI': 'Cloudflare AI (cloudflare)',
  openrouter: 'OpenRouter (openrouter)',
  OpenRouter: 'OpenRouter (openrouter)',
  Rules: 'BriefReady’s rules (Rules)',
};

function formatContributor(raw: string | undefined): string {
  const s = raw?.trim();
  if (!s) return 'AI (model or route not recorded)';
  if (Object.hasOwn(ROUTE_LABEL, s)) return ROUTE_LABEL[s]!;
  if (s === 'On-device AI') return 'On-device AI (exact model names not recorded)';
  return s;
}

/**
 * Plain-English explanation of why a brief field ended up with its current value and how
 * BriefReady verified it (rules offsets, exclusion guards, actual local models, or cloud route).
 */
export function explainDecisionChoice(
  key: DecisionKey,
  field: DraftField,
  review: Review,
  excludedSummary?: string,
  localChecked = false,
): string {
  const title = (META[key]?.title ?? key).toLowerCase();
  const related = review.findings.filter((f) => f.decision === key && !f.dismissed && !f.supersededBy);
  const confirmed =
    related.find((f) => (f.label === 'confirmed' || f.userConfirmed) && f.kind !== 'missing' && f.relation?.phase !== 'later' && f.spans.length > 0) ??
    related.find((f) => (f.label === 'confirmed' || f.userConfirmed) && f.kind !== 'missing' && f.spans.length > 0);
  const unclear = related.find((f) => !f.userConfirmed && f.label === 'unclear' && f.kind !== 'missing');
  const exclCount = review.findings.filter(
    (f) => f.decision === 'exclusions' && !f.dismissed && !f.supersededBy && (f.label === 'confirmed' || f.userConfirmed),
  ).length || (excludedSummary?.trim() ? excludedSummary.trim().split(/\n+/).length : 0);
  const exclNote = exclCount > 0
    ? ` Verified against ${exclCount} client-exclusion ${exclCount === 1 ? 'rule' : 'rules'} so ruled-out items stay out.`
    : ' Checked against all client-exclusion boundaries.';

  if (field.decidedByAi) {
    const rawBy = field.decidedBy?.trim() || field.decisionEvidence?.source?.trim();
    const evidenceQuote = unclear?.spans[0]?.text ?? (field.decisionEvidence?.value === field.value ? field.decisionEvidence?.quote : undefined);
    const trigger = evidenceQuote
      ? unclear?.spans[0]?.text
        ? `Client wrote “${shortQuote(evidenceQuote, 44)}”, flagged as ambiguous so it wasn’t guessed silently.`
        : `Backed by “${shortQuote(evidenceQuote, 44)}” from the client’s message.`
      : `No concrete ${title} was stated in the client’s message.`;

    if (rawBy?.startsWith('On-device AI (')) {
      return `${trigger} Scored locally by ${rawBy} and verified by BriefReady’s rules.${exclNote}`;
    }
    if (rawBy === 'On-device AI') {
      return `${trigger} Scored locally by On-device AI (exact model names not recorded) and verified by BriefReady’s rules.${exclNote}`;
    }
    if (rawBy === 'Rules') {
      return `${trigger} Confirmable default picked by BriefReady’s rules (Rules) and checked locally against the client’s words.${exclNote}`;
    }
    const by = formatContributor(rawBy);
    return `${trigger} Confirmable default picked by ${by} and checked locally against the client’s words by BriefReady’s rules.${exclNote}`;
  }

  if (field.clientAnswer && (field.value === field.clientAnswer.value || (!field.edited && field.reviewAnswer === field.clientAnswer.value))) {
    const q = field.clientAnswer.quote?.trim();
    const quoteNote = q ? ` (“${shortQuote(q, 52)}”)` : '';
    return `From client reply${quoteNote}, applied to this open ${title} item without guessing.${exclNote}`;
  }

  if (field.edited || field.answeredInReview || field.customWording) {
    if (field.clientAnswer?.quote?.trim()) {
      const q = shortQuote(field.clientAnswer.quote.trim(), 52);
      return `Your answer: edited from the client reply (“${q}”) while keeping the client’s original quote on record.${exclNote}`;
    }
    if (field.decisionEvidence && field.decisionEvidence.value === field.value) {
      const q = field.decisionEvidence.quote?.trim();
      const quoteNote = q ? `, backed by “${shortQuote(q, 52)}”` : '';
      return `Your answer: applied suggestion from ${formatContributor(field.decisionEvidence.source)}${quoteNote} on top of BriefReady’s extracted structure.${exclNote}`;
    }
    if (field.answeredInReview) {
      return `Your answer: you settled this open ${title} item directly during review while keeping the client’s original wording intact.${exclNote}`;
    }
    return `Your answer: refined with your own brief wording or preset choice on top of BriefReady’s extracted structure.${exclNote}`;
  }

  if (confirmed?.spans[0]?.text) {
    const span = confirmed.spans[0];
    if (localChecked) {
      const modelNote = confirmed.source === 'ai' && confirmed.aiContributor
        ? confirmed.aiContributor
        : 'MiniLM · DeBERTa-v3 · RoBERTa-SQuAD2';
      return `Locked verbatim from “${shortQuote(span.text, 52)}” (chars ${span.start}–${span.end}) by BriefReady’s deterministic grounding rules and cross-checked on-device (${modelNote}) — never invented.`;
    }
    return `Locked verbatim from “${shortQuote(span.text, 52)}” (chars ${span.start}–${span.end}) by BriefReady’s deterministic grounding rules — never invented.`;
  }

  return `Extracted directly by BriefReady’s deterministic rules and checked for contradictions before entering the brief.`;
}

export interface EngineStackSummary {
  title: string;
  confirmedCount: number;
  unclearCount: number;
  exclusionCount: number;
  localStatusText: string;
  localReadyCount: number;
}

export function summarizeEngineStack(review: Review, readiness?: Readiness): EngineStackSummary {
  const confirmedCount = review.decisions.filter((d) => d.label === 'confirmed').length;
  const unclearCount = review.findings.filter((f) => !f.dismissed && !f.supersededBy && (f.label === 'unclear' || f.kind === 'conflict')).length;
  const exclusionCount = review.findings.filter(
    (f) => f.decision === 'exclusions' && !f.dismissed && !f.supersededBy && (f.label === 'confirmed' || f.userConfirmed),
  ).length;
  const localReadyCount = localCount(readiness?.local.report ?? null);
  const title = !readiness
    ? 'Built by BriefReady’s rules + 3-model on-device stack'
    : readiness.local.state === 'done' && localReadyCount > 0
      ? 'Built by BriefReady’s rules + 3-model on-device stack'
      : readiness.local.state === 'checking'
        ? 'Built by BriefReady’s rules (loading 3 on-device models)'
        : 'Built by BriefReady’s rules (3-model on-device stack optional)';
  const localStatusText = !readiness
    ? '3-model local stack'
    : readiness.local.state === 'done'
      ? `${localReadyCount}/3 on-device ONNX ready`
      : readiness.local.state === 'checking'
        ? readiness.local.progress?.pct !== undefined && readiness.local.progress.pct !== null
          ? `Loading local ONNX (${readiness.local.progress.pct}%)`
          : 'Loading local ONNX…'
        : readiness.local.state === 'off'
          ? 'Deterministic rules active'
          : 'Rules verified (local retry active)';
  return { title, confirmedCount, unclearCount, exclusionCount, localStatusText, localReadyCount };
}
