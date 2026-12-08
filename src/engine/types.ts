/**
 * BriefReady engine contract (Round 2, written 5 Dec 2026 inside the build window).
 *
 * Owner: Claude (src/engine/**). Changes to this file need a note in
 * coordination/ and are merged by Codex (ruling 2.4 in BRIEFREADY_COORDINATION.md).
 *
 * Rule this contract exists to enforce: a point is Confirmed only when every
 * span it carries matches the original request exactly, and its wording is
 * definite. Everything the engine cannot prove stays Unclear or Missing.
 */

/** The three labels. Missing findings never carry spans. */
export type Label = 'confirmed' | 'unclear' | 'missing';

/** The 12 decisions the readiness score counts (ruling 2.3). */
export type DecisionKey =
  | 'deliverable'
  | 'pages'
  | 'features'
  | 'integrations'
  | 'exclusions'
  | 'content'
  | 'assets'
  | 'platform'
  | 'hosting'
  | 'deadline'
  | 'budget'
  | 'acceptance';

/** Which text a span points into. Round 2 only uses 'request'; replies arrive in Round 3. */
export type SpanDoc = 'request' | `reply-${number}`;

/** An exact slice of the source text: text === source.slice(start, end). */
export interface SourceSpan {
  doc: SpanDoc;
  start: number;
  end: number;
  text: string;
}

/** What kind of point a finding is. */
export type FindingKind =
  | 'item' // a requested thing: deliverable, page, feature, integration, platform, date, amount...
  | 'exclusion' // something the client explicitly does not want
  | 'vague' // a word with no measurable meaning ("modern", "ASAP")
  | 'hedge' // a requested thing stated tentatively ("maybe a blog")
  | 'alternative' // two options offered ("WordPress or Webflow", "3 or 4 pages")
  | 'conflict' // two different values for one decision ("10 Dec" and "end of month")
  | 'tension' // two quoted cues that pull against each other ("simple" + a large feature list)
  | 'review' // a definite request the rules could not map; quoted so it never disappears (Needs your review)
  | 'missing'; // a decision the request does not mention

export type FindingSource = 'rules' | 'ai' | 'user';

/**
 * What a clause is doing, decided before familiar nouns are matched (repair, 5 Dec).
 * "The existing website is for reference only" is context even though "website" is a known word.
 */
export type ClauseRole = 'request' | 'exclusion' | 'tentative' | 'context' | 'question' | 'unresolved';

/** Semantic role of a monetary amount before it can confirm a project budget. */
/** 'other_price' is a figure about something else: a past vendor's quote, last year's event cost, a fee the client charges. */
export type MonetaryRole = 'project_price' | 'installment' | 'turnover' | 'operating_cost' | 'other_price' | 'unknown';

/** Semantic role of a date/milestone before it can confirm a launch deadline. */
export type MilestoneRole = 'launch' | 'asset_handoff' | 'content_handoff' | 'beta' | 'event' | 'unknown';

/** Polarity of a finding relation. */
export type ScopePolarity = 'include' | 'exclude' | 'unclear';

/** Release phase a clause or finding belongs to. */
export type ScopePhase = 'current' | 'later' | 'historical' | 'unknown';

/** Single-parser context emitted per clause and shared across rules, router, and NLI. */
export interface ClauseContext {
  clauseIndex: number;
  rawSpan: SourceSpan;
  cleanSpan: SourceSpan;
  sentenceSpan: SourceSpan;
  speakerSpan?: SourceSpan;
  speakerName?: string;
  turnIndex: number;
  fieldLabel?: string;
  antecedentSpan?: SourceSpan;
  antecedentSubject?: string;
  antecedentDecision?: DecisionKey;
  phaseCue: ScopePhase;
  scopeCues: string[];
  needsContext: boolean;
}

/** Typed semantic relation backing a finding, validated upstream of brief/checklist generation. */
export interface FindingRelation {
  actor?: string;
  subject?: string;
  polarity: ScopePolarity;
  phase: ScopePhase;
  monetaryRole?: MonetaryRole;
  milestoneRole?: MilestoneRole;
  userPaymentEvidence?: boolean;
  supportingSpanIds?: string[];
  ambiguous?: boolean;
}

/** One clause of the request with its role. text === request.slice(start, end). */
export interface ClauseReading {
  start: number;
  end: number;
  text: string;
  role: ClauseRole;
}

/** The structured shape of a finding read from a whole clause rather than a single noun. */
export type FindingFacet = 'requirement' | 'responsibility' | 'acceptance' | 'constraint';

/** A measurable limit. "under 2 MB" is '<' (exactly 2 MB fails); "at most 2 MB" is '<='. */
export interface Constraint {
  object: string;
  comparator: '<' | '<=' | '>' | '>=' | '=' | 'between';
  value: number;
  /** Upper bound for 'between'. */
  max?: number;
  unit: string;
}

export interface Finding {
  id: string;
  decision: DecisionKey;
  kind: FindingKind;
  label: Label;
  /** Short normalised value, e.g. "3 pages", "Contact form", "2026-12-10". */
  value: string;
  /** Exact quotes. Empty only for kind 'missing'. Two or more for conflicts and tensions. */
  spans: SourceSpan[];
  /** Plain-language reason for the label. */
  reason: string;
  source: FindingSource;
  isExclusion?: boolean;
  /** Set when the finding was read from a whole clause: an actor's ability, an owner, a sign-off or a limit. */
  facet?: FindingFacet;
  /** Set for facet 'constraint'. */
  constraint?: Constraint;
  /** Typed semantic relation for monetary, milestone, payment, scope, and phase validation. */
  relation?: FindingRelation;
  /** True when the classifier abstained from assigning a definite category. */
  abstainedCategory?: boolean;
  /** Top candidate decisions considered when abstaining or routing. */
  candidateDecisions?: DecisionKey[];
  /** Set by the UI when the person confirms or dismisses a finding. Never changes spans. */
  userConfirmed?: boolean;
  dismissed?: boolean;
}

export type QuestionTier = 'P0' | 'P1' | 'P2';

export interface DecisionMeta {
  key: DecisionKey;
  title: string;
  tier: QuestionTier;
  /** Position in the fixed question order (ruling 2.5); lower asks first. */
  order: number;
}

export interface DecisionStatus extends DecisionMeta {
  label: Label;
  findingIds: string[];
}

export interface ClientQuestion {
  id: string;
  decision: DecisionKey;
  tier: QuestionTier;
  text: string;
  /** The client's own words the question cites (may be empty for Missing decisions). */
  quotes: string[];
}

export interface BriefField {
  key: DecisionKey;
  title: string;
  /** Built from Confirmed findings only. null means "To be confirmed". */
  value: string | null;
  /** True when some of this decision is Confirmed but other points are still open. */
  partial: boolean;
  findingIds: string[];
}

/**
 * 'responsibility' (who supplies what, by when) and 'constraint' (a measurable limit) were added
 * in the repair; both are Confirmed rows and print in their own export sections.
 */
export type ChecklistKind = 'deliverable' | 'page' | 'feature' | 'integration' | 'responsibility' | 'constraint' | 'exclusion' | 'open';

export interface ChecklistItem {
  id: string;
  kind: ChecklistKind;
  text: string;
  /** Confirmed items are backed by findings; 'open' items are To be confirmed slots. */
  open: boolean;
  findingIds: string[];
}

export interface GroundingReport {
  /** Spans checked across Confirmed and Unclear findings. */
  checked: number;
  /** Spans whose text matches the request exactly at [start, end]. */
  matched: number;
  /** Brief fields with a value that no Confirmed finding supports. Must be 0. */
  invented: number;
  /** Confirmed findings violating typed FindingRelation invariants. Must be 0 for ok. */
  invalidRelations?: number;
  ok: boolean;
}

export interface Review {
  request: string;
  isEmpty: boolean;
  findings: Finding[];
  decisions: DecisionStatus[];
  readiness: { confirmed: number; total: 12 };
  brief: BriefField[];
  checklist: ChecklistItem[];
  questions: ClientQuestion[];
  /** Ranked open points past the client-message cap. They move into the message as earlier points are settled. */
  laterQuestions?: ClientQuestion[];
  grounding: GroundingReport;
  /** Chat speaker prefixes ("sarah:", "Sarah Chen:") recognised and excluded from analysis. */
  speakers: SourceSpan[];
  /** Every clause with its role. Optional so stored sessions from before the repair still load. */
  clauses?: ClauseReading[];
  /** Single-parser per-clause context shared across rules and optional on-device AI. */
  clauseContexts?: ClauseContext[];
}

/* ---------------- Editable draft (the UI edits this, never the Review) ---------------- */

export interface DraftField {
  key: DecisionKey;
  title: string;
  /** Current text. null renders as "To be confirmed". */
  value: string | null;
  /** The engine's original value, for "Reset". */
  original: string | null;
  edited: boolean;
  /** Set when the value was saved from a guided-review answer, so exports can say so. */
  answeredInReview?: boolean;
  /** Set when "Let AI decide" chose the value; the brief and exports ask the person to check it. */
  decidedByAi?: boolean;
  /** Which AI or rule picked the value ("Gemini", "Groq", "OpenRouter", "Chrome AI", "Rules"), for the brief's tag. */
  decidedBy?: string;
  /** The client question this value answered, so Undo can put the question back. */
  answeredQuestionId?: string;
  /** The guided-review answer on its own; value also keeps the facts the rules had confirmed. */
  reviewAnswer?: string;
  /** Separate manual custom wording added by the person, distinct from source quotes and AI picks. */
  customWording?: string;
}

export interface DraftChecklistItem {
  id: string;
  kind: ChecklistKind;
  text: string;
  original: string;
  open: boolean;
  done: boolean;
  edited: boolean;
  /** True for items the person added by hand. */
  added: boolean;
}

export interface DraftQuestion {
  id: string;
  decision: DecisionKey | null;
  tier: QuestionTier | null;
  text: string;
  original: string;
  included: boolean;
  edited: boolean;
  added: boolean;
  /** Custom reply choices added manually on Step 3 Client questions (option D, E, ...). */
  customOptions?: string[];
}

export interface Draft {
  title: string;
  fields: DraftField[];
  checklist: DraftChecklistItem[];
  questions: DraftQuestion[];
  /** Open points waiting past the message cap (from Review.laterQuestions). Optional so older sessions load. */
  reserve?: DraftQuestion[];
}

export const TO_BE_CONFIRMED = 'To be confirmed';
