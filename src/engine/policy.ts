/**
 * One rule book for every path that reads a client request: BriefReady's rules, the on-device models,
 * Gemini, Groq, OpenRouter and Chrome's built-in model. The cloud prompts and the Chrome prompt are built
 * from these lines, and the browser checks every AI proposal with `aiEvidenceVerdict` before it is shown,
 * so no provider works from a different definition of a requirement.
 *
 * The one rule above all others: a model's reading is a proposal. Only the client's own definite words
 * can make a point Confirmed, and the person using BriefReady confirms anything an AI proposes.
 * Pure TypeScript with no DOM or Node imports: the Cloudflare Worker bundles it too.
 */
import type { ClauseRole, DecisionKey, Review } from './types';

export const DECISION_DEFINITIONS: Record<DecisionKey, string> = {
  deliverable: 'what is being built or made (website, app, landing page, video, workbook, deck)',
  deadline: 'the launch or delivery date of this project (not an event date, a beta date or when files arrive)',
  pages: 'pages, screens or sections (a count or names)',
  features: 'what users can do on it, its functionality',
  integrations: 'connections to outside services (payments, WhatsApp, Google Maps, a CRM, a booking tool)',
  content: 'who writes or supplies the text, copy or script, and when',
  assets: 'logo, photos, brand colours, footage and other files, and who supplies them',
  platform: 'the technology or tool to build on (WordPress, Shopify, Webflow, React, Canva)',
  hosting: 'domain, hosting and server, and who sets them up',
  budget: 'the total price for this project (not ticket prices, fees the client charges, turnover or a past quote)',
  acceptance: 'how the work is signed off: who approves, revision rounds, tests it must pass',
  exclusions: 'things the client explicitly does not want',
};

/** What may count as the client's requirement. Shared by every prompt and mirrored by the rules engine. */
export const EVIDENCE_RULES: readonly string[] = [
  'A point counts only when the client states it definitely for THIS project.',
  'Not requirements: hedged wishes ("maybe", "if budget allows", "later"), questions ("can you also do SEO?"), references or competitors ("I like how their site scrolls"), and anyone else\'s idea the client has not agreed to ("my cousin says", "someone suggested", "nobody has agreed to it").',
  'A later "actually skip X" takes back an earlier request for X.',
  'Money that is not this project\'s price (ticket or product prices, fees the client charges, turnover, a past vendor\'s quote) is not the budget. A date for an event, a beta, a meeting or when files arrive is not the deadline.',
  'Things the client rules out are exclusions, never requirements.',
  'Quote the client character for character. Never paraphrase a quote, never invent one.',
];

/** How a model may answer an open question when the person asks it to decide. */
export const ANSWER_RULES: readonly string[] = [
  'Never invent a specific date, amount, brand, third-party service, tool or plugin the client did not mention.',
  'Keep the client\'s figures and hedges exactly as written: "around 40k" stays "around 40k", never "a maximum of ₹40,000".',
  'Nothing may contradict something the client ruled out.',
  'Write about the client ("the client"), never "you". No placeholders in brackets, no questions, no "ask the client".',
  'Your answer is a proposal the freelancer checks with the client, not something the client said.',
];

/**
 * BriefReady's own synthetic sample, used to check that the on-device models and every cloud provider really
 * answer. It is never a person's text, so a readiness check sends no client data anywhere.
 */
export const CANARY_REQUEST = 'Build a modern website quickly for a small bakery. No online shop.';

/** How vague words read when a model must decide, so Gemini, Groq, OpenRouter and Chrome AI read them alike. */
export const VAGUE_READINGS = '"quickly" or "ASAP" means a short timeline such as launching within two to three weeks of design approval, to be confirmed; "modern" means a clean, uncluttered look with plenty of white space and simple navigation; "cheap" or "low budget" means keeping to essentials.';

const KEYS = Object.keys(DECISION_DEFINITIONS) as DecisionKey[];

/** The shared definitions and rules as prompt lines, for any provider. */
export function policyLines(kind: 'review' | 'decide' | 'suggest'): string[] {
  const defs = `The 12 decisions: ${KEYS.map((k) => `${k} = ${DECISION_DEFINITIONS[k]}`).join('; ')}.`;
  return kind === 'review' ? [defs, ...EVIDENCE_RULES] : [defs, ...EVIDENCE_RULES, ...ANSWER_RULES];
}

/** Clause roles an AI proposal may come from, for an ordinary requirement and for an exclusion. */
const REQUIREMENT_ROLES = new Set<ClauseRole>(['request', 'unresolved']);
const EXCLUSION_ROLES = new Set<ClauseRole>(['exclusion', 'request', 'unresolved']);

export type EvidenceVerdict = 'ok' | 'not-verbatim' | 'speaker-label' | 'tentative' | 'question' | 'context' | 'ruled-out';

/**
 * The browser's check on any AI proposal, local or cloud: the quote must be the client's exact words, and
 * it must not come from a clause the rules read as tentative, a question, background, someone else's idea
 * or something ruled out. The same reading the rules use for their own findings decides, so a model cannot
 * turn a hedge or a question into a requirement.
 */
export function aiEvidenceVerdict(review: Pick<Review, 'request' | 'clauses' | 'speakers'>, start: number, end: number, decision: DecisionKey): EvidenceVerdict {
  const { request } = review;
  if (!(start >= 0 && end <= request.length && start < end) || !request.slice(start, end).trim()) return 'not-verbatim';
  if (review.speakers.some((s) => s.start < end && start < s.end)) return 'speaker-label';
  const roles = (review.clauses ?? []).filter((c) => c.start < end && start < c.end).map((c) => c.role);
  if (!roles.length) return 'ok';
  const allowed = decision === 'exclusions' ? EXCLUSION_ROLES : REQUIREMENT_ROLES;
  if (roles.every((r) => allowed.has(r))) return 'ok';
  const bad = roles.find((r) => !allowed.has(r))!;
  return bad === 'exclusion' ? 'ruled-out' : bad === 'question' ? 'question' : bad === 'context' ? 'context' : 'tentative';
}

/** Finds a quote in the request and checks all occurrences: cloud proposals arrive as text, not offsets. */
export function quoteVerdict(review: Pick<Review, 'request' | 'clauses' | 'speakers'>, quote: string, decision: DecisionKey): EvidenceVerdict {
  if (!quote) return 'not-verbatim';
  let at = review.request.indexOf(quote);
  if (at < 0) return 'not-verbatim';
  let firstBad: EvidenceVerdict | null = null;
  let sawOk = false;
  while (at >= 0) {
    const v = aiEvidenceVerdict(review, at, at + quote.length, decision);
    if (decision !== 'exclusions' && v === 'ruled-out') return 'ruled-out';
    if (v === 'ok') sawOk = true;
    else if (!firstBad) firstBad = v;
    at = review.request.indexOf(quote, at + 1);
  }
  return sawOk ? 'ok' : (firstBad ?? 'not-verbatim');
}
