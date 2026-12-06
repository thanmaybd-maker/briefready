import {
  addChecklistItem,
  addQuestion,
  analyze,
  applyFindingChanges,
  createDraft,
  editChecklistItem,
  editField,
  editQuestion,
  moveQuestion,
  rebaseDraft,
  removeChecklistItem,
  removeQuestion,
  resetField,
  toggleChecklistItem,
  toggleQuestion,
  type DecisionKey,
  type Draft,
  type Label,
  type Review,
} from '../engine';
import type { NeuralMemoryProfile } from '../ai/types';
import type { FindingChange, StoredSession } from '../utils/storage';

export const MAX_REQUEST_CHARS = 50_000;

export interface ReviewedRecord {
  text: string;
  findingChanges: FindingChange[];
}

export interface AiEnhancedRecord {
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

export type ResultsTab = 'brief' | 'questions' | 'findings';

export interface AppState {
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
}

export type AppAction =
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
  | { type: 'RESET_FIELD'; key: DecisionKey }
  | { type: 'TOGGLE_CHECKLIST'; id: string }
  | { type: 'EDIT_CHECKLIST'; id: string; text: string }
  | { type: 'ADD_CHECKLIST'; text: string }
  | { type: 'CLARIFY_REVIEW_ITEM'; findingId: string; text: string }
  | { type: 'REMOVE_CHECKLIST'; id: string }
  | { type: 'EDIT_QUESTION'; id: string; text: string }
  | { type: 'TOGGLE_QUESTION'; id: string }
  | { type: 'ADD_QUESTION'; text: string }
  | { type: 'REMOVE_QUESTION'; id: string }
  | { type: 'MOVE_QUESTION'; id: string; delta: -1 | 1 }
  | { type: 'SET_COPY_FEEDBACK'; feedback: CopyFeedback }
  | { type: 'DISMISS_COPY_FEEDBACK' }
  | { type: 'REQUEST_CLEAR' }
  | { type: 'CANCEL_CLEAR' }
  | { type: 'CONFIRM_CLEAR' }
  | { type: 'RESTORE_SESSION'; session: StoredSession }
  | { type: 'SET_STORAGE_OK'; ok: boolean }
  | { type: 'DISMISS_ENGINE_ERROR' }
  | { type: 'APPLY_AI_REVIEW'; record: AiEnhancedRecord }
  | { type: 'CLEAR_AI_REVIEW' };

const IDLE_COPY: CopyFeedback = { kind: 'idle', targetLabel: '', manualText: '' };

export const INITIAL_STATE: AppState = {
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
};

/** Derives a full Review from a ReviewedRecord (and optional on-device AI enhancement) without storing Review in sessionStorage. */
export function deriveReview(
  reviewed: ReviewedRecord | null,
  aiEnhanced: AiEnhancedRecord | null = null,
): Review | null {
  if (!reviewed) return null;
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
      state.aiEnhanced && state.aiEnhanced.text === state.reviewed.text
        ? state.aiEnhanced.review
        : analyze(state.reviewed.text);
    const nextReview = applyFindingChanges(base, nextChanges);
    const nextDraft = rebaseDraft(state.draft, nextReview);
    return {
      ...state,
      reviewed: { text: state.reviewed.text, findingChanges: nextChanges },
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

export function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'SET_COMPOSER':
      return {
        ...state,
        composerText: action.text,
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
          composerText: action.text,
          reviewed: { text: action.text, findingChanges: [] },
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
        return {
          ...state,
          reviewed: { text: state.composerText, findingChanges: [] },
          draft: keepEdits && state.draft ? rebaseDraft(state.draft, review) : draft,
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
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'BriefReady could not analyse that text.';
        return { ...state, engineError: msg };
      }
    }

    case 'REVIEW_TRUNCATED': {
      const sliced = state.composerText.slice(0, MAX_REQUEST_CHARS);
      if (!sliced.trim()) return state;
      try {
        const { draft } = runFreshReview(sliced);
        return {
          ...state,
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

    case 'DISMISS_FINDING':
      return applyChangeAndRebase(state, { id: action.id, userConfirmed: false, dismissed: true });

    case 'UNDO_FINDING':
      return applyChangeAndRebase(state, { id: action.id });

    case 'EDIT_FIELD':
      return updateDraft(state, (d) => editField(d, action.key, action.value));

    case 'RESET_FIELD':
      return updateDraft(state, (d) => resetField(d, action.key));

    case 'TOGGLE_CHECKLIST':
      return updateDraft(state, (d) => toggleChecklistItem(d, action.id));

    case 'EDIT_CHECKLIST':
      return updateDraft(state, (d) => editChecklistItem(d, action.id, action.text));

    case 'ADD_CHECKLIST':
      return action.text.trim()
        ? updateDraft(state, (d) => addChecklistItem(d, action.text.trim()))
        : state;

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

    case 'REMOVE_CHECKLIST':
      return updateDraft(state, (d) => removeChecklistItem(d, action.id));

    case 'EDIT_QUESTION':
      return updateDraft(state, (d) => editQuestion(d, action.id, action.text));

    case 'TOGGLE_QUESTION':
      return updateDraft(state, (d) => toggleQuestion(d, action.id));

    case 'ADD_QUESTION':
      return action.text.trim()
        ? updateDraft(state, (d) => addQuestion(d, action.text.trim()))
        : state;

    case 'REMOVE_QUESTION':
      return updateDraft(state, (d) => removeQuestion(d, action.id));

    case 'MOVE_QUESTION':
      return updateDraft(state, (d) => moveQuestion(d, action.id, action.delta));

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
        storageOk: state.storageOk,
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
        const restoredDraft = hadAiChanges
          ? rebaseDraft(action.session.draft, effectiveReview)
          : action.session.draft;
        return {
          ...INITIAL_STATE,
          composerText: action.session.request,
          reviewed: {
            text: action.session.request,
            findingChanges: rulesOnlyChanges,
          },
          draft: restoredDraft,
          storageOk: state.storageOk,
          activeTab: state.activeTab,
        };
      } catch {
        return state;
      }
    }

    case 'SET_STORAGE_OK':
      return { ...state, storageOk: action.ok };

    case 'DISMISS_ENGINE_ERROR':
      return { ...state, engineError: null };

    case 'APPLY_AI_REVIEW': {
      if (!state.reviewed || !state.draft || state.reviewed.text !== action.record.text) {
        return state;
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
      if (!state.aiEnhanced) return state;
      if (!state.reviewed || !state.draft) {
        return { ...state, aiEnhanced: null };
      }
      const rulesOnlyChanges = state.reviewed.findingChanges.filter((c) => !c.id.startsWith('ai-'));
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
