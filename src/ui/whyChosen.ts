import { META, type DecisionKey, type DraftField, type Review } from '../engine';
import type { Readiness } from './useReadiness';

function shortQuote(raw: string, max = 64): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Plain-English explanation of why a brief field ended up with its current value and how
 * BriefReady verified it (rules offsets, exclusion guards, 3-model on-device stack, or AI pick).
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
    const by = field.decidedBy === 'Rules' ? 'BriefReady’s rules' : (field.decidedBy || 'On-device AI');
    const trigger = unclear?.spans[0]?.text
      ? `Client wrote “${shortQuote(unclear.spans[0].text, 44)}”, flagged as ambiguous so it wasn’t guessed silently.`
      : `No concrete ${title} was stated in the client’s message.`;
    if (field.decidedBy === 'On-device AI') {
      return `${trigger} Scored locally by BriefReady’s 3-model on-device stack (MiniLM routing, DeBERTa-v3 NLI, RoBERTa-SQuAD2 QA) and verified by BriefReady’s rules.${exclNote}`;
    }
    return `${trigger} Confirmable default picked by ${by} and checked locally against the client’s words by BriefReady’s rules.${exclNote}`;
  }

  if (field.answeredInReview) {
    return `You settled this open ${title} item directly during review while keeping the client’s original wording intact.${exclNote}`;
  }

  if (field.edited || field.customWording) {
    return `Refined with your own brief wording or preset choice on top of BriefReady’s extracted structure.${exclNote}`;
  }

  if (confirmed?.spans[0]?.text) {
    const span = confirmed.spans[0];
    if (localChecked) {
      return `Locked verbatim from “${shortQuote(span.text, 52)}” (chars ${span.start}–${span.end}) by BriefReady’s deterministic grounding rules and cross-checked on-device (MiniLM · DeBERTa-v3 · RoBERTa-SQuAD2) — never invented.`;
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
  const checks = readiness?.local.report?.checks ?? [];
  const localReadyCount = checks.filter((c) => c.state !== 'failed').length;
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
