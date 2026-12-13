/**
 * Browser client for BriefReady's Gemini layer. The key never reaches the browser: requests go to the
 * Cloudflare Worker named by VITE_REFINE_URL, or to the same-origin /api/refine gateway when the app runs
 * on localhost through `npm run dev` / `npm run preview`. With neither, cloud help is simply unavailable and
 * the rules review keeps working.
 */
import { analyze, type DecisionKey, type Review } from '../engine';
import { quoteVerdict } from '../engine/policy';
import { auditCloud, type ProposalContext } from './proposal-audit';

export interface CloudAddition {
  quote: string;
  decision: DecisionKey;
  item: string;
  provider?: string;
}

export interface CloudConflict {
  quoteA: string;
  quoteB: string;
  decision: DecisionKey;
  reason: string;
  question: string;
  provider?: string;
}

const LOOPBACK = /^(?:localhost|127\.0\.0\.1|\[::1\])$/;

/** The gateway URL, or null when this deployment has no cloud layer. */
export function refineEndpoint(configured = import.meta.env.VITE_REFINE_URL as string | undefined, host = typeof location === 'undefined' ? '' : location.hostname): string | null {
  const url = configured?.trim();
  if (url) return url;
  return LOOPBACK.test(host) ? '/api/refine' : null;
}

let availability: { endpoint: string; result: Promise<boolean> } | null = null;

async function probeAvailability(endpoint: string): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4_000);
  try {
    const response = await fetch(endpoint, { method: 'GET', headers: { Accept: 'application/json' }, signal: controller.signal });
    return response.ok && (await response.json() as { available?: boolean }).available === true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Share one short probe. A late failure must never clear newer readiness evidence. */
export function cloudAvailable(endpoint = refineEndpoint()): Promise<boolean> {
  if (!endpoint) return Promise.resolve(false);
  if (availability?.endpoint === endpoint) return availability.result;
  const result = probeAvailability(endpoint).then(ok => {
    if (!ok && availability?.result === result) availability = null;
    return ok;
  });
  availability = { endpoint, result };
  return result;
}

export type ProviderState = 'ready' | 'not-configured' | 'auth' | 'quota' | 'model' | 'timeout' | 'bad-output' | 'error' | 'unverified';

export interface ProviderStatus {
  name: string;
  model?: string;
  state: ProviderState;
  ms?: number;
}

export interface CloudReadiness {
  /** False when this site has no gateway at all. */
  gateway: boolean;
  providers: ProviderStatus[];
  /** True when the gateway answered but predates real checks, so providers are configured, not proven. */
  unverified: boolean;
  /** True when the gateway asked us to back off briefly (HTTP 429). */
  rateLimited?: boolean;
  retryAfterMs?: number;
  checkedAt?: string;
}

const ALL_PROVIDERS = ['gemini', 'gemini-fallback', 'groq', 'openrouter', 'cloudflare'];
const PROVIDER_STATES = new Set<ProviderState>(['ready', 'not-configured', 'auth', 'quota', 'model', 'timeout', 'bad-output', 'error', 'unverified']);

/**
 * The gateway answers a readiness check in at most about 30 s (two Gemini checks one after the other, plus
 * the others in parallel); past this the page stops waiting.
 */
export const CLOUD_CHECK_TIMEOUT_MS = 40_000;

/**
 * Asks the gateway to prove each provider with BriefReady's synthetic sample (never client text). The
 * gateway caches healthy checks for 5 minutes and failed ones for 10 seconds, so opening the page or
 * retrying missing providers does not spend healthy providers' quota.
 */
export async function checkCloudReadiness(endpoint = refineEndpoint(), signal?: AbortSignal, timeoutMs = CLOUD_CHECK_TIMEOUT_MS): Promise<CloudReadiness> {
  if (!endpoint) return { gateway: false, providers: [], unverified: false };
  // A hung Worker or network must not leave the panel on "Checking" forever: past the time limit every
  // provider reads "Did not answer in time" and the panel's own retry takes over.
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const leave = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener('abort', leave, { once: true });
  try {
    const url = `${endpoint}${endpoint.includes('?') ? '&' : '?'}check=1`;
    const r = await fetch(url, { method: 'GET', headers: { Accept: 'application/json' }, signal: controller.signal });
    if (r.status === 429) {
      const hint = r.headers?.get('Retry-After')?.trim();
      const wait = hint ? (/^\d+$/.test(hint) ? Number(hint) * 1000 : Date.parse(hint) - Date.now()) : NaN;
      return { gateway: true, unverified: false, rateLimited: true, providers: [],
        ...(Number.isFinite(wait) && wait > 0 ? { retryAfterMs: Math.min(wait, 2_147_483_647) } : {}) };
    }
    if (!r.ok) throw new Error(String(r.status));
    const data = await r.json() as { available?: boolean; providers?: unknown; checks?: unknown; checkedAt?: unknown };
    if (Array.isArray(data.checks)) {
      const providers = data.checks
        .filter((c): c is ProviderStatus => typeof c === 'object' && c !== null && typeof (c as ProviderStatus).name === 'string' && typeof (c as ProviderStatus).state === 'string')
        .map((c) => ({ name: c.name, state: c.state, ...(typeof c.model === 'string' ? { model: c.model } : {}), ...(typeof c.ms === 'number' ? { ms: c.ms } : {}) }));
      if (!providers.length || providers.some(p => !PROVIDER_STATES.has(p.state))) throw new Error('Invalid gateway readiness report.');
      if (!controller.signal.aborted && providers.some(p => p.state === 'ready')) {
        availability = { endpoint, result: Promise.resolve(true) };
      }
      return { gateway: true, providers, unverified: false, ...(typeof data.checkedAt === 'string' ? { checkedAt: data.checkedAt } : {}) };
    }
    // An older gateway only says which keys are set: report them as configured but not proven.
    const named = Array.isArray(data.providers) ? data.providers.filter((p): p is string => typeof p === 'string') : [];
    return {
      gateway: true,
      unverified: true,
      providers: ALL_PROVIDERS.filter(name => named.includes(name) || ['gemini', 'groq', 'openrouter'].includes(name)).map((name) => ({ name, state: named.includes(name) ? 'unverified' : 'not-configured' })),
    };
  } catch {
    const state = timedOut ? ('timeout' as const) : ('error' as const);
    return { gateway: true, unverified: false, providers: ALL_PROVIDERS.map((name) => ({ name, state })) };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', leave);
  }
}

/** Test hook: forget the cached availability answer. */
export function resetCloudAvailability(): void {
  availability = null;
}

async function post<T>(endpoint: string, body: unknown, signal: AbortSignal): Promise<T> {
  // Automatic reviews and guide suggestions have no shorter caller deadline.
  // Bound headers and body reads even when the user leaves this screen open.
  const limit = new AbortController();
  const timer = setTimeout(() => limit.abort(), 32_000);
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.any([signal, limit.signal]),
    });
    const data = await response.json().catch(() => ({})) as T & { error?: string };
    if (!response.ok) throw new Error(data.error ?? 'Gemini is unavailable right now.');
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export interface SuggestRequest {
  request: string;
  question: string;
  decision: string;
  currentValue: string;
}

function providerName(provider: unknown): string {
  return typeof provider === 'string' && Object.hasOwn(PROVIDER_NAMES, provider)
    ? PROVIDER_NAMES[provider]! : 'Cloud AI (route unavailable)';
}

export async function fetchSuggestions(input: SuggestRequest, signal: AbortSignal, endpoint = refineEndpoint(), scope?: ProposalContext, onSource?: (name: string) => void): Promise<string[]> {
  if (!endpoint) throw new Error('Gemini is not set up for this site.');
  const data = await post<{ suggestions?: unknown; provider?: unknown }>(endpoint, input, signal);
  if (!Array.isArray(data.suggestions)) throw new Error('Gemini did not return suggestions.');
  onSource?.(providerName(data.provider));
  const suggestions = data.suggestions.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).slice(0, 3);
  return auditCloud(suggestions, text => ({ text, question: input.question, decision: input.decision }), input.request, signal, scope);
}

/**
 * Asks Gemini for requirements the rules missed. Every item is re-checked here: its quote must appear in
 * the request exactly, so nothing paraphrased or invented can reach the screen.
 */
export async function fetchAdditions(
  request: string,
  context: string,
  signal: AbortSignal,
  endpoint = refineEndpoint(),
  scope?: ProposalContext,
  onConflicts?: (conflicts: CloudConflict[]) => void,
): Promise<CloudAddition[]> {
  if (!endpoint) throw new Error('Gemini is not set up for this site.');
  const data = await post<{ additions?: unknown; conflicts?: unknown; provider?: unknown }>(endpoint, { mode: 'review', request, context }, signal);
  if (!Array.isArray(data.additions)) throw new Error('Gemini did not return review items.');
  const provider = providerName(data.provider);
  const review = scope?.review.request === request ? scope.review : analyze(request);
  if (onConflicts && Array.isArray(data.conflicts)) {
    onConflicts(verifiedConflicts(data.conflicts, request, review).map((c) => ({ ...c, provider })));
  }
  const items = verifiedAdditions(data.additions, request)
    .filter((a) => quoteVerdict(review, a.quote, a.decision) === 'ok')
    .map((a) => ({ ...a, provider }));
  return auditCloud(items, a => ({ text: a.item, decision: a.decision }), request, signal, scope);
}

export interface CloudDecision {
  id: string;
  answer: string;
}

/** The deployed gateway predates "decide" mode; the caller should ask point by point instead. */
export class DecideUnsupported extends Error {}

const PROVIDER_NAMES: Record<string, string> = { gemini: 'Gemini', 'gemini-fallback': 'Gemini, second model', groq: 'Groq', openrouter: 'OpenRouter', cloudflare: 'Cloudflare AI' };

/**
 * "Let AI decide all" in one request: every open point goes to the gateway together, which tries Gemini
 * and then any backup provider it has. Resolves with the answers and the provider that gave them.
 */
export async function fetchDecisions(
  input: { request: string; context?: string; questions: { id: string; decision: string; question: string }[] },
  signal: AbortSignal,
  endpoint = refineEndpoint(),
  scope?: ProposalContext,
): Promise<{ answers: CloudDecision[]; provider: string }> {
  if (!endpoint) throw new Error('No AI gateway is set up for this site.');
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'decide', ...input }),
    signal,
  });
  const data = await response.json().catch(() => ({})) as { answers?: unknown; provider?: unknown; error?: string };
  if (response.status === 400) {
    const msg = data.error ?? '';
    if (!msg || /unknown mode|check the refinement fields|unsupported mode/i.test(msg)) {
      throw new DecideUnsupported(msg || 'The gateway does not support decide mode.');
    }
    throw new Error(msg);
  }
  if (!response.ok) throw new Error(data.error ?? 'The AI is unavailable right now.');
  // A 200 without answers is a gateway that ignored the mode: treat it like one that refused it.
  if (!Array.isArray(data.answers)) throw new DecideUnsupported('The gateway did not return answers for decide mode.');
  const candidates = data.answers
    .filter((a): a is CloudDecision => typeof a === 'object' && a !== null && typeof (a as CloudDecision).id === 'string' && typeof (a as CloudDecision).answer === 'string')
    .map((a) => ({ id: a.id, answer: a.answer.trim() }))
    .filter((a) => a.answer);
  const provider = providerName(data.provider);
  const asked = new Map(input.questions.map(q => [q.id, q]));
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const { id } of candidates) {
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  const answers = await auditCloud(
    candidates.filter(a => asked.has(a.id) && !duplicates.has(a.id)),
    a => ({ text: a.answer, question: asked.get(a.id)?.question, decision: asked.get(a.id)?.decision }),
    input.request, signal, scope,
  );
  return { answers, provider };
}

const KEYS: readonly string[] = ['deliverable', 'deadline', 'pages', 'features', 'integrations', 'content', 'assets', 'platform', 'hosting', 'budget', 'acceptance', 'exclusions'];

function verbatimSlice(request: string, quote: string): { start: number; end: number; text: string } | null {
  const direct = request.indexOf(quote);
  if (direct >= 0) return { start: direct, end: direct + quote.length, text: quote };
  const normReq = request.replace(/\r\n/g, '\n');
  const normQuote = quote.replace(/\r\n/g, '\n');
  const idx = normReq.indexOf(normQuote);
  if (idx < 0) return null;
  let origStart = -1;
  let origEnd = -1;
  let normPos = 0;
  for (let i = 0; i < request.length; i++) {
    if (normPos === idx && origStart < 0) origStart = i;
    const step = request[i] === '\r' && request[i + 1] === '\n' ? 2 : 1;
    normPos += 1;
    if (normPos === idx + normQuote.length) { origEnd = i + step; break; }
    if (step === 2) i++;
  }
  if (origStart < 0 || origEnd < origStart) return null;
  return { start: origStart, end: origEnd, text: request.slice(origStart, origEnd) };
}

export function verifiedAdditions(items: unknown[], request: string): CloudAddition[] {
  const out: CloudAddition[] = [];
  const seen = new Set<string>();
  for (const a of items) {
    if (typeof a !== 'object' || a === null) continue;
    const { quote, decision, item } = a as Record<string, unknown>;
    if (typeof quote !== 'string' || typeof decision !== 'string' || typeof item !== 'string') continue;
    const rawQuote = quote.trim();
    const match = rawQuote.length >= 4 ? verbatimSlice(request, rawQuote) : null;
    if (!match || seen.has(match.text) || !KEYS.includes(decision) || !item.trim()) continue;
    seen.add(match.text);
    out.push({ quote: match.text, decision: decision as DecisionKey, item: item.trim().slice(0, 160) });
  }
  return out.slice(0, 6);
}

export function verifiedConflicts(items: unknown[], request: string, review?: Review): CloudConflict[] {
  const out: CloudConflict[] = [];
  const seen = new Set<string>();
  const existingConflictSpans = (review?.findings ?? [])
    .filter((f) => !f.dismissed && (f.kind === 'conflict' || f.kind === 'tension'))
    .map((f) => f.spans.filter((s) => s.doc === 'request'));
  for (const c of items) {
    if (typeof c !== 'object' || c === null) continue;
    const { quoteA, quoteB, decision, reason, question } = c as Record<string, unknown>;
    if (typeof quoteA !== 'string' || typeof quoteB !== 'string' || typeof decision !== 'string' || typeof reason !== 'string' || typeof question !== 'string') continue;
    const r = reason.trim();
    const q = question.trim();
    if (!r || !q || !KEYS.includes(decision)) continue;
    const rawA = quoteA.trim();
    const rawB = quoteB.trim();
    if (rawA.length < 4 || rawB.length < 4) continue;
    const spanA = verbatimSlice(request, rawA);
    const spanB = verbatimSlice(request, rawB);
    if (!spanA || !spanB || spanA.text === spanB.text) continue;
    if (spanA.start < spanB.end && spanB.start < spanA.end) continue;
    const overlapsExisting = existingConflictSpans.some((spans) =>
      spans.some((s) => s.start < spanA.end && spanA.start < s.end) &&
      spans.some((s) => s.start < spanB.end && spanB.start < s.end),
    );
    if (overlapsExisting) continue;
    const pairKey = spanA.start < spanB.start ? `${spanA.start}:${spanB.start}` : `${spanB.start}:${spanA.start}`;
    if (seen.has(pairKey)) continue;
    seen.add(pairKey);
    out.push({
      quoteA: spanA.text,
      quoteB: spanB.text,
      decision: decision as DecisionKey,
      reason: r.slice(0, 240),
      question: q.slice(0, 240),
    });
  }
  return out.slice(0, 4);
}
