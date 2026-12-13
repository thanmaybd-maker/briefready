/**
 * "Let AI decide": every open point always gets an answer.
 *
 * Tiers, each only for the points the tier before it could not answer well:
 * 1. The gateway in one batch call (Gemini, then the gateway's backup providers such as Groq or OpenRouter).
 * 2. Point by point through the gateway, when the deployed gateway predates batch mode.
 * 3. Chrome's built-in on-device model, when it is already downloaded.
 * 4. BriefReady's own rules, which always answer, with no network.
 *
 * Every AI answer is checked against the client's own words (fitsClient) before it can be used, so an
 * invented date, amount or service falls through to the next tier instead of reaching the brief.
 */
import { isClarification, laterEntries, launchFieldValue, projectScope, type DecisionKey, type Draft, type DraftQuestion, type Review } from '../engine';
import { proposalAllowed } from '../ai/proposal-audit';
import { DecideUnsupported, fetchDecisions, fetchSuggestions } from '../ai/cloud';
import { decideWithBrowserAi } from '../ai/browserAi';
import { localClient } from '../ai/localClient';
import type { LocalDecideQuestion, LocalDecideResult } from '../ai/types';
import { contradictsExclusion, fieldPresets, fitsClient, localSuggestions, PLACEHOLDER_RE, ruleAnswer, ruleReading, safeRuleAnswer } from './guide';

export interface DecidedItem {
  id: string;
  key: DecisionKey;
  answer: string;
  /** "Gemini", "Groq", "OpenRouter", "On-device AI", "Chrome AI" or "Rules". */
  source: string;
}

export type DecideStage = 'cloud' | 'cloud-each' | 'local' | 'browser' | 'rules';

export const STAGE_LABEL: Record<DecideStage, string> = {
  cloud: 'Checking with cloud AI',
  'cloud-each': 'Asking the AI point by point',
  local: 'Deciding with the on-device models',
  browser: 'Using Chrome’s built-in AI',
  rules: 'Filling in with BriefReady’s rules',
};

/** An answer a client who does not know could accept: no [blanks], no "ask the client" non-answers. */
export function usableAnswer(s: string): boolean {
  const t = s.trim();
  return Boolean(t) && !PLACEHOLDER_RE.test(t) && !/^(?:to be confirmed|advice needed|ask the client|not sure)\b/i.test(t) && !t.endsWith('?');
}

/** What the client ruled out, for checking answers against (confirmed exclusions + manual draft exclusions). */
export function excludedText(review: Review, draft?: Draft): string {
  const parts: string[] = [];
  if (draft) {
    const scope = projectScope(draft, review);
    for (const c of scope.exclusions) {
      const t = c.text.replace(/^Not included:\s*/i, '').trim();
      if (t) parts.push(t);
    }
  }
  for (const f of review.findings) {
    if (f.dismissed || f.supersededBy || f.kind === 'missing') continue;
    if (f.decision !== 'exclusions' && f.kind !== 'exclusion' && !f.isExclusion) continue;
    if (draft && (f.label === 'confirmed' || f.userConfirmed)) {
      const exField = draft.fields.find((x) => x.key === 'exclusions');
      if (exField?.edited) continue;
    }
    if (f.label === 'confirmed' || f.userConfirmed) {
      const line = [f.value, f.relation?.subject, ...f.spans.map((sp) => sp.text)].filter(Boolean).join(' ');
      if (line) parts.push(line);
    }
  }
  return parts.join('\n');
}

/**
 * Whether a proposal (a cloud addition, an on-device find) leaves alone everything the client ruled out:
 * with "No blog" in the request, "Blog with weekly tips" is never offered as something to add.
 */
export function respectsExclusions(text: string, review: Review, extra = '', draft?: Draft): boolean {
  return !contradictsExclusion(text, [excludedText(review, draft), extra].filter(Boolean).join('\n'));
}

/** Points "Let AI decide" may answer: open, not blank, tied to a decision, and not a clarification only the client can give. */
export function decidable(questions: DraftQuestion[]): DraftQuestion[] {
  return questions.filter((q) => q.included && q.text.trim() && q.decision !== null && !isClarification(q));
}

function settledContext(review: Review, draft?: Draft): string {
  const lines = new Map<string, string>();
  if (draft) {
    for (const f of draft.fields) {
      const lv = launchFieldValue(draft, f, review).trim();
      if (lv) lines.set(f.key, `${f.key}: ${lv}`);
    }
    const later = laterEntries(draft, review);
    if (later.length) {
      lines.set('later', `later (phase 2): ${later.map((l) => l.value).join('; ')}`);
    }
  } else {
    for (const f of review.findings) {
      if (!f.dismissed && !f.supersededBy && f.kind !== 'missing' && f.relation?.phase !== 'later' && (f.label === 'confirmed' || f.userConfirmed)) {
        lines.set(f.decision, `${f.decision}: ${f.value}`);
      }
    }
  }
  return [...lines.values()].join('\n').slice(0, 4_000);
}

function withTimeout(signal: AbortSignal, ms: number): AbortSignal {
  return AbortSignal.any([signal, AbortSignal.timeout(ms)]);
}

function buildLocalCandidates(key: DecisionKey, request: string, excluded: string, question: string): string[] {
  const raw = [
    ruleAnswer(key, request, question),
    ...localSuggestions(key, key === 'features' ? question || request : request, question),
    ...fieldPresets(key, request, excluded, question),
    safeRuleAnswer(key, request, excluded, question),
  ];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    const t = r.trim();
    if (!t || !usableAnswer(t)) continue;
    const checked = fitsClient(t, request, excluded, key);
    if (!checked || !usableAnswer(checked)) continue;
    const norm = checked.toLowerCase();
    if (seen.has(norm)) continue;
    seen.add(norm);
    out.push(checked);
  }
  return out;
}

function canUseLocalModels(): boolean {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') return false;
  return window.__BRIEFREADY_TEST_NO_LOCAL_AI__ !== true;
}

async function defaultLocalDecide(
  review: Review,
  questions: LocalDecideQuestion[],
  excluded: string,
  signal: AbortSignal,
): Promise<LocalDecideResult | null> {
  if (!canUseLocalModels() || !questions.length || signal.aborted) return null;
  try {
    const client = localClient();
    const res = await Promise.race([
      client.decide(review, questions, excluded),
      new Promise<null>((resolve) => {
        if (signal.aborted) { resolve(null); return; }
        signal.addEventListener('abort', () => resolve(null), { once: true });
      }),
    ]);
    return res;
  } catch {
    return null;
  }
}

export interface DecideOptions {
  cloud: boolean;
  draft?: Draft;
  signal?: AbortSignal;
  onStage?: (stage: DecideStage) => void;
  /** Test seams. */
  local?: (review: Review, questions: LocalDecideQuestion[], excluded: string, signal: AbortSignal) => Promise<LocalDecideResult | null>;
  browser?: typeof decideWithBrowserAi;
  batch?: typeof fetchDecisions;
  each?: typeof fetchSuggestions;
}

export async function decideOpenPoints(review: Review, questions: DraftQuestion[], opts: DecideOptions): Promise<DecidedItem[]> {
  const signal = opts.signal ?? new AbortController().signal;
  if (signal.aborted) return [];
  const allowed = proposalAllowed(review, opts.draft);
  const excluded = excludedText(review, opts.draft);
  const keyOf = (q: DraftQuestion): DecisionKey => q.decision ?? 'features';
  const out = new Map<string, DecidedItem>();
  const take = (q: DraftQuestion, raw: string | undefined, source: string) => {
    if (!raw || out.has(q.id)) return;
    const checked = fitsClient(raw, review.request, excluded, keyOf(q));
    if (checked && usableAnswer(checked) && allowed({ text: checked, decision: keyOf(q), question: q.text })) out.set(q.id, { id: q.id, key: keyOf(q), answer: checked, source });
  };
  const left = () => questions.filter((q) => !out.has(q.id));
  const asked = (qs: DraftQuestion[]) => qs.map((q) => ({ id: q.id, decision: keyOf(q), question: q.text }));

  if (opts.cloud && questions.length) {
    opts.onStage?.('cloud');
    let unsupported = false;
    try {
      const batchFn = opts.batch ?? fetchDecisions;
      const askedQs = asked(questions);
      const chunks: typeof askedQs[] = [];
      for (let i = 0; i < askedQs.length; i += 16) chunks.push(askedQs.slice(i, i + 16));
      for (const chunk of chunks) {
        if (signal.aborted) break;
        const { answers, provider } = await batchFn({ request: review.request, context: settledContext(review, opts.draft), questions: chunk }, withTimeout(signal, 22_000), undefined, { review, draft: opts.draft });
        for (const q of questions) take(q, answers.find((a) => a.id === q.id)?.answer, provider);
      }
    } catch (error) {
      unsupported = error instanceof DecideUnsupported;
    }
    if (unsupported && left().length && !signal.aborted) {
      opts.onStage?.('cloud-each');
      const each = opts.each ?? fetchSuggestions;
      const budget = withTimeout(signal, 20_000);
      const queue = [...left()];
      const worker = async () => {
        for (let q = queue.shift(); q && !budget.aborted; q = queue.shift()) {
          try {
            let source = 'AI';
            const options = await each({ request: review.request, question: q.text, decision: keyOf(q), currentValue: '' }, withTimeout(budget, 10_000), undefined, { review, draft: opts.draft }, name => { source = name; });
            for (const o of options) take(q, o, source);
          } catch {
            // The next tier answers it.
          }
        }
      };
      await Promise.all([worker(), worker(), worker()]);
    }
  }

  if (signal.aborted) return [];
  // The models only choose among checked options, so a point is sent to them only when there is a real
  // choice: two or more options, and no reading of the client's own words (a vague word read, a figure
  // kept) that already answers it. Everything else stays with the rules and is labelled as theirs.
  const readsClient = (q: DraftQuestion) => {
    const reading = ruleReading(keyOf(q), review.request, q.text);
    return Boolean(reading && fitsClient(reading, review.request, excluded, keyOf(q)));
  };
  const localQs: LocalDecideQuestion[] = left()
    .filter((q) => !readsClient(q))
    .map((q) => ({ id: q.id, decision: keyOf(q), question: q.text, candidates: buildLocalCandidates(keyOf(q), review.request, excluded, q.text) }))
    .filter((q) => q.candidates.length >= 2);
  if (localQs.length && !signal.aborted && (opts.local || canUseLocalModels())) {
    opts.onStage?.('local');
    const localRes = await (opts.local ?? defaultLocalDecide)(review, localQs, excluded, withTimeout(signal, 25_000));
    // Only credit 'On-device AI' when real neural inference actually ran (at least router + NLI), and only
    // for an answer that is one of the options the point was sent with.
    if (localRes && localRes.modelsUsed.includes('router') && localRes.modelsUsed.includes('nli')) {
      for (const q of localQs) {
        const ans = localRes.answers.find((a) => a.id === q.id);
        const pick = ans?.answer;
        const target = left().find((x) => x.id === q.id);
        const validQa = Boolean(localRes.modelsUsed.includes('qa') && ans?.fromQa && ans.qaSpan && review.request.includes(ans.qaSpan));
        if (target && pick && (q.candidates.includes(pick) || validQa)) {
          take(target, pick, validQa ? 'On-device AI (MiniLM, DeBERTa-v3, RoBERTa-SQuAD2)' : 'On-device AI (MiniLM, DeBERTa-v3)');
        }
      }
    }
  }

  if (left().length && !signal.aborted) {
    opts.onStage?.('browser');
    const answers = await (opts.browser ?? decideWithBrowserAi)(review.request, asked(left()), withTimeout(signal, 12_000));
    if (answers) for (const q of left()) take(q, answers.find((a) => a.id === q.id)?.answer, 'Chrome AI');
  }

  if (signal.aborted) return [];
  if (left().length) {
    opts.onStage?.('rules');
    for (const q of left()) {
      const answer = safeRuleAnswer(keyOf(q), review.request, excluded, q.text,
        text => allowed({ text, decision: keyOf(q), question: q.text }));
      out.set(q.id, { id: q.id, key: keyOf(q), answer, source: 'Rules' });
    }
  }

  return questions.map((q) => out.get(q.id)!).filter(Boolean);
}

/** The tag a decided field shows. */
export function decidedTag(source: string | undefined): string {
  if (!source) return 'Chosen by AI · check it';
  if (source === 'Rules') return 'Chosen by BriefReady’s rules · check it';
  return `Chosen by ${source} · check it`;
}
