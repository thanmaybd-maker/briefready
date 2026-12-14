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
  /** Model that produced this finding, if recorded by the local merge. */
  aiContributor?: string;
  isExclusion?: boolean;
  /** Set when the finding was read from a whole clause: an actor's ability, an owner, a sign-off or a limit. */
  facet?: FindingFacet;
  /** Set for facet 'constraint'. */
  constraint?: Constraint;
  /** Typed semantic relation for monetary, milestone, payment, scope, and phase validation. */
  relation?: FindingRelation;
  /** True when the classifier abstained from assigning a definite category. */
  abstainedCategory?: boolean;
  /**
   * Round 3: the on-device AI filed this under `decision` as a close call ("Filed under X — check"). It is shown under
   * that decision but, like an abstained finding, does not change the decision's status; the client question asks the
   * person to confirm the filing. `candidateDecisions` names the runner-up.
   */
  tentativeFiling?: boolean;
  /** Top candidate decisions considered when abstaining or routing. */
  candidateDecisions?: DecisionKey[];
  /** Set by the UI when the person confirms or dismisses a finding. Never changes spans. */
  userConfirmed?: boolean;
  dismissed?: boolean;
  /**
   * Round 3: id of the reply finding that settled this one ("go with 15 November" after a conflict). The finding
   * stays in `review.findings` as history and keeps its quotes, but counts like a dismissed one for decisions,
   * the brief, the checklist and the questions.
   */
  supersededBy?: string;
  /** Round 3: id of the dependency rule behind an implied-conflict tension (src/engine/dependencies.ts). */
  dependency?: string;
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
  /** Round 3: values the client wants after launch (phase 2). Never part of `value`. */
  later?: LaterValue[];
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
  /** Round 3: 'later' items are kept out of the launch scope. Absent means 'launch'. */
  phase?: ScopeGroup;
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
  /** Round 3: client replies merged into this review, in order. Their quotes use doc `reply-${index}`. */
  replies?: ReplyDoc[];
}

/* ---------------- Editable draft (the UI edits this, never the Review) ---------------- */

/** A saved settled state of a DraftField so Undo restores the prior answer before clearing to empty. */
export interface DraftFieldSnapshot {
  value: string | null;
  edited: boolean;
  answeredInReview?: boolean;
  decidedByAi?: boolean;
  decidedBy?: string;
  answeredQuestionId?: string;
  reviewAnswer?: string;
  manualAnswer?: string;
  customWording?: string;
  clientAnswer?: { value: string; quote: string };
  decisionEvidence?: { value: string; quote?: string; source: string };
}

export interface DraftField {
  /** The original words behind a live answer. Valid only while its value still matches. */
  clientAnswer?: { value: string; quote: string };
  /** Evidence recorded when a suggestion is accepted, independent of later service health. */
  decisionEvidence?: { value: string; quote?: string; source: string };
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
  /** The person's earlier answer when a separate AI addition is layered over it. */
  manualAnswer?: string;
  /** Separate manual custom wording added by the person, distinct from source quotes and AI picks. */
  customWording?: string;
  /** Prior settled values of this field (oldest to newest), so Undo restores the previous answer before clearing. */
  previousValues?: DraftFieldSnapshot[];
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
  /** Round 3: launch or later. Absent means 'launch'. */
  phase?: ScopeGroup;
  /** Round 3: set when the person moved the item between Launch and Later; re-checks keep their choice. */
  movedByPerson?: boolean;
}

export interface DraftQuestion {
  /** An original quote carried into a decision before the question is hidden. */
  sourceQuote?: string;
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
  /** Reopen only the question that a Later-to-Launch move hid. */
  hiddenByPromotion?: boolean;
}

export interface SentSnapshot {
  sentScopeId: string;
  sentQuestionIds: string[];
  sentOptions: Record<string, string[]>;
  sentQuestions: { id: string; text: string; answered: boolean }[];
}

export interface RemovedChecklistEntry {
  id: string;
  kind: ChecklistKind;
  original: string;
  text: string;
  phase?: ScopeGroup;
}

export interface Draft {
  /** Local comparison point from the owner's explicit Finish review action. */
  finishedAgreement?: string;
  /** Incoming answers awaiting an owner decision, separate from accepted answers. */
  pendingReplyConflicts?: { decision: DecisionKey | null; questionId?: string; text: string }[];
  /** Independent answers for custom questions without a decision field. */
  questionAnswers?: Record<string,
    | { text: string; answer: string; key: DecisionKey; by: 'person' | 'ai' }
    | { text: string; answer: string; key: null; by: 'client'; quote: SourceSpan; scopeId?: string }
  >;
  /** Prior distinct message layouts. Old drafts have only the active sent snapshot. */
  previousSends?: SentSnapshot[];
  /** Engine checklist items explicitly deleted by the person, so exports, Later, and rebases do not resurrect them. */
  removedChecklist?: RemovedChecklistEntry[];
  title: string;
  fields: DraftField[];
  checklist: DraftChecklistItem[];
  questions: DraftQuestion[];
  /** Open points waiting past the message cap (from Review.laterQuestions). Optional so older sessions load. */
  reserve?: DraftQuestion[];
  /**
   * Round 3: ids of the questions in the client message as it was last copied, in message order.
   * A numbered reply ("2. 40k") is matched against this list. Set by recordSentQuestions.
   */
  sentQuestionIds?: string[];
  /** Scope reference for the last question snapshot, including its order and lettered choices. */
  sentScopeId?: string;
  /** Most recent zero-question scope confirmation accepted from a client reply. */
  confirmedScope?: { scopeId: string; replyIndex: number };
  /** Wording at the last message and the client answers actually applied to it. Optional for older drafts. */
  sentQuestions?: { id: string; text: string; answered: boolean }[];
  /**
   * Round 3: the lettered replies each sent question showed (A, B, C...), exactly as copied, keyed by question id.
   * A reply such as "1A, 2C" is read against this list. Set by recordSentQuestions using the supplied choices or built-in presets.
   */
  sentOptions?: Record<string, string[]>;
}

export const TO_BE_CONFIRMED = 'To be confirmed';

/* ---------------- Round 3 contract (frozen 10 Dec 2026; owner Claude, src/engine/**) ---------------- */

/** Launch scope or later (phase 2). Readiness still counts the 12 launch decisions only. */
export type ScopeGroup = 'launch' | 'later';

/** A value the client wants after launch, with the findings that back it. */
export interface LaterValue {
  value: string;
  findingIds: string[];
}

/** One client reply after the original request. Its quotes use doc `reply-${index}`; index starts at 1. */
export interface ReplyDoc {
  index: number;
  text: string;
  /** Optional display label, e.g. "Reply 1" or the sender's name. */
  label?: string;
}

/** The whole thread: the original request plus each merged client reply, in order. */
export interface Conversation {
  request: string;
  replies: ReplyDoc[];
}

/** Every document's text keyed by its SpanDoc id, so grounding can check quotes from any message. */
export type DocText = { request: string } & { [doc: `reply-${number}`]: string | undefined };

/** What a reply does to one decision. */
export type ChangeKind =
  | 'answers' // fills an open decision or answers a sent question
  | 'resolves' // settles a conflict or an alternative ("go with 19 March")
  | 'adds' // a new requirement that was not in the request
  | 'removes' // the client now excludes something
  | 'changes' // replaces a value that was already confirmed
  | 'defers' // moves an item to later (phase 2)
  | 'unclear' // could not be matched to one question, or is tentative; never applied by default
  | 'restates'; // repeats what the brief already has; shown, changes nothing

/** One proposed change from a reply. The person accepts or rejects it; nothing applies on its own. */
export interface ReplyChange {
  /** Stable across re-analysis of the same text: `${doc}:${decision}:${start}-${end}`. */
  id: string;
  decision: DecisionKey;
  kind: ChangeKind;
  before: { value: string | null; label: Label; findingIds: string[]; quotes: SourceSpan[] };
  after: { value: string | null; label: Label; phase?: ScopeGroup };
  /** Exact slices of the reply (doc `reply-${n}`). Empty only for kind 'unclear' with no usable text. */
  quotes: SourceSpan[];
  /** The sent client question this answers, when known. */
  answersQuestionId?: string;
  /** Plain-language reason shown on the change card. */
  reason: string;
  /** True when the person edited this field; applying needs an explicit keep-mine / use-client choice. */
  touchesEditedField: boolean;
  /** True only for definite, matched, grounded changes. Unclear changes always start as not applied. */
  defaultAccept: boolean;
  /**
   * Ids of request findings this change settles when it is accepted (they become `supersededBy` the new finding).
   * Optional so a hand-made analysis (the UI mock) still compiles; absent means none.
   */
  supersedes?: string[];
}

/** The engine's reading of one reply before anything is applied. */
export interface ReplyAnalysis {
  /** The sent layout selected by marker or by the freelancer. */
  scopeId?: string;
  /** Custom answers never create findings in an unrelated core decision. */
  customAnswers?: { id: string; questionId: string; text: string; answer: string; quote: SourceSpan }[];
  /** A client acknowledged this exact scope without asking for a scope change. */
  scopeConfirmation?: string;
  /** The index this reply will get when applied (1 for the first reply). */
  replyIndex: number;
  /** The reply text exactly as pasted. */
  text: string;
  changes: ReplyChange[];
  /** Reply clauses that match no question or decision. Shown to the person, never dropped. */
  unmatched: SourceSpan[];
  /** Set when the same text was already merged as that reply index: nothing applies again. */
  duplicateOf?: number;
  /** A client link reply referred to a different or unavailable question snapshot. */
  scopeMismatch?: boolean;
  /** Sent questions the reply does not answer. */
  stillOpenQuestionIds: string[];
}

/** The person's choice for a change that touches a field they edited. Default is 'keep-mine'. */
export type EditChoice = 'keep-mine' | 'use-client';
