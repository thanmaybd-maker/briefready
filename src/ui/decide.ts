/**
 * "Let AI decide": every open point always gets an answer.
 *
 * Tiers, each only for the points the tier before it could not answer well:
 * 1. The gateway in one batch call (Gemini, then the gateway's backup providers such as Groq or OpenRouter).
 * 2. Point by point through the gateway, when the deployed gateway predates batch mode.
 * 3. Chrome's built-in on-device model, when it is already downloaded.
 * 4. BriefReady's own on-device models (topic + wording), choosing among the answers the rules checked.
 * 5. BriefReady's own rules, which always answer, with no network.
 *
 * A point answered by the rules is labelled "Rules" even when the on-device models were asked: only an
 * option the models actually chose is labelled "On-device AI".
 *
 * Every AI answer is checked against the client's own words (fitsClient) before it can be used, so an
 * invented date, amount or service falls through to the next tier instead of reaching the brief.
 */
import { isClarification, type DecisionKey, type DraftQuestion, type Review } from '../engine';
import { DecideUnsupported, fetchDecisions, fetchSuggestions } from '../ai/cloud';
import { decideWithBrowserAi } from '../ai/browserAi';
import type { LocalDecideInput, LocalDecideResult } from '../ai/types';
import { candidateAnswers, contradictsExclusion, fitsClient, PLACEHOLDER_RE, ruleReading, safeRuleAnswer } from './guide';

export interface DecidedItem {
  id: string;
  key: DecisionKey;
  answer: string;
  /** "Gemini", "Groq", "OpenRouter", "Chrome AI", "On-device AI" or "Rules". */
  source: string;
}

/** The label for an answer BriefReady's own on-device models chose. */
export const LOCAL_SOURCE = 'On-device AI';

export type DecideStage = 'cloud' | 'cloud-each' | 'browser' | 'local' | 'rules';

export const STAGE_LABEL: Record<DecideStage, string> = {
  cloud: 'Asking Gemini',
  'cloud-each': 'Asking the AI point by point',
  browser: 'Asking Chrome’s built-in AI',
  local: 'Using the on-device models',
  rules: 'Filling in with BriefReady’s rules',
};

/** How long the on-device models may take for one round of points before the rules answer them. */
export const LOCAL_DECIDE_TIMEOUT_MS = 15_000;

/** An answer a client who does not know could accept: no [blanks], no "ask the client" non-answers. */
export function usableAnswer(s: string): boolean {
  const t = s.trim();
  return Boolean(t) && !PLACEHOLDER_RE.test(t) && !/^(?:to be confirmed|advice needed|ask the client|not sure)\b/i.test(t) && !t.endsWith('?');
}

/** What the client ruled out, for checking answers against (value, subject and verbatim quote). */
export function excludedText(review: Review): string {
  return review.findings
    .filter((f) => f.decision === 'exclusions' && !f.dismissed && (f.label === 'confirmed' || f.userConfirmed))
    .map((f) => [f.value, f.relation?.subject, ...f.spans.map((sp) => sp.text)].filter(Boolean).join(' '))
    .join('\n');
}

/**
 * Whether a proposal (a cloud addition, an on-device find) leaves alone everything the client ruled out:
 * with "No blog" in the request, "Blog with weekly tips" is never offered as something to add.
 */
export function respectsExclusions(text: string, review: Review, extra = ''): boolean {
  return !contradictsExclusion(text, [excludedText(review), extra].filter(Boolean).join('\n'));
}

/** Points "Let AI decide" may answer: open, not blank, and not a clarification only the client can give. */
export function decidable(questions: DraftQuestion[]): DraftQuestion[] {
  return questions.filter((q) => q.included && q.text.trim() && !isClarification(q));
}

function settledContext(review: Review): string {
  return review.findings
    .filter((f) => !f.dismissed && f.kind !== 'missing' && (f.label === 'confirmed' || f.userConfirmed))
    .map((f) => `${f.decision}: ${f.value}`)
    .join('\n')
    .slice(0, 4_000);
}

function withTimeout(signal: AbortSignal, ms: number): AbortSignal {
  return AbortSignal.any([signal, AbortSignal.timeout(ms)]);
}

export interface DecideOptions {
  cloud: boolean;
  signal?: AbortSignal;
  onStage?: (stage: DecideStage) => void;
  /**
   * BriefReady's on-device models, when the page has them: null or a failure leaves every point to the
   * rules. Each point offered has at least two checked options.
   */
  local?: (input: LocalDecideInput, signal: AbortSignal) => Promise<LocalDecideResult | null>;
  /** Test seams. */
  browser?: typeof decideWithBrowserAi;
  batch?: typeof fetchDecisions;
  each?: typeof fetchSuggestions;
}

export async function decideOpenPoints(review: Review, questions: DraftQuestion[], opts: DecideOptions): Promise<DecidedItem[]> {
  const signal = opts.signal ?? new AbortController().signal;
  const excluded = excludedText(review);
  const keyOf = (q: DraftQuestion): DecisionKey => q.decision ?? 'features';
  const out = new Map<string, DecidedItem>();
  const take = (q: DraftQuestion, raw: string | undefined, source: string) => {
    if (!raw || out.has(q.id)) return;
    const checked = fitsClient(raw, review.request, excluded, keyOf(q));
    if (checked && usableAnswer(checked)) out.set(q.id, { id: q.id, key: keyOf(q), answer: checked, source });
  };
  const left = () => questions.filter((q) => !out.has(q.id));
  const asked = (qs: DraftQuestion[]) => qs.map((q) => ({ id: q.id, decision: keyOf(q), question: q.text }));

  if (opts.cloud && questions.length) {
    opts.onStage?.('cloud');
    let unsupported = false;
    try {
      const { answers, provider } = await (opts.batch ?? fetchDecisions)({ request: review.request, context: settledContext(review), questions: asked(questions) }, withTimeout(signal, 22_000));
      for (const q of questions) take(q, answers.find((a) => a.id === q.id)?.answer, provider);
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
            const options = await each({ request: review.request, question: q.text, decision: keyOf(q), currentValue: '' }, withTimeout(budget, 10_000));
            for (const o of options) take(q, o, 'AI'); // suggest mode does not say which model answered
          } catch {
            // The next tier answers it.
          }
        }
      };
      await Promise.all([worker(), worker(), worker()]);
    }
  }

  if (left().length && !signal.aborted) {
    opts.onStage?.('browser');
    const answers = await (opts.browser ?? decideWithBrowserAi)(review.request, asked(left()), withTimeout(signal, 12_000));
    if (answers) for (const q of left()) take(q, answers.find((a) => a.id === q.id)?.answer, 'Chrome AI');
  }

  if (left().length && opts.local && !signal.aborted) {
    // The options are the rules' own checked answers: the models choose, they never write. A point the
    // rules can answer from the client's own words (a vague word read, a figure kept) stays the rules'.
    const readsClient = (q: DraftQuestion) => {
      const reading = ruleReading(keyOf(q), review.request, q.text);
      return Boolean(reading && fitsClient(reading, review.request, excluded, keyOf(q)));
    };
    const offered = left()
      .filter((q) => !readsClient(q))
      .map((q) => ({ q, options: candidateAnswers(keyOf(q), review.request, excluded, q.text) }))
      .filter((o) => o.options.length >= 2);
    if (offered.length) {
      opts.onStage?.('local');
      try {
        const result = await opts.local(
          {
            request: review.request,
            clauses: (review.clauses ?? []).map((c) => c.text),
            questions: offered.map(({ q, options }) => ({ id: q.id, decision: keyOf(q), question: q.text, options })),
          },
          withTimeout(signal, LOCAL_DECIDE_TIMEOUT_MS),
        );
        for (const { q, options } of offered) {
          const pick = result?.answers.find((a) => a.id === q.id)?.answer;
          if (pick && options.includes(pick)) take(q, pick, LOCAL_SOURCE);
        }
      } catch {
        // The rules answer every point the models could not.
      }
    }
  }

  if (left().length) {
    opts.onStage?.('rules');
    for (const q of left()) {
      const answer = safeRuleAnswer(keyOf(q), review.request, excluded, q.text);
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
