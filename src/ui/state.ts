import { agreementKey } from '../engine/agreement';
import { reconcileAiDraft } from './decide';
import { reduceAiEdits, readCloudPreference, type AiEditAction, type AiEditState } from './aiEdits';
import { markLiveUndone, receiveLive, resolveLive, type Publication } from './liveMerge';
import type { LiveReply } from './liveApi';
import {
  addChecklistItem,
  addCloudItem,
  addCustomWording,
  addQuestion,
  addQuestionOption,
  analyze,
  applyFindingChanges,
  buildReview,
  createDraft,
  editChecklistItem,
  editField,
  editQuestion,
  editQuestionAnswer,
  isSettledLaunchField,
  META,
  moveChecklistItem,
  moveQuestion,
  NON_COMMITTING_ANSWER_RE,
  rebaseDraft,
  recordSentQuestions,
  removeChecklistItem,
  removeQuestion,
  resetField,
  saveReviewAnswer,
  toggleChecklistItem,
  toggleQuestion,
  undoDecision,
  type Conversation,
  type DecisionKey,
  type Draft,
  type EditChoice,
  type Label,
  type ReplyAnalysis,
  type Review,
  type ScopeGroup,
  type SpanDoc,
} from '../engine';
import { clientOptions } from './changes';
import type { NeuralMemoryProfile } from '../ai/types';
import { respectsExclusions } from './decide';
import { getReplyEngine, type ReplyEngineApi } from './replyRunner';
import { DEFAULT_MISSING_QUESTIONS } from '../utils/formatters';
import type { FindingChange, StoredAnsweredQuestion, StoredAppliedReply, StoredSession } from '../utils/storage';

export const MAX_REQUEST_CHARS = 50_000;

export interface ReviewedRecord {
  text: string;
  findingChanges: FindingChange[];
  replyBaseReview?: Review;
  replyReview?: Review;
}

export interface ReplyToastState {
  replyIndex: number;
  message: string;
  canUndo: boolean;
  isLive?: boolean;
  liveVersion?: number;
}

export interface ReplyUndoSnapshot {
  conversation: Conversation;
  reviewed: ReviewedRecord;
  draft: Draft;
  replyChangedDecisions: DecisionKey[];
  appliedReplies: StoredAppliedReply[];
  answeredQuestionIds: string[];
  answeredQuestions: StoredAnsweredQuestion[];
  activeLedgerDoc: SpanDoc;
}

export interface AiEnhancedRecord {
  projectId?: string;
  text: string;
  review: Review;
  totalMs: number;
  memoryProfile: NeuralMemoryProfile;
  addedCount: number;
}

export interface CopyFeedback {
  kind: 'idle' | 'copied' | 'manual';
  targetLabel: string;
  manualText: string;
}

export type ResultsTab = 'brief' | 'checklist' | 'questions' | 'findings';

/** Which screen a reviewed request shows: the brief, one question at a time, what changed, the client
 * questions, or the full editor. */
export type AppView = 'review' | 'guide' | 'editor' | 'changes' | 'ask';

/** The guided flow's steps, in order. */
export type ReviewStep = 'review' | 'changes' | 'ask';

export interface GuideState {
  /** Question ids in the order they are asked, fixed when the guide opens. */
  order: string[];
  index: number;
  /** Unsaved answer text per question, so Back restores what was typed. */
  answers: Record<string, string>;
  /** The brief field each answer will be saved under. */
  targets: Record<string, DecisionKey>;
  saved: Record<string, boolean>;
  skipped: Record<string, boolean>;
}

export interface AppState {
  projectId: string;
  composerText: string;
  reviewed: ReviewedRecord | null;
  draft: Draft | null;
  selectedFindingId: string | null;
  returnToFindingId: string | null;
  blankError: string | null;
  tooLongError: string | null;
  engineError: string | null;
  copyFeedback: CopyFeedback;
  confirmingClear: boolean;
  pendingSampleText: string | null;
  storageOk: boolean;
  reviewSeq: number;
  activeFilter: 'all' | Label;
  activeTab: ResultsTab;
  focusFindingSeq: number;
  focusDecision: { key: DecisionKey; seq: number } | null;
  reviewChecklistIds: Record<string, string>;
  aiEnhanced: AiEnhancedRecord | null;
  view: AppView;
  guide: GuideState | null;
  conversation: Conversation | null;
  activeLedgerDoc: SpanDoc;
  replyPanelOpen: boolean;
  pendingReplyAnalysis: ReplyAnalysis | null;
  replyUndoSnapshot: ReplyUndoSnapshot | null;
  replyToast: ReplyToastState | null;
  liveReplySeq: number;
  replyChangedDecisions: DecisionKey[];
  appliedReplies: StoredAppliedReply[];
  answeredQuestionIds: string[];
  answeredQuestions: StoredAnsweredQuestion[];
  deviceCheckOpen: boolean;
  cloudAllowed: boolean;
  cloudLocalOnly?: boolean;
  cloudChoiceInSession?: boolean | null;
  aiEdits?: AiEditState;
}

export type AppAction =
  | AiEditAction
  | { type:'FINISH_REVIEW'; key:string }
  | { type:'PUBLISHED'; projectId:string; source:Draft; newLink:boolean }
  | { type:'LIVE_REPLY'; project:string; reply:LiveReply; snapshot?:Publication }
  | { type:'RESOLVE_LIVE'; id:string; operation:'accept'|'keep'|'undo'; value:string }
  | { type: 'SET_CLOUD_CONSENT'; enabled: boolean }
  | { type: 'SET_COMPOSER'; text: string }
  | { type: 'LOAD_SAMPLE'; text: string }
  | { type: 'REQUEST_LOAD_SAMPLE'; text: string }
  | { type: 'CANCEL_LOAD_SAMPLE' }
  | { type: 'CONFIRM_LOAD_SAMPLE' }
  | { type: 'REVIEW_REQUEST'; keepEdits?: boolean }
  | { type: 'REVIEW_TRUNCATED' }
  | { type: 'SET_TAB'; tab: ResultsTab }
  | { type: 'JUMP_TO_DECISION'; key: DecisionKey }
  | { type: 'SELECT_FINDING'; id: string | null; fromLedger?: boolean }
  | { type: 'BACK_TO_FINDING'; id: string }
  | { type: 'SET_FILTER'; filter: 'all' | Label }
  | { type: 'CONFIRM_FINDING'; id: string }
  | { type: 'DISMISS_FINDING'; id: string }
  | { type: 'UNDO_FINDING'; id: string }
  | { type: 'EDIT_FIELD'; key: DecisionKey; value: string }
  | { type: 'ADD_CLOUD_ITEM'; key: DecisionKey; item: string; source?: string }
  | { type: 'ADD_CUSTOM_WORDING'; key: DecisionKey; text: string }
  | { type: 'RESET_FIELD'; key: DecisionKey }
  | { type: 'TOGGLE_CHECKLIST'; id: string }
  | { type: 'EDIT_CHECKLIST'; id: string; text: string }
  | { type: 'ADD_CHECKLIST'; text: string }
  | { type: 'MOVE_CHECKLIST_PHASE'; id: string; to: ScopeGroup }
  | { type: 'CLARIFY_REVIEW_ITEM'; findingId: string; text: string }
  | { type: 'REMOVE_CHECKLIST'; id: string }
  | { type: 'EDIT_QUESTION'; id: string; text: string }
  | { type: 'TOGGLE_QUESTION'; id: string }
  | { type: 'ADD_QUESTION'; text: string }
  | { type: 'ADD_QUESTION_OPTION'; id: string; option: string }
  | { type: 'REMOVE_QUESTION'; id: string }
  | { type: 'MOVE_QUESTION'; id: string; delta: -1 | 1 }
  | { type: 'RECORD_SENT_QUESTIONS'; sourceDraft?: Draft; projectId?: string }
  | { type: 'OPEN_REPLY_PANEL' }
  | { type: 'CLOSE_REPLY_PANEL' }
  | { type: 'SET_REPLY_ANALYSIS'; analysis: ReplyAnalysis | null }
  | {
      type: 'APPLY_REPLY';
      analysis: ReplyAnalysis;
      acceptedIds: string[];
      choices?: Record<string, EditChoice>;
      runner?: Partial<ReplyEngineApi>;
    }
  | { type: 'UNDO_REPLY' }
  | { type: 'DISMISS_REPLY_TOAST' }
  | { type: 'SET_ACTIVE_LEDGER_DOC'; doc: SpanDoc }
  | { type: 'OPEN_DEVICE_CHECK' }
  | { type: 'CLOSE_DEVICE_CHECK' }
  | { type: 'SET_COPY_FEEDBACK'; feedback: CopyFeedback }
  | { type: 'DISMISS_COPY_FEEDBACK' }
  | { type: 'REQUEST_CLEAR' }
  | { type: 'CANCEL_CLEAR' }
  | { type: 'CONFIRM_CLEAR' }
  | { type: 'RESTORE_SESSION'; session: StoredSession; runner?: Partial<ReplyEngineApi> }
  | { type: 'SYNC_MERGED_DRAFT'; session: StoredSession }
  | { type: 'SET_STORAGE_OK'; ok: boolean }
  | { type: 'DISMISS_ENGINE_ERROR' }
  | { type: 'APPLY_AI_REVIEW'; record: AiEnhancedRecord }
  | { type: 'CLEAR_AI_REVIEW' }
  | { type: 'SHOW_SUMMARY' }
  | { type: 'OPEN_EDITOR' }
  | { type: 'OPEN_GUIDE'; at?: string }
  | { type: 'DECIDE_QUESTION'; id: string; key: DecisionKey; answer: string; source?: string }
  | { type: 'DECIDE_MANY'; items: { id: string; key: DecisionKey; answer: string; source: string }[] }
  | { type: 'ANSWER_QUESTION'; id: string; key: DecisionKey; answer: string }
  | { type: 'GO_STEP'; step: ReviewStep }
  | { type: 'UNDO_DECISION'; key: DecisionKey | null; id?: string }
  | { type: 'EDIT_QUESTION_ANSWER'; id: string; answer: string }
  | { type: 'GUIDE_ANSWER'; id: string; text: string }
  | { type: 'GUIDE_TARGET'; id: string; key: DecisionKey }
  | { type: 'GUIDE_SAVE'; id: string; by?: 'person' | 'ai'; source?: string }
  | { type: 'GUIDE_SKIP'; id: string }
  | { type: 'GUIDE_BACK' };

const IDLE_COPY: CopyFeedback = { kind: 'idle', targetLabel: '', manualText: '' };

function cloneValue<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function nextProjectId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `p-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export const INITIAL_STATE: AppState = {
  projectId: 'default-project',
  composerText: '',
  reviewed: null,
  draft: null,
  selectedFindingId: null,
  returnToFindingId: null,
  blankError: null,
  tooLongError: null,
  engineError: null,
  copyFeedback: IDLE_COPY,
  confirmingClear: false,
  pendingSampleText: null,
  storageOk: true,
  reviewSeq: 0,
  activeFilter: 'all',
  activeTab: 'brief',
  focusFindingSeq: 0,
  focusDecision: null,
  reviewChecklistIds: {},
  aiEnhanced: null,
  view: 'review',
  guide: null,
  conversation: null,
  activeLedgerDoc: 'request',
  replyPanelOpen: false,
  pendingReplyAnalysis: null,
  replyUndoSnapshot: null,
  replyToast: null,
  liveReplySeq: 0,
  replyChangedDecisions: [],
  appliedReplies: [],
  answeredQuestionIds: [],
  answeredQuestions: [],
  deviceCheckOpen: false,
  cloudAllowed: readCloudPreference(),
  cloudLocalOnly: false,
  cloudChoiceInSession: null,
};

function preferredCloud(state: AppState): boolean {
  return state.cloudChoiceInSession !== null && state.cloudChoiceInSession !== undefined
    ? state.cloudChoiceInSession
    : readCloudPreference();
}

/** Questions the guide walks through: every included client question, in the draft's priority order. */
export function guideQueue(draft: Draft): string[] {
  return draft.questions.filter((q) => q.included && q.text.trim()).map((q) => q.id);
}

/** After a review: the summary when there is something to clarify, otherwise straight to the editor. */
/** Every fresh review opens on the summary: it is where Gemini's extra findings appear, even when no questions remain. */
const VIEW_AFTER_REVIEW: AppView = 'review';

function advanceGuide(state: AppState, guide: GuideState): AppState {
  const next = guide.index + 1;
  // After the last question the person lands back on their brief, which now holds the answers.
  if (next >= guide.order.length) return { ...state, guide: { ...guide, index: guide.order.length - 1 }, view: 'review' };
  return { ...state, guide: { ...guide, index: next } };
}

/** Derives a full Review from a ReviewedRecord (and optional on-device AI enhancement) without storing Review in sessionStorage. */
export function deriveReview(
  reviewed: ReviewedRecord | null,
  aiEnhanced: AiEnhancedRecord | null = null,
): Review | null {
  if (!reviewed) return null;
  if (reviewed.replyReview) return reviewed.replyReview;
  try {
    const base =
      aiEnhanced && aiEnhanced.text === reviewed.text
        ? aiEnhanced.review
        : analyze(reviewed.text);
    return reviewed.findingChanges.length > 0
      ? applyFindingChanges(base, reviewed.findingChanges)
      : base;
  } catch {
    return null;
  }
}

export function isResultStale(state: AppState): boolean {
  return state.reviewed !== null && state.composerText !== state.reviewed.text;
}

function upsertFindingChange(
  list: FindingChange[],
  next: FindingChange,
): FindingChange[] {
  const filtered = list.filter((c) => c.id !== next.id);
  if (!next.userConfirmed && !next.dismissed) return filtered;
  return [...filtered, next];
}

function runFreshReview(text: string): { review: Review; draft: Draft } {
  const review = analyze(text);
  const draft = createDraft(review);
  return { review, draft };
}

function applyChangeAndRebase(
  state: AppState,
  nextChange: FindingChange,
): AppState {
  if (!state.reviewed || !state.draft) return state;
  try {
    const nextChanges = upsertFindingChange(state.reviewed.findingChanges, nextChange);
    const base =
      state.reviewed.replyBaseReview
        ? state.reviewed.replyBaseReview
        : state.aiEnhanced && state.aiEnhanced.text === state.reviewed.text
          ? state.aiEnhanced.review
          : analyze(state.reviewed.text);
    const nextReview = applyFindingChanges(base, nextChanges);
    const nextDraft = rebaseDraft(state.draft, nextReview);
    return {
      ...state,
      reviewed: {
        text: state.reviewed.text,
        findingChanges: nextChanges,
        ...(state.reviewed.replyBaseReview ? { replyBaseReview: state.reviewed.replyBaseReview, replyReview: nextReview } : {}),
      },
      draft: nextDraft,
      copyFeedback: IDLE_COPY,
      engineError: null,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected analysis error.';
    return { ...state, engineError: msg };
  }
}

function updateDraft(state: AppState, fn: (d: Draft) => Draft): AppState {
  if (!state.draft) return state;
  return {
    ...state,
    draft: fn(state.draft),
    copyFeedback: IDLE_COPY,
    confirmingClear: false,
  };
}

const CHECKLIST_KIND_TO_DECISION: Partial<Record<Draft['checklist'][number]['kind'], DecisionKey>> = {
  deliverable: 'deliverable',
  page: 'pages',
  feature: 'features',
  integration: 'integrations',
  exclusion: 'exclusions',
};

/** Reopens a decision's client question when an edit/move/removal drops its last launch value. */
function reopenQuestionIfUnsettled(
  prevDraft: Draft,
  nextDraft: Draft,
  key: DecisionKey | undefined,
  review: Review | null,
): Draft {
  if (!key) return nextDraft;
  const prevField = prevDraft.fields.find((f) => f.key === key);
  const nextField = nextDraft.fields.find((f) => f.key === key);
  if (!prevField || !nextField) return nextDraft;
  const wasSettled = isSettledLaunchField(prevDraft, prevField, review ?? undefined);
  const stillSettled = isSettledLaunchField(nextDraft, nextField, review ?? undefined);
  if (!wasSettled || stillSettled) return nextDraft;
  const hasIncluded = nextDraft.questions.some((q) => q.decision === key && q.included && q.text.trim());
  if (hasIncluded) return nextDraft;
  const qId = `q-${key}`;
  const existingIdx = nextDraft.questions.findIndex((q) => q.id === qId || (!q.added && q.decision === key));
  if (existingIdx >= 0) {
    return {
      ...nextDraft,
      questions: nextDraft.questions.map((q, idx) =>
        idx === existingIdx ? { ...q, included: true, hiddenByPromotion: false } : q,
      ),
    };
  }
  const text = DEFAULT_MISSING_QUESTIONS[key];
  return {
    ...nextDraft,
    questions: [
      ...nextDraft.questions,
      {
        id: qId,
        decision: key,
        tier: META[key].tier,
        text,
        original: text,
        included: true,
        edited: false,
        added: false,
      },
    ],
  };
}

export function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'APPLY_AI_EDITS':
    case 'UNDO_AI_EDITS':
    case 'DISMISS_AI_EDIT':
    case 'SHOW_DISMISSED_AI_EDITS':
      return reduceAiEdits(state,action,deriveReview(state.reviewed,state.aiEnhanced));
    case 'FINISH_REVIEW':
      return isResultStale(state)?state:updateDraft(state,d=>({...d,finishedAgreement:action.key}));
    case 'PUBLISHED':
      if(state.projectId!==action.projectId||!state.draft)return state;
      return updateDraft(state,d=>{
        const sent=recordSentQuestions(d,q=>clientOptions(q,action.source),action.source);
        return action.newLink?{...sent,liveCursor:0}:sent;
      });
    case 'LIVE_REPLY': {
      if (action.project !== state.projectId || !state.draft || isResultStale(state) || state.pendingReplyAnalysis) return state;
      const review = deriveReview(state.reviewed, state.aiEnhanced);
      if (!review) return state;
      const next = receiveLive(state.draft, review, action.snapshot, action.reply);
      if (next === state.draft) return state;
      const added = (next.liveHistory?.length ?? 0) - (state.draft.liveHistory?.length ?? 0);
      return {
        ...updateDraft(state, () => next),
        cloudAllowed: false,
        cloudLocalOnly: true,
        replyUndoSnapshot: null,
        liveReplySeq: state.liveReplySeq + 1,
        replyToast: {
          replyIndex: action.reply.seq,
          message: `Client replied on Version ${action.reply.version} (${added} ${added === 1 ? 'update' : 'updates'} received)`,
          canUndo: false,
          isLive: true,
          liveVersion: action.reply.version,
        },
      };
    }
    case 'RESOLVE_LIVE':
      return updateDraft(state,d=>resolveLive(d,action.id,action.operation,action.value));
    case 'SET_CLOUD_CONSENT':
      return {
        ...state,
        cloudAllowed: action.enabled,
        cloudChoiceInSession: action.enabled,
        cloudLocalOnly: action.enabled ? false : state.cloudLocalOnly,
      };

    case 'SET_COMPOSER':
      return {
        ...state,
        composerText: action.text,
        cloudAllowed: state.reviewed ? false : state.cloudAllowed,
        copyFeedback: IDLE_COPY,
        ...(state.reviewed && action.text !== state.reviewed.text ? {
          view: 'editor' as const, guide: null, replyPanelOpen: false, pendingReplyAnalysis: null,
        } : {}),
        blankError: action.text.trim() ? null : state.blankError,
        tooLongError: action.text.length <= MAX_REQUEST_CHARS ? null : state.tooLongError,
        confirmingClear: false,
        pendingSampleText: null,
      };

    case 'REQUEST_LOAD_SAMPLE':
      return {
        ...state,
        pendingSampleText: action.text,
        confirmingClear: false,
      };

    case 'CANCEL_LOAD_SAMPLE':
      return {
        ...state,
        pendingSampleText: null,
      };

    case 'CONFIRM_LOAD_SAMPLE': {
      if (!state.pendingSampleText) return state;
      return appReducer(state, { type: 'LOAD_SAMPLE', text: state.pendingSampleText });
    }

    case 'LOAD_SAMPLE': {
      try {
        const { draft } = runFreshReview(action.text);
        return {
          ...state,
          projectId: nextProjectId(),
          composerText: action.text,
          reviewed: { text: action.text, findingChanges: [] },
          draft,
          cloudAllowed: preferredCloud(state),
          cloudLocalOnly: false,
          aiEdits: undefined,
          selectedFindingId: null,
          returnToFindingId: null,
          blankError: null,
          tooLongError: null,
          engineError: null,
          copyFeedback: IDLE_COPY,
          confirmingClear: false,
          pendingSampleText: null,
          reviewSeq: state.reviewSeq + 1,
          activeFilter: 'all',
          activeTab: 'brief',
          reviewChecklistIds: {},
          aiEnhanced: null,
          view: VIEW_AFTER_REVIEW,
          guide: null,
          conversation: { request: action.text, replies: [] },
          activeLedgerDoc: 'request',
          replyPanelOpen: false,
          pendingReplyAnalysis: null,
          replyUndoSnapshot: null,
          replyToast: null,
          liveReplySeq: 0,
          replyChangedDecisions: [],
          appliedReplies: [],
          answeredQuestionIds: [],
          answeredQuestions: [],
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not analyse the sample request.';
        return { ...state, composerText: action.text, pendingSampleText: null, engineError: msg };
      }
    }

    case 'REVIEW_REQUEST': {
      if (!state.composerText.trim()) {
        return {
          ...state,
          blankError: 'Paste a client request or choose a sample first.',
          tooLongError: null,
          confirmingClear: false,
          pendingSampleText: null,
        };
      }
      if (state.composerText.length > MAX_REQUEST_CHARS) {
        return {
          ...state,
          blankError: null,
          tooLongError: `This request is ${state.composerText.length.toLocaleString('en-US')} characters long. BriefReady reviews up to ${MAX_REQUEST_CHARS.toLocaleString('en-US')} characters at once so your browser stays responsive. Trim the message or review the first ${MAX_REQUEST_CHARS.toLocaleString('en-US')} characters.`,
          confirmingClear: false,
          pendingSampleText: null,
        };
      }
      try {
        const { review, draft } = runFreshReview(state.composerText);
        const keepEdits = Boolean(action.keepEdits && state.draft);
        let nextDraft = draft;
        if (keepEdits && state.draft) {
          const rebased = rebaseDraft(state.draft, review);
          const remainingQuestionAnswers = rebased.questionAnswers
            ? Object.fromEntries(
                Object.entries(rebased.questionAnswers).filter(([, qa]) => qa.by !== 'client'),
              )
            : undefined;
          const {
            confirmedScope: _cs,
            sentQuestionIds: _sqi,
            sentScopeId: _ssi,
            sentOptions: _so,
            sentQuestions: _sq,
            previousSends: _ps,
            questionAnswers: _qa,
            ...cleanRebased
          } = rebased;
          nextDraft = {
            ...cleanRebased,
            ...(remainingQuestionAnswers && Object.keys(remainingQuestionAnswers).length > 0
              ? { questionAnswers: remainingQuestionAnswers }
              : {}),
          };
        }
        return {
          ...state,
          projectId: keepEdits ? state.projectId : nextProjectId(),
          reviewed: { text: state.composerText, findingChanges: [] },
          draft: nextDraft,
          cloudAllowed: state.cloudLocalOnly
            ? false
            : !state.reviewed
              ? (state.cloudChoiceInSession !== null && state.cloudChoiceInSession !== undefined ? state.cloudChoiceInSession : state.cloudAllowed)
              : (keepEdits ? state.cloudAllowed : preferredCloud(state)),
          cloudLocalOnly: Boolean(state.cloudLocalOnly),
          aiEdits: undefined,
          selectedFindingId: null,
          returnToFindingId: null,
          blankError: null,
          tooLongError: null,
          engineError: null,
          copyFeedback: IDLE_COPY,
          confirmingClear: false,
          pendingSampleText: null,
          reviewSeq: state.reviewSeq + 1,
          activeFilter: 'all',
          activeTab: 'brief',
          reviewChecklistIds: {},
          aiEnhanced: null,
          view: keepEdits ? state.view === 'guide' ? 'review' : state.view : VIEW_AFTER_REVIEW,
          guide: null,
          conversation: { request: state.composerText, replies: [] },
          activeLedgerDoc: 'request',
          replyPanelOpen: false,
          pendingReplyAnalysis: null,
          replyUndoSnapshot: null,
          replyToast: null,
          liveReplySeq: 0,
          replyChangedDecisions: [],
          appliedReplies: [],
          answeredQuestionIds: [],
          answeredQuestions: [],
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'BriefReady could not analyse that text.';
        return { ...state, engineError: msg };
      }
    }

    case 'SHOW_SUMMARY':
      if (isResultStale(state)) return state;
      return state.draft ? { ...state, view: 'review' } : state;

    case 'OPEN_EDITOR':
      // Arriving from the guided review, show the brief that now holds the answers.
      return state.draft ? { ...state, view: 'editor', activeTab: state.view === 'editor' ? state.activeTab : 'brief' } : state;

    case 'OPEN_GUIDE': {
      if (!state.draft) return state;
      const order = guideQueue(state.draft);
      if (!order.length) return { ...state, view: 'review', guide: null };
      const targets: Record<string, DecisionKey> = {};
      for (const q of state.draft.questions) if (order.includes(q.id)) targets[q.id] = q.decision ?? 'features';
      const prev = state.guide;
      return {
        ...state,
        view: 'guide',
        guide: {
          order,
          index: action.at && order.includes(action.at) ? order.indexOf(action.at) : 0,
          answers: prev ? Object.fromEntries(Object.entries(prev.answers).filter(([id]) => order.includes(id))) : {},
          targets: { ...targets, ...(prev ? Object.fromEntries(Object.entries(prev.targets).filter(([id]) => order.includes(id))) : {}) },
          saved: {},
          skipped: {},
        },
      };
    }

    case 'GUIDE_ANSWER':
      return state.guide ? { ...state, guide: { ...state.guide, answers: { ...state.guide.answers, [action.id]: action.text } } } : state;

    case 'GUIDE_TARGET':
      return state.guide ? { ...state, guide: { ...state.guide, targets: { ...state.guide.targets, [action.id]: action.key } } } : state;

    case 'GUIDE_SAVE': {
      const g = state.guide;
      if (!g || !state.draft || g.order[g.index] !== action.id) return state;
      const answer = (g.answers[action.id] ?? '').trim();
      if (!answer || NON_COMMITTING_ANSWER_RE.test(answer)) return state;
      const key = g.targets[action.id] ?? 'features';
      const saved = updateDraft(state, (d) => saveReviewAnswer(d, key, answer, action.id, action.by ?? 'person', action.source));
      return advanceGuide(saved, { ...g, saved: { ...g.saved, [action.id]: true }, skipped: { ...g.skipped, [action.id]: false } });
    }

    case 'GUIDE_SKIP': {
      const g = state.guide;
      if (!g || g.order[g.index] !== action.id) return state;
      // The typed text was never saved: drop it, keep the question for the client.
      const answers = { ...g.answers };
      delete answers[action.id];
      return advanceGuide(state, { ...g, answers, skipped: { ...g.skipped, [action.id]: true } });
    }

    case 'DECIDE_QUESTION': {
      // "Let AI decide" from the brief page: the answer is saved and marked as the AI's choice.
      if (!state.draft || !action.answer.trim()) return state;
      return updateDraft(state, d => saveReviewAnswer(
        action.key === 'integrations' ? reconcileAiDraft(d, deriveReview(state.reviewed, state.aiEnhanced) ?? undefined) : d,
        action.key, action.answer, action.id, 'ai', action.source));
    }

    case 'ANSWER_QUESTION': {
      // The person answered a client question themselves (from the client-questions cards).
      if (!state.draft || !action.answer.trim()) return state;
      return updateDraft(state, (d) => saveReviewAnswer(d, action.key, action.answer, action.id, 'person'));
    }

    case 'GO_STEP':
      if (isResultStale(state)) return state;
      return state.draft ? { ...state, view: action.step } : state;

    case 'DECIDE_MANY': {
      // "Let AI decide all": every answer lands in one update, so the brief changes once, not point by point.
      const items = action.items.filter((i) => i.answer.trim());
      if (!state.draft || !items.length) return state;
      return updateDraft(state, d => {
        const base = items.some(i => i.key === 'integrations')
          ? reconcileAiDraft(d, deriveReview(state.reviewed, state.aiEnhanced) ?? undefined) : d;
        return items.reduce((acc, i) => saveReviewAnswer(acc, i.key, i.answer, i.id, 'ai', i.source), base);
      });
    }

    case 'UNDO_DECISION':
      return updateDraft(state, (d) => markLiveUndone(undoDecision(d, action.key, action.id), action.key, action.id));

    case 'EDIT_QUESTION_ANSWER':
      return updateDraft(state, (d) => editQuestionAnswer(d, action.id, action.answer));

    case 'GUIDE_BACK': {
      const g = state.guide;
      if (!g) return state;
      if (g.index === 0) return { ...state, view: 'review' };
      return { ...state, guide: { ...g, index: g.index - 1 } };
    }

    case 'REVIEW_TRUNCATED': {
      const sliced = state.composerText.slice(0, MAX_REQUEST_CHARS);
      if (!sliced.trim()) return state;
      try {
        const { draft } = runFreshReview(sliced);
        return {
          ...state,
          projectId: nextProjectId(),
          cloudAllowed: state.cloudLocalOnly
            ? false
            : !state.reviewed
              ? (state.cloudChoiceInSession !== null && state.cloudChoiceInSession !== undefined ? state.cloudChoiceInSession : state.cloudAllowed)
              : preferredCloud(state),
          cloudLocalOnly: Boolean(state.cloudLocalOnly),
          aiEdits: undefined,
          composerText: sliced,
          reviewed: { text: sliced, findingChanges: [] },
          draft,
          selectedFindingId: null,
          returnToFindingId: null,
          blankError: null,
          tooLongError: null,
          engineError: null,
          copyFeedback: IDLE_COPY,
          confirmingClear: false,
          pendingSampleText: null,
          reviewSeq: state.reviewSeq + 1,
          activeFilter: 'all',
          activeTab: 'brief',
          reviewChecklistIds: {},
          aiEnhanced: null,
          view: VIEW_AFTER_REVIEW,
          guide: null,
          conversation: { request: sliced, replies: [] },
          activeLedgerDoc: 'request',
          replyPanelOpen: false,
          pendingReplyAnalysis: null,
          replyUndoSnapshot: null,
          replyToast: null,
          liveReplySeq: 0,
          replyChangedDecisions: [],
          appliedReplies: [],
          answeredQuestionIds: [],
          answeredQuestions: [],
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'BriefReady could not analyse that text.';
        return { ...state, engineError: msg };
      }
    }

    case 'SET_TAB':
      return {
        ...state,
        activeTab: action.tab,
      };

    case 'JUMP_TO_DECISION':
      return {
        ...state,
        activeTab: 'findings',
        activeFilter: 'all',
        focusDecision: { key: action.key, seq: (state.focusDecision?.seq ?? 0) + 1 },
      };

    case 'SELECT_FINDING':
      return {
        ...state,
        selectedFindingId: action.id,
        returnToFindingId: action.id,
        activeTab: action.fromLedger ? 'findings' : state.activeTab,
        activeFilter: action.fromLedger ? 'all' : state.activeFilter,
        focusFindingSeq: action.fromLedger ? state.focusFindingSeq + 1 : state.focusFindingSeq,
      };

    case 'BACK_TO_FINDING':
      return {
        ...state,
        selectedFindingId: action.id,
        activeTab: 'findings',
        activeFilter: 'all',
        focusFindingSeq: state.focusFindingSeq + 1,
      };

    case 'SET_FILTER':
      return { ...state, activeFilter: action.filter };

    case 'CONFIRM_FINDING':
      return applyChangeAndRebase(state, { id: action.id, userConfirmed: true, dismissed: false });

    case 'DISMISS_FINDING': {
      const next = applyChangeAndRebase(state, { id: action.id, userConfirmed: false, dismissed: true });
      const linkedChecklistId = state.reviewChecklistIds[action.id];
      if (!linkedChecklistId) return next;
      const nextMap = { ...next.reviewChecklistIds };
      delete nextMap[action.id];
      return {
        ...next,
        draft: next.draft ? removeChecklistItem(next.draft, linkedChecklistId) : next.draft,
        reviewChecklistIds: nextMap,
      };
    }

    case 'UNDO_FINDING':
      return applyChangeAndRebase(state, { id: action.id });

    case 'EDIT_FIELD':
      return updateDraft(state, (d) =>
        reopenQuestionIfUnsettled(d, editField(d, action.key, action.value), action.key, deriveReview(state.reviewed, state.aiEnhanced)),
      );

    case 'ADD_CLOUD_ITEM': {
      // A cloud addition never brings back something the client ruled out: with "No blog", a blog is not added.
      const current = deriveReview(state.reviewed, state.aiEnhanced);
      const ruledOut = state.draft?.fields.find((f) => f.key === 'exclusions')?.value ?? '';
      if (current && action.key !== 'exclusions' && !respectsExclusions(action.item, current, ruledOut)) return state;
      return updateDraft(state, (d) => addCloudItem(d, action.key, action.item, action.source));
    }

    case 'ADD_CUSTOM_WORDING':
      return updateDraft(state, (d) => addCustomWording(d, action.key, action.text));

    case 'RESET_FIELD':
      return updateDraft(state, (d) => markLiveUndone(resetField(d, action.key), action.key));

    case 'TOGGLE_CHECKLIST':
      return updateDraft(state, (d) => toggleChecklistItem(d, action.id));

    case 'EDIT_CHECKLIST':
      return updateDraft(state, (d) => editChecklistItem(d, action.id, action.text));

    case 'ADD_CHECKLIST':
      return action.text.trim()
        ? updateDraft(state, (d) => addChecklistItem(d, action.text.trim()))
        : state;

    case 'MOVE_CHECKLIST_PHASE': {
      const review = deriveReview(state.reviewed, state.aiEnhanced);
      return updateDraft(state, (d) => {
        const item = d.checklist.find((c) => c.id === action.id);
        const key = item ? CHECKLIST_KIND_TO_DECISION[item.kind] : undefined;
        return reopenQuestionIfUnsettled(d, moveChecklistItem(d, action.id, action.to), key, review);
      });
    }

    case 'CLARIFY_REVIEW_ITEM': {
      if (!state.draft) return state;
      const existingId = state.reviewChecklistIds[action.findingId];
      const hasExisting = Boolean(
        existingId && state.draft.checklist.some((c) => c.id === existingId),
      );
      if (!action.text.trim()) {
        if (!hasExisting || !existingId) return state;
        const nextMap = { ...state.reviewChecklistIds };
        delete nextMap[action.findingId];
        return {
          ...state,
          draft: removeChecklistItem(state.draft, existingId),
          reviewChecklistIds: nextMap,
          copyFeedback: IDLE_COPY,
          confirmingClear: false,
        };
      }
      if (hasExisting && existingId) {
        return updateDraft(state, (d) => editChecklistItem(d, existingId, action.text));
      }
      const nextDraft = addChecklistItem(state.draft, action.text);
      const created = nextDraft.checklist[nextDraft.checklist.length - 1];
      return {
        ...state,
        draft: nextDraft,
        reviewChecklistIds: created
          ? { ...state.reviewChecklistIds, [action.findingId]: created.id }
          : state.reviewChecklistIds,
        copyFeedback: IDLE_COPY,
        confirmingClear: false,
      };
    }

    case 'REMOVE_CHECKLIST': {
      const review = deriveReview(state.reviewed, state.aiEnhanced);
      const next = updateDraft(state, (d) => {
        const item = d.checklist.find((c) => c.id === action.id);
        const key = item ? CHECKLIST_KIND_TO_DECISION[item.kind] : undefined;
        return reopenQuestionIfUnsettled(d, removeChecklistItem(d, action.id), key, review);
      });
      const linkedEntries = Object.entries(next.reviewChecklistIds);
      if (!linkedEntries.some(([, cid]) => cid === action.id)) return next;
      return {
        ...next,
        reviewChecklistIds: Object.fromEntries(linkedEntries.filter(([, cid]) => cid !== action.id)),
      };
    }

    case 'EDIT_QUESTION':
      return updateDraft(state, (d) => editQuestion(d, action.id, action.text));

    case 'TOGGLE_QUESTION':
      return updateDraft(state, (d) => toggleQuestion(d, action.id));

    case 'ADD_QUESTION':
      return action.text.trim()
        ? updateDraft(state, (d) => addQuestion(d, action.text.trim()))
        : state;

    case 'ADD_QUESTION_OPTION':
      return action.option.trim()
        ? updateDraft(state, (d) => addQuestionOption(d, action.id, action.option))
        : state;

    case 'REMOVE_QUESTION':
      return updateDraft(state, (d) => removeQuestion(d, action.id));

    case 'MOVE_QUESTION':
      return updateDraft(state, (d) => moveQuestion(d, action.id, action.delta));

    case 'RECORD_SENT_QUESTIONS': {
      if (isResultStale(state)) return state;
      const d = state.draft;
      // The exact lettered replies the message showed, so "1A, 2C" is read against what the client saw.
      if (!d || (action.projectId !== undefined && action.projectId !== state.projectId)) return state;
      const source = action.sourceDraft ?? d;
      return { ...state, draft: recordSentQuestions(d, (q) => clientOptions(q, source), source) };
    }

    case 'OPEN_REPLY_PANEL': {
      if (!state.reviewed || !state.draft || isResultStale(state)) return state;
      const d = state.draft;
      const needsSnapshot = !d.sentOptions || !d.sentQuestionIds || !d.sentScopeId;
      const nextDraft = needsSnapshot ? recordSentQuestions(d, (q) => clientOptions(q, d)) : d;
      return {
        ...state,
        draft: nextDraft,
        replyPanelOpen: true,
        pendingReplyAnalysis: null,
        copyFeedback: IDLE_COPY,
      };
    }

    case 'CLOSE_REPLY_PANEL':
      return {
        ...state,
        replyPanelOpen: false,
        pendingReplyAnalysis: null,
      };

    case 'SET_REPLY_ANALYSIS':
      return state.reviewed && state.draft
        ? {
            ...state,
            pendingReplyAnalysis: action.analysis,
            replyPanelOpen: action.analysis !== null || state.replyPanelOpen,
          }
        : state;

    case 'APPLY_REPLY': {
      if (!state.reviewed || !state.draft) return state;
      if (action.analysis.scopeMismatch || action.analysis.duplicateOf !== undefined || !action.analysis.text.trim()) {
        return state;
      }
      const currentConv: Conversation = state.conversation ?? { request: state.reviewed.text, replies: [] };
      const currentReview = deriveReview(state.reviewed, state.aiEnhanced);
      if (!currentReview) return state;

      const snapshot: ReplyUndoSnapshot = {
        conversation: cloneValue(currentConv),
        reviewed: cloneValue(state.reviewed),
        draft: cloneValue(state.draft),
        replyChangedDecisions: [...state.replyChangedDecisions],
        appliedReplies: cloneValue(state.appliedReplies),
        answeredQuestionIds: [...state.answeredQuestionIds],
        answeredQuestions: cloneValue(state.answeredQuestions),
        activeLedgerDoc: state.activeLedgerDoc,
      };

      if (action.analysis.scopeConfirmation && action.acceptedIds.length === 0) {
        const confirmedScope = { scopeId: action.analysis.scopeConfirmation, replyIndex: action.analysis.replyIndex };
        const nextReplies = [
          ...currentConv.replies,
          { index: action.analysis.replyIndex, text: action.analysis.text },
        ];
        const cleanBase = applyFindingChanges({ ...currentReview, replies: nextReplies }, []);
        const effectiveRev =
          state.reviewed.findingChanges.length > 0
            ? applyFindingChanges(cleanBase, state.reviewed.findingChanges)
            : cleanBase;
        const record: StoredAppliedReply = {
          replyIndex: action.analysis.replyIndex,
          analysis: cloneValue(action.analysis),
          acceptedIds: [],
          choices: {},
          changedDecisions: [],
          summaries: [],
          answeredQuestions: [],
        };
        return {
          ...state,
          reviewed: {
            ...state.reviewed,
            replyBaseReview: cleanBase,
            replyReview: effectiveRev,
          },
          cloudAllowed: false,
          cloudLocalOnly: true,
          draft: { ...state.draft, confirmedScope },
          conversation: {
            ...currentConv,
            replies: nextReplies,
          },
          replyPanelOpen: false,
          pendingReplyAnalysis: null,
          replyUndoSnapshot: snapshot,
          replyToast: {
            replyIndex: action.analysis.replyIndex,
            message: `Scope ${action.analysis.scopeConfirmation} confirmation recorded`,
            canUndo: true,
          },
          appliedReplies: [...state.appliedReplies, record],
          copyFeedback: IDLE_COPY,
        };
      }

      const choices = action.choices ?? {};
      const applyFn = action.runner?.applyReply ?? getReplyEngine().applyReply;
      const result = applyFn(
        currentConv,
        currentReview,
        state.draft,
        action.analysis,
        action.acceptedIds,
        choices,
      );

      const acceptedSet = new Set(action.acceptedIds);
      const appliedChanges = action.analysis.changes.filter((c) => {
        if (!acceptedSet.has(c.id)) return false;
        if (c.kind === 'restates') return false;
        if (c.touchesEditedField && (choices[c.id] ?? 'keep-mine') === 'keep-mine') return false;
        return true;
      });
      const acceptedCustomAnswers = (action.analysis.customAnswers ?? []).filter((ca) => acceptedSet.has(ca.id));
      const newlyChangedDecisions = appliedChanges.map((c) => c.decision);
      const nextChangedDecisions = [...new Set([...state.replyChangedDecisions, ...newlyChangedDecisions])];
      const explicitAnsweredIds = new Set([
        ...appliedChanges
          .filter((c) => c.kind !== 'unclear')
          .map((c) => c.answersQuestionId)
          .filter((id): id is string => Boolean(id)),
        ...acceptedCustomAnswers.map((ca) => ca.questionId),
      ]);
      const resolvedDecisions = new Set(
        appliedChanges
          .filter((c) => c.kind !== 'unclear' && c.kind !== 'restates' && c.kind !== 'defers')
          .map((c) => c.decision),
      );
      const remainingOpenIds = new Set(
        result.draft.questions.filter((q) => q.included && q.text.trim()).map((q) => q.id),
      );
      const preQuestionsById = new Map(state.draft.questions.map((q) => [q.id, q]));
      const orderedPreQuestions = [
        ...(state.draft.sentQuestionIds ?? [])
          .map((id) => preQuestionsById.get(id))
          .filter((q): q is NonNullable<typeof q> => Boolean(q)),
        ...state.draft.questions.filter((q) => !(state.draft!.sentQuestionIds ?? []).includes(q.id)),
      ];
      const newlyAnsweredQuestions: StoredAnsweredQuestion[] = [];
      const seenAnswered = new Set<string>();
      for (const q of orderedPreQuestions) {
        if (!q.text.trim() || seenAnswered.has(q.id)) continue;
        const answeredById = explicitAnsweredIds.has(q.id);
        const answeredByDecision =
          q.included && q.decision !== null && resolvedDecisions.has(q.decision) && !remainingOpenIds.has(q.id);
        if (answeredById || answeredByDecision) {
          seenAnswered.add(q.id);
          newlyAnsweredQuestions.push({ id: q.id, text: q.text, decision: q.decision });
        }
      }
      const nextAnsweredQuestions: StoredAnsweredQuestion[] = [...state.answeredQuestions];
      const existingAnsweredIds = new Set(nextAnsweredQuestions.map((q) => q.id));
      for (const q of newlyAnsweredQuestions) {
        if (!existingAnsweredIds.has(q.id)) {
          existingAnsweredIds.add(q.id);
          nextAnsweredQuestions.push(q);
        }
      }
      const nextAnsweredIds = [
        ...new Set([
          ...state.answeredQuestionIds,
          ...explicitAnsweredIds,
          ...newlyAnsweredQuestions.map((q) => q.id),
        ]),
      ];

      const record: StoredAppliedReply = {
        replyIndex: action.analysis.replyIndex,
        analysis: cloneValue(action.analysis),
        acceptedIds: [...action.acceptedIds],
        choices: { ...choices },
        changedDecisions: [...new Set(newlyChangedDecisions)],
        summaries: appliedChanges.map((c) => ({
          id: c.id,
          decision: c.decision,
          kind: c.kind,
          beforeValue: c.before.value,
          afterValue: c.after.value,
        })),
        answeredQuestions: newlyAnsweredQuestions,
      };

      const cleanReplyBase = applyFindingChanges(result.review, []);
      const effectiveReplyReview =
        state.reviewed.findingChanges.length > 0
          ? applyFindingChanges(cleanReplyBase, state.reviewed.findingChanges)
          : cleanReplyBase;

      return {
        ...state,
        cloudAllowed: false,
        cloudLocalOnly: true,
        conversation: result.conversation,
        reviewed: {
          ...state.reviewed,
          replyBaseReview: cleanReplyBase,
          replyReview: effectiveReplyReview,
        },
        draft: result.draft,
        replyPanelOpen: false,
        pendingReplyAnalysis: null,
        replyUndoSnapshot: snapshot,
        replyToast: {
          replyIndex: action.analysis.replyIndex,
          message: agreementKey(result.draft, effectiveReplyReview) !== agreementKey(state.draft, currentReview)
            ? `Brief updated from reply ${action.analysis.replyIndex}`
            : `Reply ${action.analysis.replyIndex} recorded. Brief unchanged.`,
          canUndo: true,
        },
        replyChangedDecisions: nextChangedDecisions,
        appliedReplies: [...state.appliedReplies, record],
        answeredQuestionIds: nextAnsweredIds,
        answeredQuestions: nextAnsweredQuestions,
        copyFeedback: IDLE_COPY,
      };
    }

    case 'UNDO_REPLY': {
      const snap = state.replyUndoSnapshot;
      if (!snap) return state;
      return {
        ...state,
        conversation: snap.conversation,
        reviewed: snap.reviewed,
        draft: snap.draft,
        replyChangedDecisions: snap.replyChangedDecisions,
        appliedReplies: snap.appliedReplies,
        answeredQuestionIds: snap.answeredQuestionIds,
        answeredQuestions: snap.answeredQuestions,
        activeLedgerDoc: snap.activeLedgerDoc,
        replyUndoSnapshot: null,
        replyToast: {
          replyIndex: 0,
          message: 'Reply changes undone',
          canUndo: false,
        },
        copyFeedback: IDLE_COPY,
      };
    }

    case 'DISMISS_REPLY_TOAST':
      return { ...state, replyToast: null };

    case 'SET_ACTIVE_LEDGER_DOC':
      return { ...state, activeLedgerDoc: action.doc };

    case 'OPEN_DEVICE_CHECK':
      return { ...state, deviceCheckOpen: true };

    case 'CLOSE_DEVICE_CHECK':
      return { ...state, deviceCheckOpen: false };

    case 'SET_COPY_FEEDBACK':
      return { ...state, copyFeedback: action.feedback };

    case 'DISMISS_COPY_FEEDBACK':
      return { ...state, copyFeedback: IDLE_COPY };

    case 'REQUEST_CLEAR':
      return { ...state, confirmingClear: true };

    case 'CANCEL_CLEAR':
      return { ...state, confirmingClear: false };

    case 'CONFIRM_CLEAR':
      return {
        ...INITIAL_STATE,
        cloudAllowed: preferredCloud(state),
        cloudLocalOnly: false,
        cloudChoiceInSession: state.cloudChoiceInSession ?? null,
        projectId: nextProjectId(),
        storageOk: state.storageOk,
        deviceCheckOpen: state.deviceCheckOpen,
      };

    case 'RESTORE_SESSION': {
      try {
        // Verify engine can re-run the restored request before accepting.
        // AI starts off on reload, so drop orphaned ai-* finding changes and rebase
        // the saved draft onto the fresh rules review (preserving all manual edits).
        const baseReview = analyze(action.session.request);
        const rulesOnlyChanges = action.session.findingChanges.filter((c) => !c.id.startsWith('ai-'));
        const hadAiChanges = rulesOnlyChanges.length !== action.session.findingChanges.length;
        const effectiveReview =
          rulesOnlyChanges.length > 0 ? applyFindingChanges(baseReview, rulesOnlyChanges) : baseReview;

        const storedApplied = action.session.appliedReplies ?? [];
        let conv: Conversation = { request: action.session.request, replies: [] };
        let rev: Review = effectiveReview;
        let replyBaseRev: Review | undefined;
        let workingDraft = action.session.draft;
        const applyFn = action.runner?.applyReply ?? getReplyEngine().applyReply;

        if (storedApplied.length > 0) {
          for (const entry of storedApplied) {
            if (entry.analysis.scopeConfirmation && entry.acceptedIds.length === 0) {
              const nextReplies = [
                ...conv.replies,
                { index: entry.analysis.replyIndex, text: entry.analysis.text },
              ];
              conv = { ...conv, replies: nextReplies };
              rev = applyFindingChanges(
                { ...rev, replies: nextReplies },
                rulesOnlyChanges,
              );
              continue;
            }
            const cleanBase = createDraft(rev);
            const workingExcl = workingDraft.fields.find((f) => f.key === 'exclusions');
            const cleanFields =
              workingExcl && (workingExcl.edited || workingExcl.customWording)
                ? cleanBase.fields.map((f) => (f.key === 'exclusions' ? { ...f, value: workingExcl.value, edited: true, ...(workingExcl.customWording ? { customWording: workingExcl.customWording } : {}) } : f))
                : cleanBase.fields;
            const textMarkers = [...entry.analysis.text.matchAll(/^[ \t]*\[Scope (#[0-9a-f]{4})\][ \t]*$/gim)].map((m) =>
              m[1]!.toUpperCase(),
            );
            const scopeRef =
              entry.analysis.scopeId ?? entry.analysis.scopeConfirmation ?? textMarkers[0] ?? workingDraft.sentScopeId;
            const prevSends = [...(workingDraft.previousSends ?? [])];
            const knownScopeIds = new Set<string>([
              ...(scopeRef ? [scopeRef] : []),
              ...prevSends.map((s) => s.sentScopeId),
            ]);
            for (const candId of [workingDraft.sentScopeId, ...textMarkers]) {
              if (!candId || knownScopeIds.has(candId)) continue;
              knownScopeIds.add(candId);
              prevSends.push({
                sentScopeId: candId,
                sentQuestionIds: workingDraft.sentQuestionIds ?? [],
                sentOptions: workingDraft.sentOptions ?? {},
                sentQuestions: workingDraft.sentQuestions ?? [],
              });
            }
            const replayDraft: Draft = {
              ...cleanBase,
              fields: cleanFields,
              ...(scopeRef ? { sentScopeId: scopeRef } : {}),
              ...(workingDraft.sentQuestionIds ? { sentQuestionIds: workingDraft.sentQuestionIds } : {}),
              ...(workingDraft.sentOptions ? { sentOptions: workingDraft.sentOptions } : {}),
              ...(workingDraft.sentQuestions ? { sentQuestions: workingDraft.sentQuestions } : {}),
              ...(prevSends.length > 0 ? { previousSends: prevSends } : {}),
            };
            const replayAcceptedIds = entry.acceptedIds.filter((id) => {
              const ch = entry.analysis.changes.find((c) => c.id === id);
              return !(ch && ch.touchesEditedField && (entry.choices[id] ?? 'keep-mine') === 'keep-mine');
            });
            const out = applyFn(conv, rev, replayDraft, entry.analysis, replayAcceptedIds, entry.choices);
            conv = out.conversation;
            rev = out.review;
          }
          replyBaseRev = applyFindingChanges(rev, []);
          rev = rulesOnlyChanges.length > 0 ? applyFindingChanges(replyBaseRev, rulesOnlyChanges) : replyBaseRev;
        } else if (action.session.conversation && action.session.conversation.replies.length > 0) {
          conv = action.session.conversation;
          replyBaseRev = { ...baseReview, replies: conv.replies };
          rev = { ...effectiveReview, replies: conv.replies };
        }

        const restoredDraft = hadAiChanges
          ? rebaseDraft(workingDraft, rev)
          : workingDraft;
        const restoredAnsweredQuestions: StoredAnsweredQuestion[] = [];
        const restoredSeen = new Set<string>();
        for (const entry of storedApplied) {
          for (const q of entry.answeredQuestions ?? []) {
            if (!restoredSeen.has(q.id)) {
              restoredSeen.add(q.id);
              restoredAnsweredQuestions.push(q);
            }
          }
        }
        const answeredQuestionIds = [
          ...storedApplied.flatMap((entry) =>
            entry.analysis.changes
              .filter(
                (c) =>
                  c.kind !== 'unclear' &&
                  entry.acceptedIds.includes(c.id) &&
                  !(c.touchesEditedField && (entry.choices[c.id] ?? 'keep-mine') === 'keep-mine'),
              )
              .map((c) => c.answersQuestionId)
              .filter((id): id is string => Boolean(id)),
          ),
          ...restoredAnsweredQuestions.map((q) => q.id),
        ];

        return {
          ...INITIAL_STATE,
          projectId: action.session.projectId ?? nextProjectId(),
          cloudAllowed: false,
          cloudLocalOnly: true,
          cloudChoiceInSession: state.cloudChoiceInSession ?? null,
          composerText: action.session.request,
          reviewed: {
            text: action.session.request,
            findingChanges: rulesOnlyChanges,
            ...(storedApplied.length > 0 || conv.replies.length > 0
              ? { replyBaseReview: replyBaseRev ?? rev, replyReview: rev }
              : {}),
          },
          draft: restoredDraft,
          storageOk: state.storageOk,
          reviewSeq: state.reviewSeq + 1,
          // A reload lands where the person was; sessions saved before steps existed open the editor.
          view: action.session.view ?? 'editor',
          conversation: conv,
          appliedReplies: storedApplied,
          replyChangedDecisions: action.session.replyChangedDecisions ?? [],
          answeredQuestionIds: [...new Set(answeredQuestionIds)],
          answeredQuestions: restoredAnsweredQuestions,
          activeLedgerDoc: action.session.activeLedgerDoc ?? 'request',
          reviewChecklistIds: action.session.reviewChecklistIds ?? {},
        };
      } catch (err) {
        return {
          ...state,
          engineError: err instanceof Error ? err.message : 'Could not restore saved session.',
        };
      }
    }

    case 'SYNC_MERGED_DRAFT': {
      if (!state.reviewed || !state.draft) return state;
      return {
        ...state,
        draft: action.session.draft,
        reviewed: {
          ...state.reviewed,
          findingChanges: action.session.findingChanges,
        },
        ...(action.session.conversation ? { conversation: action.session.conversation } : {}),
        ...(action.session.appliedReplies ? { appliedReplies: action.session.appliedReplies } : {}),
        ...(action.session.replyChangedDecisions ? { replyChangedDecisions: action.session.replyChangedDecisions } : {}),
      };
    }

    case 'SET_STORAGE_OK':
      return { ...state, storageOk: action.ok };

    case 'DISMISS_ENGINE_ERROR':
      return { ...state, engineError: null };

    case 'APPLY_AI_REVIEW': {
      if (!state.reviewed || !state.draft || state.reviewed.text !== action.record.text) {
        return state;
      }
      if (action.record.projectId && action.record.projectId !== state.projectId) {
        return state;
      }
      // A client reply has already advanced the draft and review beyond the pre-reply text: keep AI metadata
      // without rebasing the post-reply draft back to pre-reply AI findings.
      if (state.reviewed.replyReview || state.appliedReplies.length > 0) {
        return { ...state, aiEnhanced: action.record };
      }
      const merged =
        state.reviewed.findingChanges.length > 0
          ? applyFindingChanges(action.record.review, state.reviewed.findingChanges)
          : action.record.review;
      const nextDraft = rebaseDraft(state.draft, merged);
      return {
        ...state,
        aiEnhanced: action.record,
        draft: nextDraft,
      };
    }

    case 'CLEAR_AI_REVIEW': {
      if (!state.aiEnhanced && !(state.reviewed?.replyBaseReview?.findings.some((f) => f.source === 'ai'))) {
        return state;
      }
      if (!state.reviewed || !state.draft) {
        return { ...state, aiEnhanced: null };
      }
      const rulesOnlyChanges = state.reviewed.findingChanges.filter((c) => !c.id.startsWith('ai-'));
      if (state.reviewed.replyReview || state.appliedReplies.length > 0) {
        const baseReply = state.reviewed.replyBaseReview;
        if (!baseReply) {
          return {
            ...state,
            aiEnhanced: null,
            reviewed: { ...state.reviewed, findingChanges: rulesOnlyChanges },
          };
        }
        const strippedFindings = baseReply.findings.filter((f) => f.kind !== 'missing' && f.source !== 'ai');
        const rebuiltBase = buildReview(
          baseReply.request,
          strippedFindings,
          baseReply.speakers,
          baseReply.clauses,
          baseReply.clauseContexts,
          baseReply.replies,
        );
        const cleanReplyBase = applyFindingChanges(rebuiltBase, []);
        const nextReplyReview =
          rulesOnlyChanges.length > 0 ? applyFindingChanges(cleanReplyBase, rulesOnlyChanges) : cleanReplyBase;
        return {
          ...state,
          aiEnhanced: null,
          reviewed: {
            ...state.reviewed,
            findingChanges: rulesOnlyChanges,
            replyBaseReview: cleanReplyBase,
            replyReview: nextReplyReview,
          },
        };
      }
      const baseReview = analyze(state.reviewed.text);
      const nextReview =
        rulesOnlyChanges.length > 0 ? applyFindingChanges(baseReview, rulesOnlyChanges) : baseReview;
      const nextDraft = rebaseDraft(state.draft, nextReview);
      return {
        ...state,
        aiEnhanced: null,
        reviewed: { text: state.reviewed.text, findingChanges: rulesOnlyChanges },
        draft: nextDraft,
      };
    }
  }
}
