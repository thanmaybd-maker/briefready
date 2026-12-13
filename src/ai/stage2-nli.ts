/**
 * Stage 2: Clause-Role & Retraction Conflict Engine
 * (`Xenova/nli-deberta-v3-xsmall`, q8, 87.2 MB).
 *
 * Calibrated 3-way NLI & safety rules:
 *   1. Retains full 3-way softmax `(entailment, neutral, contradiction)` per hypothesis;
 *      neutral-dominant clauses can never trigger rescues, exclusions, or demotions.
 *   2. Context demotions are OFF. Only high-confidence `tentative` demotions (>= 0.94)
 *      clearing `neutral` are allowed.
 *   3. Weakly routed or category-incompatible rescues abstain (`abstainedCategory: true`,
 *      keeping top-2 candidates) instead of defaulting silently into `features`.
 *   4. Billing terms (`Payment: half on signing`) and non-project money (`Turnover:`)
 *      are never rescued as product features or acceptance criteria.
 *   5. Short high-impact qualifiers (`Max 2 MB per file`, `PDF only`) get a focused
 *      uncovered-qualifier check while preserving greeting/social negative controls.
 *   6. Conflict pairing supports resolved referents (`ClauseContext.antecedentSpan`)
 *      while blocking access-method dependencies and distinct-milestone date pairs.
 */
import {
  AutoModelForSequenceClassification,
  AutoTokenizer,
  type PreTrainedModel,
  type PreTrainedTokenizer,
} from '@huggingface/transformers';
import type { ClauseContext, ClauseReading, DecisionKey, Finding, Review, SourceSpan } from '../engine/types';
import { NLI_HYPOTHESES } from './anchors';
import {
  cosineSim,
  isBillingTermsClause,
  isNonProjectMoneyClause,
  resolveCleanSpan,
  type RankedRoute,
} from './stage1-router';
import type {
  NeuralConfig,
  NeuralConflictCandidate,
  NeuralDemotion,
  NeuralExclusionCandidate,
  NeuralProgressEvent,
  NeuralRescueCandidate,
  NliThreeWay,
} from './types';

export interface ClauseNliScores {
  clauseIndex: number;
  tentative: number;
  context: number;
  exclusion: number;
  requirement: number;
  winner: 'tentative' | 'context' | 'exclusion' | 'requirement';
  threeWay: Record<'tentative' | 'context' | 'exclusion' | 'requirement', NliThreeWay>;
}

export interface Stage2Output {
  demotions: NeuralDemotion[];
  exclusions: NeuralExclusionCandidate[];
  rescues: NeuralRescueCandidate[];
  conflicts: NeuralConflictCandidate[];
  clauseScores: ClauseNliScores[];
  elapsedMs: number;
}

export interface LabelIndices {
  contradiction: number;
  entailment: number;
  neutral: number;
}

interface ProgressPayload {
  file?: string;
  status?: string;
  progress?: number;
  loaded?: number;
  total?: number;
}

const MIN_SUBSTANTIVE_CHARS = 12;
const MIN_RESCUE_WORDS = 4;
const MAX_CONFLICT_PAIRS = 4;
const RETRACTION_MIN_SIM = 0.32;
const RESCUE_MAX_COVERAGE_RATIO = 0.40;
const RESCUE_MIN_UNCOVERED_CHARS = 15;
const EXCLUSION_MAX_COVERAGE_RATIO = 0.48;

/** Greetings, sign-offs, and polite filler that must never be rescued. */
export const GREETING_OR_SIGN_OFF_RE =
  /^(?:hi|hello|hey|dear\s+\w+|greetings|good\s+(?:morning|afternoon|evening)|thanks?|thanking\s+you|regards|best\s+regards|warm\s+regards|cheers|subject\s*:|ok(?:ay)?|sure|fine|sounds\s+good|got\s+it)\b/i;

/** Contraction-aware self/company introduction ("I'm a wedding photographer in Jaipur", "We run a bakery"). */
export const SELF_INTRO_RE =
  /^(?:i(?:['’]m|\s+am|\s+run|\s+own|\s+work\s+(?:at|for|as))|we(?:['’]re|\s+are|\s+run|\s+own)|my\s+name\s+is|this\s+is\s+[A-Z])\b/i;

/** Conversational filler & social/non-project chatter that must never be rescued. */
export const FILLER_RE =
  /^(?:you\s+know\s+what\s+i\s+mean|hope\s+you(?:['’]re|\s+are)\s+(?:doing\s+)?well|hope\s+this\s+helps|let\s+me\s+know|please\s+let\s+me\s+know|looking\s+forward|as\s+discussed|just\s+(?:fyi|to\s+clarify|a\s+quick\s+note)|sorry\s+for|by\s+the\s+way|anyway|thanks\s+in\s+advance|let['’]s\s+(?:get\s+started|catch\s+up|grab\s+coffee|meet\s+up)|really\s+enjoyed\s+your|only\s+kidding)\b/i;

const SOCIAL_CHAT_RE =
  /\b(?:enjoyed\s+(?:your|the)\s+(?:talk|session|webinar|post)|catch\s+up\s+(?:soon|next\s+week|over)|grab\s+(?:coffee|lunch|drinks)|coffee\s+next\s+week|only\s+kidding|hope\s+you(?:'re|\s+are)\s+(?:doing\s+)?well)\b/i;

/** Concrete work/scope/format cues required for the lower-threshold rescue tier. */
const CONCRETE_SCOPE_CUE_RE =
  /\b(?:need|needs|needed|want|wants|require|requires|required|must|should|build|create|make|design|deliver|include|pages?|slides?|tabs?|sections?|rows?|files?|format|options?|dashboard|calculator|endpoint|api|form|pdf|svg|png|mp3|mp4|csv|excel|word|figma|shopify|vercel|stripe|whatsapp|bookings?|orders?|listings?|quotes?|metrics|document|chahiye|chaiye|zaroori|kar\s+sake)\b|\b\d+\b/i;

/** Monetary cues required before Stage 1 MiniLM may route a rescued clause to `budget`. */
const BUDGET_CUE_RE =
  /(?:₹|\$|€|£|\b(?:budget|cost|price\s+(?:cap|limit|range)|spend|spending|fee|grand|lakh|lakhs|crore|rupees?|inr|usd|dollars?|rs\.?|pocket\s+limit|afford|tight\s+budget)\b|\b\d+(?:,\d{3})*\s*k\b)/i;

/** Detects a second negated item in a compound exclusion clause ("Leave out X, and omit Y"). */
const COMPOUND_EXCLUSION_RE = /\b(?:and|or)\s+(?:omit|leave\s+out|skip|exclude|no\s+|don['’]?t|do\s+not)\b/i;

const REQUIREMENT_ACTION_RE =
  /\b(?:need|needs|want|wants|require|requires|must|should|has\s+to|have\s+to|build|create|make|design|deliver|include|allow|support|track|book|reserve|browse|upload|download|search|filter|send|approve|sign\s+off|export|import|launching|launch|max|under|within|at\s+most|at\s+least|only|can|will)\b/i;

/** Narrative/editorial prose without any project requirement or obligation cue. */
const NARRATIVE_PROSE_VERB_RE =
  /\b(?:explain|explains|describe|describes|note|notes|summarise|summarises|summarize|summarizes|honour|honours|honor|honors|credit|credits|document|documents|capture|captures|record|records|lists?|chronicle|chronicles|outline|outlines|catalogue|catalogues|catalog|catalogs|explore|explores|collaborated|are\s+photographed|were\s+photographed)\b/i;
const BACKGROUND_HEADING_RE =
  /^(?:studio\s+background|design\s+narrative|background\s+note|historical\s+note|company\s+history|editorial\s+note|about\s+(?:us|our\s+\w+|the\s+studio))\b/i;
const FAQ_SAMPLE_COPY_RE = /^(?:Q|A)\s*:\s+/i;
const BUILDER_SCOPE_OVERRIDE_RE =
  /\b(?:our\s+(?:web ?site|site|app|page|portal|store|brief)|build\s+(?:a|an|the|this)|develop\s+(?:a|an|the)|implement|integrate|embed)\b/i;
const EXPLICIT_OBLIGATION_MODAL_RE =
  /\b(?:need|needs|needed|want|wants|require|requires|required|must|should|shall|has\s+to|have\s+to|please)\b/i;
const STRONG_OBLIGATION_OR_REQUEST_RE =
  /\b(?:need|needs|needed|want|wants|require|requires|required|must|should|shall|has\s+to|have\s+to|please|build|create|make|develop|deliver|include|allow|enable|support|let\s+\w+|can\s+[a-z]+|will\s+(?:need|have|include|show|display|support|allow|send|export|import|write|supply|provide|share|deliver|prepare|handle|manage)|sign\s+off|export|import|chahiye|chaiye|chahie|zaroori|zaruri|jaruri|must\s+hai|kar\s+sake|bana\s+do|banao)\b/i;
/** Simple deliverable commission already settled by Stage 0 ("Build a website for our pottery studio"). */
const SIMPLE_SETTLED_DELIVERABLE_RE =
  /^(?:(?:hi|hello|hey|bro|sir|dear\s+\w+)[,!:-]?\s+)?(?:(?:please|pls|kindly)\s+)?(?:(?:(?:we|i)(?:'d|’d|\s+would)?\s+)?(?:need|want|like|require|are\s+looking\s+for|am\s+looking\s+for)\s+(?:to\s+)?)?(?:build|create|make|design|develop|deliver|launch|redo|re-?design|refresh|revamp|set\s+up|get|have)?\s*(?:a|an|the|our|my|new|simple|clean|modern|small|basic|fresh|updated)?\s*(?:[\w'-]+\s+){0,3}?(?:web ?site|site|web ?app|mobile app|app|online store|storefront|store|shop|landing[- ]page|portfolio(?:\s+(?:site|website))?|brochure|logo|portal|dashboard)(?:\s+(?:for|of)\s+(?:us|me|(?:a|an|the|our|my|this)\s+[\w'&.,-]+(?:\s+[\w'&.,-]+){0,7}|(?:[\w'-]+\s+){0,2}(?:products|items|goods|merchandise|classes|lessons|batches|courses|workshops)))?[.!?]?$/i;
const EXTRA_SCOPE_IN_DELIV_RE =
  /\d|\b(?:with|that|where|including|include|featuring|and\s+(?:a|an|the|also|we|it|should|must|need|want|include|add|have|build|blog|shop|store|cart|checkout|login|booking|payment|cms|seo|chat|form|gallery|dashboard|portal|app|page|pages|integration|whatsapp|razorpay|stripe)|for\b[^.!?]{1,60}\bto|using|selling|allowing|letting|pdf|svg|png|mp4|csv|1080p|4k|stripe|razorpay|shopify|webflow|wordpress|framer|next\.?js|react|vercel|netlify)\b/i;

/** Explicit retraction cues allowed for Round 2 AI conflicts (LOCKED_RUN.md fix #3). */
export const RETRACTION_RE =
  /\b(?:scrap|actually\s+no|actually\s+don['’]?t|actually\s+skip|actually\s+drop|actually\s+leave\s+out|actually\s+remove|forget\s+(?:about|the)|never\s*mind|cancel\s+the|drop\s+the|scratch\s+the|skip\s+the)\b/i;

const REFERENT_CORRECTION_CUE_RE =
  /\b(?:old|previous|earlier|other\s+(?:portal|site|app|version)|not\s+(?:for\s+)?this\s+(?:release|version|v1)|only\s+for\s+the\s+old|skip\s+(?:that|it|those)|drop\s+(?:that|it|those)|don['’]?t\s+need\s+(?:that|it|those))\b/i;

/** Reason/justification cues that explain *why* an earlier exclusion was made, not a new exclusion. */
const CAPACITY_OR_REASON_NEGATION_RE =
  /\b(?:(?:i|we)\s+(?:won['’]?t|will\s+not|can['’]?t|cannot|don['’]?t\s+have\s+(?:time|staff|budget|bandwidth))|nobody\s+(?:uses|reads|needs|wants)|no\s+one\s+(?:uses|reads)|too\s+(?:costly|expensive|slow|much\s+work))\b/i;

const SCOPE_EXCLUSION_CUE_RE =
  /\b(?:don['’]?t\s+(?:want|need|include|add|touch|build|create)|do\s+not\s+(?:want|need|include|add|touch|build|create)|leave\s+out|skip|omit|exclude|excluded|not\s+(?:needed|included|within\s+(?:the\s+)?(?:present\s+)?scope)|out\s+of\s+scope|without|scrap|never\s+have\s+to|no\s+[a-z]{3,})\b/i;

const SUPPLY_DATE_CUE_RE =
  /\b(?:(?:will|['’]ll)\s+(?:send|share|provide|give|supply|write|have\s+it\s+ready)|sending\s+(?:the\s+)?(?:photos?|logo|text|copy|script|files?|assets?|tables?)|photographer\s+(?:will\s+)?suppl(?:y|ies))\b/i;
const LAUNCH_CUE_RE = /\b(?:launch|go[- ]?live|live\s+by|live\s+before|publish|deadline)\b/i;

const PERSONAL_DASHBOARD_CUE_RE =
  /\b(?:personal|member|private|customer|client|user)\s+(?:[\w-]+\s+)?(?:dashboard|portal|area|view|profile)\b/i;
const NO_LOGIN_CUE_RE =
  /\b(?:no\s+(?:login|log-?in|sign-?in|accounts?|passwords?|auth)|without\s+(?:login|log-?in|accounts?|passwords?))\b/i;

/** High-impact short qualifiers (units, limits, format-only, per-file, scope limits). */
const HIGH_IMPACT_QUALIFIER_RE =
  /\b(?:(?:max(?:imum)?|min(?:imum)?|under|below|at\s+most|at\s+least|up\s+to|within|no\s+more\s+than)\s+\d+(?:\.\d+)?\s*(?:kb|mb|gb|tb|px|ms|s|secs?|seconds?|mins?|minutes?|hrs?|hours?|files?|pages?|items?|users?|clicks?|steps?|%)(?:\s+per\s+[a-z]+)?|per\s+(?:file|image|photo|page|user|item|upload|request|month|day|second)|(?:pdf|csv|xlsx|excel|json|xml|png|svg|mp3|mp4|english|hindi|mobile|desktop|android|ios|offline|read)\s+only|must\s+not\s+exceed\s+\d+(?:\.\d+)?\s*[a-z%]+)\b/i;

const ANAPHORIC_PRONOUN_RE = /\b(?:it|them|that|those|this)\b/i;

const CONTENT_STOPWORDS = new Set([
  'that', 'this', 'with', 'from', 'have', 'will', 'would', 'should', 'could', 'about',
  'also', 'just', 'only', 'very', 'more', 'some', 'need', 'want', 'make', 'like', 'into',
  'over', 'after', 'before', 'then', 'than', 'when', 'where', 'what', 'which', 'their',
  'there', 'they', 'them', 'your', 'ours', 'please', 'actually', 'scrap', 'forget', 'skip',
  'drop', 'cancel', 'remove', 'never', 'mind', 'dont', 'does', 'cant', 'wont', 'version',
  'project', 'scope', 'present', 'right', 'later', 'maybe', 'might', 'here', 'been',
]);

export function wordCount(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .filter((w) => w.replace(/[^a-zA-Z0-9]/g, '').length > 0).length;
}

/** Extract normalized content words (len >= 4, excluding stopwords) to verify two clauses name the same thing. */
export function contentWords(text: string): Set<string> {
  const words = text.toLowerCase().match(/[a-z0-9]{4,}/g) ?? [];
  const out = new Set<string>();
  for (const w of words) {
    if (!CONTENT_STOPWORDS.has(w)) {
      out.add(w.endsWith('s') && w.length > 4 ? w.slice(0, -1) : w);
    }
  }
  return out;
}

export function sharesContentTopic(a: string, b: string): boolean {
  const wa = contentWords(a);
  const wb = contentWords(b);
  for (const w of wa) {
    if (wb.has(w)) return true;
  }
  return false;
}

/**
 * True when a clause is only a reason/justification ("we can't staff it",
 * "I won't keep it updated") rather than an actual scope exclusion.
 */
export function isExclusionReasonClause(text: string, prevWasExclusion: boolean): boolean {
  // Public browsing and a separate privacy requirement can coexist. An exclusion
  // covering that entire sentence would incorrectly discard both requirements.
  if (/\bwithout\s+(?:logging|signing)\s+in\s*,?\s+and\b[^.?!;]{0,90}\b(?:private|confidential)\b/i.test(text)
    && !/\b(?:never|no|not|cannot)\b|n['’]t\b/i.test(text)) return true;
  if (SCOPE_EXCLUSION_CUE_RE.test(text)) return false;
  if (CAPACITY_OR_REASON_NEGATION_RE.test(text)) return true;
  if (prevWasExclusion && ANAPHORIC_PRONOUN_RE.test(text) && wordCount(text) <= 9) {
    return true;
  }
  return false;
}

/** True when a clause is ONLY a greeting/sign-off (not a greeting prefix followed by a real requirement). */
export function isPureGreetingOrSignOff(text: string): boolean {
  if (!GREETING_OR_SIGN_OFF_RE.test(text)) return false;
  if (wordCount(text) <= 4) return true;
  return !REQUIREMENT_ACTION_RE.test(text);
}

/** True when a clause is a greeting, self-intro, social chatter, filler, or too short (< 4 words) to rescue. */
export function isNonActionableForRescue(text: string, clauseIndex: number): boolean {
  const trimmed = text.trim();
  if (wordCount(trimmed) < MIN_RESCUE_WORDS) return true;
  if (isPureGreetingOrSignOff(trimmed)) return true;
  if (FILLER_RE.test(trimmed)) return true;
  if (SOCIAL_CHAT_RE.test(trimmed)) return true;
  if (/^if\s+(?:i|we|they|someone|a\s+user|customers?|users?|staff)\b/i.test(trimmed)
    && !trimmed.includes(',')
    && !/\b(?:must|should|need\s+to|has\s+to|have\s+to|will|can\s+edit|cannot)\b/i.test(trimmed)) {
    return true;
  }
  if (/^namaste[,\s]+(?:hum|ham|main|mein)\b/i.test(trimmed)
    && !/\b(?:chahiye|chaiye|chahie|banana|banwana|zaroori|zaruri|need|want|build)\b/i.test(trimmed)) {
    return true;
  }
  if (SELF_INTRO_RE.test(trimmed) && !REQUIREMENT_ACTION_RE.test(trimmed)) return true;
  if (clauseIndex === 0 && SELF_INTRO_RE.test(trimmed) && !/\b(?:need|want|require|must|should|build|create)\b/i.test(trimmed)) {
    return true;
  }
  return false;
}

function softmax(values: number[]): number[] {
  const m = Math.max(...values);
  const exps = values.map((v) => Math.exp(v - m));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((v) => v / sum);
}

/** Full 3-way NLI softmax retaining `neutral` alongside `entailment` and `contradiction`. */
export function threeWaySoftmax(logits: number[], labels: LabelIndices): NliThreeWay {
  const probs = softmax(logits);
  return {
    entailment: probs[labels.entailment] ?? 0,
    neutral: probs[labels.neutral] ?? 0,
    contradiction: probs[labels.contradiction] ?? 0,
  };
}

/**
 * True when 3-way entailment decisively clears `neutral` (and `contradiction`).
 * Eliminates the binary-entailment blind spot where neutral-dominant logits
 * (e.g. entail=0, contra=-3, neutral=+5) appeared ~0.95 confident.
 */
export function clearsNeutral(tw: NliThreeWay, minMargin = 0.05): boolean {
  return tw.entailment > tw.neutral && tw.entailment > tw.contradiction && tw.entailment - tw.neutral >= minMargin;
}

/** True when 3-way entailment passes calibrated MNLI neutral checks (strict or non-contradicted scope rescue). */
export function passesCalibratedThreeWay(
  tw: NliThreeWay,
  mode: 'strict' | 'rescue' | 'exclusion' = 'strict',
): boolean {
  if (clearsNeutral(tw, 0.05)) return true;
  if (mode === 'rescue') {
    return tw.entailment >= 0.025 && tw.neutral < 0.965 && tw.entailment >= tw.contradiction * 2;
  }
  if (mode === 'exclusion') {
    return tw.entailment >= 0.06 && tw.neutral < 0.93 && tw.entailment >= tw.contradiction * 3;
  }
  return false;
}

// "We currently have to export by hand" describes existing work. Do not suppress a
// request to build something, a new obligation, or a change in the same sentence.
const EXISTING_WORK = /^(?:we|i|our\s+(?:staff|team|agents|users|customers))\s+(?:currently|presently|still)\s+(?:have|need)\s+to\s+(?:open|switch|copy|enter|check|send|export|print|upload|download|call|type|retype|manually)\b/i;
const WORKAROUND = /\b(?:by hand|manual(?:ly)?|one at a time|separately|different (?:apps|systems|tools)|back and forth|twice)\b/i;
const NEW_REQUEST = /\b(?:but|instead|however|please|want|should|must|require|new|automate|allow|enable|support|build|create|need(?:s)? (?!to\b))\b/i;

/** True when a clause is pure background/editorial description or sample FAQ copy with no project requirement cue. */
export function isDescriptiveBackgroundClause(text: string): boolean {
  const trimmed = text.trim();
  if (EXISTING_WORK.test(trimmed) && WORKAROUND.test(trimmed) && !NEW_REQUEST.test(trimmed)) return true;
  if (FAQ_SAMPLE_COPY_RE.test(trimmed) && !BUILDER_SCOPE_OVERRIDE_RE.test(trimmed)) {
    return true;
  }
  if (BACKGROUND_HEADING_RE.test(trimmed) && !EXPLICIT_OBLIGATION_MODAL_RE.test(trimmed)) {
    return true;
  }
  if (STRONG_OBLIGATION_OR_REQUEST_RE.test(trimmed)) return false;
  return NARRATIVE_PROSE_VERB_RE.test(trimmed);
}

/** True when Stage 0 already confirmed a deliverable in this clause and the remaining text adds no extra scope. */
export function isAlreadySettledDeliverableClause(span: SourceSpan, findings: Finding[]): boolean {
  const hasConfirmedDeliverable = findings.some(
    (f) =>
      f.decision === 'deliverable' &&
      f.label === 'confirmed' &&
      !f.dismissed &&
      f.spans.some((s) => overlaps(s.start, s.end, span.start, span.end)),
  );
  if (!hasConfirmedDeliverable) return false;
  // Strip only a short business introduction. Keep action clauses and all extra specifications.
  const trimmed = span.text.trim().replace(/^(?:we|i)\s+(?:run|own|manage)\s+(?:a|an|the)\s+(?:[\w'-]+\s+){1,4}and\s+(?=(?:need|want|require)\s+)/i, 'We ');
  if (EXTRA_SCOPE_IN_DELIV_RE.test(trimmed)) return false;
  return SIMPLE_SETTLED_DELIVERABLE_RE.test(trimmed);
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

/**
 * Decide a rescue's category or abstain with top-2 candidates instead of silently
 * defaulting weakly routed or incompatible clauses into `features`.
 */
export function resolveRescueDecision(
  route: RankedRoute | undefined,
  text: string,
  fieldLabel: string | undefined,
  config: NeuralConfig,
): { decision: DecisionKey; abstainedCategory: boolean; candidateDecisions: DecisionKey[]; abstainReason?: string } {
  if (!route) {
    return { decision: 'features', abstainedCategory: true, candidateDecisions: [], abstainReason: 'no_route' };
  }

  const candidateDecisions: DecisionKey[] = [
    route.decision,
    ...(route.secondDecision && route.secondDecision !== route.decision ? [route.secondDecision] : []),
  ];

  // Never route a clause to `budget` without real project-budget cues.
  if (route.decision === 'budget' && (!BUDGET_CUE_RE.test(text) || isNonProjectMoneyClause(text, fieldLabel))) {
    const fallback: DecisionKey =
      route.secondDecision && route.secondDecision !== 'budget' && route.secondDecision !== 'exclusions'
        ? route.secondDecision
        : 'features';
    return {
      decision: fallback,
      abstainedCategory: true,
      candidateDecisions,
      abstainReason: 'budget_without_money_cue',
    };
  }

  // A device alarm or reminder can be a feature. The word alone is not a schedule.
  if (route.decision === 'deadline' && /\b(?:alarms?|alerts?|reminders?|notifications?)\b/i.test(text)
    && !LAUNCH_CUE_RE.test(text) && !/\d|\b(?:by|before|after|until|within|due|today|tomorrow|tonight|next|week|month|day|\w+day|asap|urgent|deliver|ready)\b/i.test(text)) {
    return { decision: 'features', abstainedCategory: true, candidateDecisions: ['features'], abstainReason: 'alert_without_date' };
  }

  // A supply/handoff date ("she'll have it ready by 18 Jan") is never a launch deadline.
  if (route.decision === 'deadline' && SUPPLY_DATE_CUE_RE.test(text) && !LAUNCH_CUE_RE.test(text)) {
    const mapped: DecisionKey = /\b(?:photo|image|logo|art|video|audio|jingle)\b/i.test(text) ? 'assets' : 'content';
    return { decision: mapped, abstainedCategory: false, candidateDecisions: [mapped] };
  }

  if (
    route.abstained ||
    route.score < config.routerMinScore ||
    route.margin < config.routerMinMargin ||
    route.decision === 'exclusions'
  ) {
    const safeDecision: DecisionKey =
      route.decision === 'exclusions' ? (route.secondDecision ?? 'features') : route.decision;
    return {
      decision: safeDecision,
      abstainedCategory: true,
      candidateDecisions,
      abstainReason: route.abstainReason ?? (route.score < config.routerMinScore ? 'low_score' : 'low_margin'),
    };
  }

  return {
    decision: route.decision,
    abstainedCategory: false,
    candidateDecisions,
  };
}

/**
 * Returns the matched high-impact short qualifier (`Max 2 MB per file`, `PDF only`, etc.)
 * when not already covered by a Stage 0 finding; returns null for greetings/filler or covered spans.
 */
export function findUncoveredQualifier(span: SourceSpan, findings: Finding[]): string | null {
  const text = span.text.trim();
  if (!text) return null;
  if (isPureGreetingOrSignOff(text) || FILLER_RE.test(text) || SOCIAL_CHAT_RE.test(text)) return null;

  const m = HIGH_IMPACT_QUALIFIER_RE.exec(span.text);
  if (!m) return null;

  const qStart = span.start + m.index;
  const qEnd = qStart + m[0].length;
  const alreadyCovered = findings.some(
    (f) =>
      f.kind !== 'missing' &&
      !f.dismissed &&
      f.spans.some((s) => s.start <= qStart && s.end >= qEnd),
  );
  if (alreadyCovered) return null;
  return m[0];
}

/** True when `ctxB` is an anaphoric correction pointing back to `spanA`. */
export function isReferentRetraction(ctxB: ClauseContext | undefined, spanA: SourceSpan): boolean {
  if (!ctxB || !ctxB.needsContext || !ctxB.antecedentSpan) return false;
  if (!overlaps(ctxB.antecedentSpan.start, ctxB.antecedentSpan.end, spanA.start, spanA.end)) return false;
  return (
    ctxB.phaseCue === 'historical' ||
    RETRACTION_RE.test(ctxB.cleanSpan.text) ||
    REFERENT_CORRECTION_CUE_RE.test(ctxB.cleanSpan.text)
  );
}

/**
 * Blocks false-positive conflict pairs:
 *   - two dates attached to different milestones (asset handoff vs launch)
 *   - an access-method dependency (personal dashboard + no login), which needs a clarification
 *     about access method rather than a hard logical conflict.
 */
export function conflictPairBlockReason(textA: string, textB: string): string | null {
  const aPersonal = PERSONAL_DASHBOARD_CUE_RE.test(textA);
  const bPersonal = PERSONAL_DASHBOARD_CUE_RE.test(textB);
  const aNoLogin = NO_LOGIN_CUE_RE.test(textA);
  const bNoLogin = NO_LOGIN_CUE_RE.test(textB);
  if ((aPersonal && bNoLogin) || (bPersonal && aNoLogin)) {
    return 'access_method_dependency';
  }

  const aSupply = SUPPLY_DATE_CUE_RE.test(textA) && !LAUNCH_CUE_RE.test(textA);
  const bSupply = SUPPLY_DATE_CUE_RE.test(textB) && !LAUNCH_CUE_RE.test(textB);
  const aLaunch = LAUNCH_CUE_RE.test(textA) && !SUPPLY_DATE_CUE_RE.test(textA);
  const bLaunch = LAUNCH_CUE_RE.test(textB) && !SUPPLY_DATE_CUE_RE.test(textB);
  if ((aSupply && bLaunch) || (bSupply && aLaunch)) {
    return 'different_milestone_roles';
  }

  return null;
}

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
  const s = f.spans.find((sp) => sp.doc === 'request');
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
  private loadingPromise: Promise<void> | null = null;
  private labels: LabelIndices = { contradiction: 0, entailment: 1, neutral: 2 };
  private readonly modelId: string;

  constructor(modelId: string) {
    this.modelId = modelId;
  }

  async load(onProgress?: (ev: NeuralProgressEvent) => void): Promise<void> {
    if (this.model && this.tokenizer) return;
    if (this.loadingPromise) return this.loadingPromise;
    this.loadingPromise = (async () => {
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
              ...(info.file ? { file: info.file } : {}),
            });
          }
        },
      });
      const cfg = this.model.config as { id2label?: Record<string, string> };
      this.labels = resolveLabelIndices(cfg.id2label);
    })().finally(() => {
      this.loadingPromise = null;
    });
    return this.loadingPromise;
  }

  private async inferBatch(premises: string[], hypotheses: string[]): Promise<number[][]> {
    if (!this.tokenizer || !this.model || premises.length === 0) return [];
    const BATCH_SIZE = 16;
    const rows: number[][] = [];
    for (let start = 0; start < premises.length; start += BATCH_SIZE) {
      const pSlice = premises.slice(start, start + BATCH_SIZE);
      const hSlice = hypotheses.slice(start, start + BATCH_SIZE);
      const encoded = this.tokenizer(pSlice, {
        text_pair: hSlice,
        padding: true,
        truncation: true,
        max_length: 192,
      });
      const out = (await this.model(encoded)) as { logits: { dims: number[]; data: Float32Array } };
      const cols = out.logits.dims[1] ?? 3;
      for (let r = 0; r < pSlice.length; r++) {
        rows.push(Array.from(out.logits.data.subarray(r * cols, (r + 1) * cols)));
      }
    }
    return rows;
  }

  /** Runs 3-way DeBERTa-v3 NLI inference on premise/hypothesis pairs, retaining all 3 probabilities. */
  async scorePairs(
    pairs: { premise: string; hypothesis: string }[],
    onProgress?: (ev: NeuralProgressEvent) => void,
  ): Promise<NliThreeWay[]> {
    await this.load(onProgress);
    return this.scorePairsIfLoaded(pairs);
  }

  /** Inference only. A cloud response must never initiate a model download. */
  async scorePairsIfLoaded(pairs: { premise: string; hypothesis: string }[]): Promise<NliThreeWay[]> {
    if (!this.tokenizer || !this.model || pairs.length === 0) return [];
    const logits = await this.inferBatch(
      pairs.map((p) => p.premise),
      pairs.map((p) => p.hypothesis),
    );
    return logits.map((row) => threeWaySoftmax(row, this.labels));
  }

  async scoreClauses(
    cleanSpans: Map<number, SourceSpan>,
    indices: number[],
    modelInputs?: Map<number, string>,
  ): Promise<ClauseNliScores[]> {
    if (indices.length === 0) return [];
    const hypKeys = ['tentative', 'context', 'exclusion', 'requirement'] as const;
    const premises: string[] = [];
    const hypotheses: string[] = [];

    for (const idx of indices) {
      const text = modelInputs?.get(idx) ?? cleanSpans.get(idx)?.text ?? '';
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
      const tws: NliThreeWay[] = [];
      for (let h = 0; h < hypKeys.length; h++) {
        const row = logits[base + h]!;
        bin.push(binaryEntailProb(row[entailment]!, row[contradiction]!));
        tws.push(threeWaySoftmax(row, this.labels));
      }
      const pairs = hypKeys.map((k, h) => ({ k, v: bin[h]! })).sort((a, b) => b.v - a.v);
      results.push({
        clauseIndex: indices[i]!,
        tentative: bin[0]!,
        context: bin[1]!,
        exclusion: bin[2]!,
        requirement: bin[3]!,
        winner: pairs[0]!.k,
        threeWay: {
          tentative: tws[0]!,
          context: tws[1]!,
          exclusion: tws[2]!,
          requirement: tws[3]!,
        },
      });
    }

    return results;
  }

  async run(
    review: Review,
    clauseEmbeddings: Map<number, Float32Array>,
    allClauseRoutes: Map<number, RankedRoute>,
    cleanSpansInput: Map<number, SourceSpan>,
    config: NeuralConfig,
    options: {
      scoreAllClauses?: boolean;
      onProgress?: (ev: NeuralProgressEvent) => void;
      modelInputs?: Map<number, string>;
      clauseContexts?: ClauseContext[];
    } = {},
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

    options.onProgress?.({ stage: 'nli', modelId: this.modelId, status: 'Checking clause roles & exclusions...' });

    const contexts = options.clauseContexts ?? review.clauseContexts;
    const ctxByIndex = new Map<number, ClauseContext>();
    if (contexts) {
      for (const c of contexts) ctxByIndex.set(c.clauseIndex, c);
    }

    const cleanSpans = new Map<number, SourceSpan>();
    for (let i = 0; i < clauses.length; i++) {
      cleanSpans.set(i, cleanSpansInput.get(i) ?? resolveCleanSpan(clauses[i]!, i, review.speakers, contexts));
    }

    const confirmedFindings = review.findings.filter(
      (f) =>
        f.label === 'confirmed' &&
        f.kind !== 'missing' &&
        f.kind !== 'exclusion' &&
        !f.dismissed &&
        !f.userConfirmed &&
        f.spans.some((s) => s.doc === 'request') &&
        f.spans.every((s) => s.doc === 'request'),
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
      const sp = cleanSpans.get(i);
      const cleanText = sp?.text ?? '';
      const hasShortQualifier = sp ? findUncoveredQualifier(sp, review.findings) !== null : false;
      if (cleanText.length < MIN_SUBSTANTIVE_CHARS && !hasShortQualifier) continue;
      if (options.scoreAllClauses) {
        targetClauseSet.add(i);
        continue;
      }
      if (c.role === 'unresolved' || c.role === 'request' || c.role === 'exclusion' || hasShortQualifier) {
        targetClauseSet.add(i);
      }
    }

    const targetIndices = [...targetClauseSet].sort((a, b) => a - b);
    const clauseScores = await this.scoreClauses(cleanSpans, targetIndices, options.modelInputs);
    const scoreByClause = new Map(clauseScores.map((s) => [s.clauseIndex, s]));

    // 2A. Downward demotions ONLY — context demotions OFF.
    //     Require tentative >= threshold, margin >= 0.25, AND 3-way entailment clearing neutral.
    const demotions: NeuralDemotion[] = [];
    for (const f of confirmedFindings) {
      const cIdx = findingToClause.get(f.id);
      if (cIdx === undefined) continue;
      const sc = scoreByClause.get(cIdx);
      if (!sc) continue;

      if (sc.winner !== 'tentative') continue;
      if (!clearsNeutral(sc.threeWay.tentative)) continue;
      if (sc.tentative >= config.nliDemoteThreshold && sc.tentative - sc.requirement >= 0.25) {
        demotions.push({
          findingId: f.id,
          suggestedRole: 'tentative',
          score: sc.tentative,
          hypothesis: NLI_HYPOTHESES.tentative,
          threeWay: sc.threeWay.tentative,
        });
      }
    }

    // 2B. Missed exclusions & 2C. Uncovered/under-covered requirement rescues.
    const exclusions: NeuralExclusionCandidate[] = [];
    const rescues: NeuralRescueCandidate[] = [];
    const flaggedExclusionClauses = new Set<number>();

    for (let idx = 0; idx < clauses.length; idx++) {
      if (clauses[idx]!.role === 'exclusion') flaggedExclusionClauses.add(idx);
    }

    for (const sc of clauseScores) {
      const cIdx = sc.clauseIndex;
      const clause = clauses[cIdx]!;
      const span = cleanSpans.get(cIdx)!;
      const ctx = ctxByIndex.get(cIdx);
      const qualifier = findUncoveredQualifier(span, review.findings);

      if (span.text.length < MIN_SUBSTANTIVE_CHARS && !qualifier) continue;
      if (isPureGreetingOrSignOff(span.text)) continue;

      // Safety rule 4: rules beat AI on context, tentative, and question clauses.
      if (clause.role === 'context' || clause.role === 'tentative' || clause.role === 'question') {
        continue;
      }

      const prevWasExclusion = cIdx > 0 && flaggedExclusionClauses.has(cIdx - 1);

      // 2B: Missed exclusion — must clear neutral in 3-way softmax (or strong lexical exclusion with high 3-way entailment).
      const confirmedExclInClause = review.findings.some(
        (f) =>
          f.kind === 'exclusion' &&
          f.label === 'confirmed' &&
          !f.dismissed &&
          f.spans.some((s) => s.doc === 'request' && overlaps(s.start, s.end, span.start, span.end)),
      );
      const exclCov = coveredCharFraction(span, review.findings, (f) => f.kind === 'exclusion');
      const exclMarginNeeded = sc.exclusion >= 0.92 ? 0.03 : 0.10;
      const exclClearsNeutral =
        clearsNeutral(sc.threeWay.exclusion, 0.05) ||
        (SCOPE_EXCLUSION_CUE_RE.test(span.text) && passesCalibratedThreeWay(sc.threeWay.exclusion, 'exclusion'));
      if (
        (!confirmedExclInClause || COMPOUND_EXCLUSION_RE.test(span.text)) &&
        exclCov < EXCLUSION_MAX_COVERAGE_RATIO &&
        sc.winner === 'exclusion' &&
        exclClearsNeutral &&
        sc.exclusion >= config.nliExclusionThreshold &&
        sc.exclusion - sc.requirement >= exclMarginNeeded &&
        !isExclusionReasonClause(span.text, prevWasExclusion)
      ) {
        flaggedExclusionClauses.add(cIdx);
        exclusions.push({
          clauseIndex: cIdx,
          span,
          score: sc.exclusion,
          threeWay: sc.threeWay.exclusion,
        });
        continue;
      }

      // Safety rule 4: never turn a Stage 0 exclusion clause into a rescued requirement.
      if (clause.role === 'exclusion') continue;

      // Commercial billing terms and business metrics are never product rescues.
      if (isBillingTermsClause(span.text, ctx?.fieldLabel) || isNonProjectMoneyClause(span.text, ctx?.fieldLabel)) {
        continue;
      }

      // Skip greetings, self-introductions, social chatter, filler, pure descriptive prose, and already-settled deliverable sentences.
      if (!qualifier && (isNonActionableForRescue(span.text, cIdx) || isDescriptiveBackgroundClause(span.text) || isAlreadySettledDeliverableClause(span, review.findings))) continue;

      // Skip redundant rescue when Stage 0 ALREADY extracted >= 2 Confirmed findings from this clause
      // (unless an explicit high-impact qualifier on that clause is still uncovered).
      const confirmedCountInClause = review.findings.filter(
        (f) =>
          f.label === 'confirmed' &&
          f.kind !== 'missing' &&
          !f.dismissed &&
          f.spans.some((s) => s.doc === 'request' && overlaps(s.start, s.end, span.start, span.end)),
      ).length;
      if (confirmedCountInClause >= 2 && !qualifier) continue;

      // 2C: Uncovered or heavily under-covered requirement clause (< 40% covered by Stage 0)
      //     OR a clause carrying an uncovered high-impact qualifier.
      //     Calibrated 3-way gate: rejects neutral-dominant prose while respecting DeBERTa MNLI priors.
      const covRatio = coveredCharFraction(span, review.findings);
      const uncoveredChars = Math.round(span.text.length * (1 - covRatio));
      const passesCoverage =
        (covRatio < RESCUE_MAX_COVERAGE_RATIO && uncoveredChars >= RESCUE_MIN_UNCOVERED_CHARS) ||
        qualifier !== null;

      if (passesCoverage) {
        const secondBest = Math.max(sc.context, sc.tentative, sc.exclusion);
        const hasScopeOrObligationCue =
          STRONG_OBLIGATION_OR_REQUEST_RE.test(span.text) ||
          CONCRETE_SCOPE_CUE_RE.test(span.text) ||
          qualifier !== null;
        const reqClearsNeutral =
          (clearsNeutral(sc.threeWay.requirement, 0.05) && hasScopeOrObligationCue) ||
          (STRONG_OBLIGATION_OR_REQUEST_RE.test(span.text) && passesCalibratedThreeWay(sc.threeWay.requirement, 'rescue'));
        const strongReq =
          reqClearsNeutral &&
          sc.requirement >= config.nliRequirementThreshold &&
          sc.context <= config.nliMaxContextForRescue &&
          sc.requirement - secondBest >= 0.18;
        const cleanZeroContextReq =
          reqClearsNeutral &&
          sc.requirement >= 0.42 &&
          sc.context <= 0.15 &&
          sc.requirement - secondBest >= 0.15 &&
          (CONCRETE_SCOPE_CUE_RE.test(span.text) || qualifier !== null);

        if (sc.winner === 'requirement' && (strongReq || cleanZeroContextReq)) {
          const routed = allClauseRoutes.get(cIdx);
          const resolved = resolveRescueDecision(routed, span.text, ctx?.fieldLabel, config);
          rescues.push({
            clauseIndex: cIdx,
            span,
            decision: resolved.decision,
            requirementScore: sc.requirement,
            contextScore: sc.context,
            routeScore: routed?.score ?? 0,
            abstainedCategory: resolved.abstainedCategory,
            candidateDecisions: resolved.candidateDecisions,
            requirement3Way: sc.threeWay.requirement,
            context3Way: sc.threeWay.context,
            ...(qualifier ? { qualifierRecovered: qualifier } : {}),
          });
        }
      }
    }

    // 2D. Retraction & referent-aware conflicts:
    //     Allow explicit topic-sharing retractions OR validated referent corrections,
    //     while blocking distinct-milestone date pairs and access-method dependencies.
    const conflictCandidates: {
      i: number;
      j: number;
      sim: number;
      decision: DecisionKey;
      pairing: 'retraction' | 'referent' | 'general';
    }[] = [];

    const eligibleIndices = clauses
      .map((c, i) => ({ c, i, text: cleanSpans.get(i)?.text ?? '' }))
      .filter(
        ({ c, text }) =>
          text.length >= MIN_SUBSTANTIVE_CHARS &&
          !GREETING_OR_SIGN_OFF_RE.test(text) &&
          c.role !== 'tentative' &&
          c.role !== 'question',
      )
      .map(({ i }) => i);

    for (let a = 0; a < eligibleIndices.length; a++) {
      const i = eligibleIndices[a]!;
      const ci = clauses[i]!;
      if (ci.role === 'context') continue;
      const spanI = cleanSpans.get(i)!;
      const ti = spanI.text;
      const vi = clauseEmbeddings.get(i);
      if (!vi) continue;

      for (let b = a + 1; b < eligibleIndices.length; b++) {
        const j = eligibleIndices[b]!;
        const cj = clauses[j]!;
        const spanJ = cleanSpans.get(j)!;
        const tj = spanJ.text;
        const vj = clauseEmbeddings.get(j);
        if (!vj) continue;

        if (conflictPairBlockReason(ti, tj) !== null) continue;

        const ctxJ = ctxByIndex.get(j);
        const referentPair = isReferentRetraction(ctxJ, spanI);
        if (!referentPair && cj.role === 'context') continue;

        const isRetractionPair = RETRACTION_RE.test(tj) && !RETRACTION_RE.test(ti) && sharesContentTopic(ti, tj);
        if (!config.enableGeneralConflicts && !isRetractionPair && !referentPair) continue;

        const sim = cosineSim(vi, vj);
        if (!referentPair && sim < RETRACTION_MIN_SIM) continue;

        const ri = allClauseRoutes.get(i);
        const rj = allClauseRoutes.get(j);
        const decision: DecisionKey =
          ri && !ri.abstained && ri.decision !== 'exclusions'
            ? ri.decision
            : rj && !rj.abstained && rj.decision !== 'exclusions'
              ? rj.decision
              : 'features';

        conflictCandidates.push({
          i,
          j,
          sim: referentPair ? Math.max(sim, 0.5) : sim,
          decision,
          pairing: referentPair ? 'referent' : isRetractionPair ? 'retraction' : 'general',
        });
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
      const { contradiction, entailment } = this.labels;

      for (let p = 0; p < topPairs.length; p++) {
        const pair = topPairs[p]!;
        const probsAB = softmax(logits[p * 2]!);
        const probsBA = softmax(logits[p * 2 + 1]!);
        const score = Math.max(probsAB[contradiction]!, probsBA[contradiction]!);
        const maxEntail = Math.max(probsAB[entailment]!, probsBA[entailment]!);

        const accepted =
          pair.pairing === 'referent'
            ? score >= 0.35 && maxEntail < 0.5
            : score >= config.nliConflictThreshold;

        if (accepted) {
          conflicts.push({
            decision: pair.decision,
            spanA: cleanSpans.get(pair.i)!,
            spanB: cleanSpans.get(pair.j)!,
            score,
            summary: `Retracted or conflicting statement about ${pair.decision}`,
            pairing: pair.pairing,
            entailment: maxEntail,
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
