import {
  DECISIONS,
  type Conversation,
  type DecisionKey,
  type Draft,
  type EditChoice,
  type ReplyAnalysis,
  type SpanDoc,
} from '../engine';

export const STORAGE_KEY = 'briefready:v1';
export const RECOVERY_KEY = 'briefready:draft-recovery:v1';
export const SCHEMA_VERSION = 1;
const MAX_REQUEST_CHARS = 50_000;
const VALID_DECISIONS = new Set<string>(DECISIONS.map((d) => d.key));
const FORBIDDEN_RECORD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isDecisionKey(val: unknown): val is DecisionKey {
  return typeof val === 'string' && VALID_DECISIONS.has(val);
}

function isSafeRecordKey(k: string): boolean {
  return !FORBIDDEN_RECORD_KEYS.has(k);
}

function isSafeRecord(val: unknown): val is Record<string, unknown> {
  return isRecord(val) && Object.getOwnPropertyNames(val).every(isSafeRecordKey);
}

export interface FindingChange {
  id: string;
  userConfirmed?: boolean;
  dismissed?: boolean;
}

/** The screen a reload returns to. The guide is not saved; a reload inside it lands on the brief. */
export type StoredView = 'review' | 'changes' | 'ask' | 'editor';
const STORED_VIEWS: readonly string[] = ['review', 'changes', 'ask', 'editor'];

export interface StoredAppliedReplySummary {
  id: string;
  decision: DecisionKey;
  kind: string;
  beforeValue: string | null;
  afterValue: string | null;
}

export interface StoredAnsweredQuestion {
  id: string;
  text: string;
  decision: DecisionKey | null;
}

export interface StoredAppliedReply {
  replyIndex: number;
  analysis: ReplyAnalysis;
  acceptedIds: string[];
  choices: Record<string, EditChoice>;
  changedDecisions: DecisionKey[];
  summaries: StoredAppliedReplySummary[];
  answeredQuestions?: StoredAnsweredQuestion[];
}

export interface StoredSession {
  v: 1;
  projectId?: string;
  request: string;
  draft: Draft;
  findingChanges: FindingChange[];
  savedAt: string;
  view?: StoredView;
  conversation?: Conversation;
  appliedReplies?: StoredAppliedReply[];
  replyChangedDecisions?: DecisionKey[];
  activeLedgerDoc?: SpanDoc;
  reviewChecklistIds?: Record<string, string>;
}

export interface DraftRecovery {
  composerText?: string;
  session?: StoredSession;
}

export interface LoadResult {
  data: StoredSession | null;
  ok: boolean;
  /** Only set for a deployment-triggered reload. Replaced on the first normal write. */
  recoveryText?: string;
}

function getDefaultStorage(): Storage | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function isStringArray(val: unknown): val is string[] {
  return Array.isArray(val) && val.every((s) => typeof s === 'string');
}

const VALID_CHECKLIST_KINDS = new Set([
  'deliverable', 'page', 'feature', 'integration', 'responsibility', 'constraint', 'exclusion', 'open',
]);
const VALID_CHANGE_KINDS = new Set([
  'answers', 'resolves', 'adds', 'removes', 'changes', 'defers', 'unclear', 'restates',
]);
const VALID_EDIT_CHOICES = new Set(['keep-mine', 'use-client']);

function isValidSpan(val: unknown): boolean {
  if (!isRecord(val)) return false;
  return (
    typeof val.doc === 'string' &&
    /^(request|reply-\d+)$/.test(val.doc) &&
    typeof val.start === 'number' &&
    Number.isInteger(val.start) &&
    val.start >= 0 &&
    typeof val.end === 'number' &&
    Number.isInteger(val.end) &&
    val.end >= val.start &&
    typeof val.text === 'string'
  );
}

function isValidDraftField(val: unknown): boolean {
  if (!isRecord(val)) return false;
  return (
    isDecisionKey(val.key) &&
    typeof val.title === 'string' &&
    (val.value === null || typeof val.value === 'string') &&
    (val.original === null || typeof val.original === 'string') &&
    typeof val.edited === 'boolean' &&
    (val.answeredInReview === undefined || typeof val.answeredInReview === 'boolean') &&
    (val.decidedByAi === undefined || typeof val.decidedByAi === 'boolean') &&
    ['reviewAnswer', 'manualAnswer', 'customWording', 'answeredQuestionId', 'decidedBy'].every(
      (key) => val[key] === undefined || typeof val[key] === 'string',
    )
  );
}

function isValidChecklistItem(val: unknown): boolean {
  if (!isRecord(val)) return false;
  return (
    typeof val.id === 'string' &&
    typeof val.kind === 'string' &&
    VALID_CHECKLIST_KINDS.has(val.kind) &&
    typeof val.text === 'string' &&
    typeof val.original === 'string' &&
    typeof val.open === 'boolean' &&
    typeof val.done === 'boolean' &&
    typeof val.edited === 'boolean' &&
    typeof val.added === 'boolean' &&
    (val.phase === undefined || val.phase === 'launch' || val.phase === 'later') &&
    (val.movedByPerson === undefined || typeof val.movedByPerson === 'boolean')
  );
}

function isValidRemovedChecklistEntry(val: unknown): boolean {
  if (!isRecord(val)) return false;
  return (
    typeof val.id === 'string' &&
    typeof val.kind === 'string' &&
    VALID_CHECKLIST_KINDS.has(val.kind) &&
    typeof val.original === 'string' &&
    typeof val.text === 'string' &&
    (val.phase === undefined || val.phase === 'launch' || val.phase === 'later')
  );
}

function isValidQuestion(val: unknown): boolean {
  if (!isRecord(val)) return false;
  return (
    typeof val.id === 'string' &&
    (val.decision === null || isDecisionKey(val.decision)) &&
    (val.tier === null || typeof val.tier === 'string') &&
    typeof val.text === 'string' &&
    typeof val.original === 'string' &&
    typeof val.included === 'boolean' &&
    (val.customOptions === undefined || isStringArray(val.customOptions)) &&
    (val.hiddenByPromotion === undefined || typeof val.hiddenByPromotion === 'boolean') &&
    typeof val.edited === 'boolean' &&
    typeof val.added === 'boolean'
  );
}

function isValidSentSnapshot(val: unknown): boolean {
  if (!isRecord(val)) return false;
  return (
    typeof val.sentScopeId === 'string' &&
    /^#[0-9A-F]{4}$/.test(val.sentScopeId) &&
    isStringArray(val.sentQuestionIds) &&
    isSafeRecord(val.sentOptions) &&
    Object.values(val.sentOptions).every(isStringArray) &&
    Array.isArray(val.sentQuestions) &&
    val.sentQuestions.every(
      (q) => isRecord(q) && typeof q.id === 'string' && typeof q.text === 'string' && typeof q.answered === 'boolean',
    )
  );
}

function isValidDraft(val: unknown): val is Draft {
  if (!isRecord(val)) return false;
  return (
    (val.finishedAgreement === undefined || typeof val.finishedAgreement === 'string') &&
    (val.liveCursor === undefined || (typeof val.liveCursor === 'number' && Number.isSafeInteger(val.liveCursor) && val.liveCursor>=0)) &&
    (val.liveHistory === undefined || (Array.isArray(val.liveHistory) && val.liveHistory.every(h=>
      isRecord(h) && typeof h.id==='string' && typeof h.questionId==='string' && typeof h.text==='string' &&
      typeof h.answer==='string' && (h.reason===undefined||typeof h.reason==='string') &&
      (h.decision===null||isDecisionKey(h.decision)) && (h.prior===undefined||isValidDraftField(h.prior)) &&
      typeof h.status==='string' && ['pending','applied','dismissed','undone','acknowledged'].includes(h.status)))) &&
    (val.pendingReplyConflicts===undefined || (Array.isArray(val.pendingReplyConflicts) && val.pendingReplyConflicts.every(c=>
      isRecord(c) && typeof c.text==='string' && (c.decision===null||isDecisionKey(c.decision))))) &&
    typeof val.title === 'string' &&
    Array.isArray(val.fields) &&
    val.fields.every(isValidDraftField) &&
    Array.isArray(val.checklist) &&
    val.checklist.every(isValidChecklistItem) &&
    (val.removedChecklist === undefined ||
      (Array.isArray(val.removedChecklist) && val.removedChecklist.every(isValidRemovedChecklistEntry))) &&
    Array.isArray(val.questions) &&
    val.questions.every(isValidQuestion) &&
    (val.reserve === undefined || (Array.isArray(val.reserve) && val.reserve.every(isValidQuestion))) &&
    (val.sentScopeId === undefined || (typeof val.sentScopeId === 'string' && /^#[0-9A-F]{4}$/.test(val.sentScopeId))) &&
    (val.sentQuestionIds === undefined || isStringArray(val.sentQuestionIds)) &&
    (val.sentQuestions === undefined || (Array.isArray(val.sentQuestions) && val.sentQuestions.every(
      (q) => isRecord(q) && typeof q.id === 'string' && typeof q.text === 'string' && typeof q.answered === 'boolean',
    ))) &&
    (val.sentOptions === undefined || (isSafeRecord(val.sentOptions) && Object.values(val.sentOptions).every(isStringArray))) &&
    (val.previousSends === undefined || (Array.isArray(val.previousSends) && val.previousSends.every(isValidSentSnapshot))) &&
    (val.confirmedScope === undefined ||
      (isRecord(val.confirmedScope) &&
        typeof val.confirmedScope.scopeId === 'string' &&
        /^#[0-9A-F]{4}$/.test(val.confirmedScope.scopeId) &&
        typeof val.confirmedScope.replyIndex === 'number' &&
        Number.isFinite(val.confirmedScope.replyIndex))) &&
    (val.questionAnswers === undefined ||
      (isSafeRecord(val.questionAnswers) &&
        Object.values(val.questionAnswers).every(
          (qa) =>
            isRecord(qa) &&
            typeof qa.text === 'string' &&
            typeof qa.answer === 'string' &&
            ((qa.key === null &&
              qa.by === 'client' &&
              isValidSpan(qa.quote) &&
              (qa.scopeId === undefined || (typeof qa.scopeId === 'string' && /^#[0-9A-F]{4}$/.test(qa.scopeId)))) ||
              (isDecisionKey(qa.key) && (qa.by === 'person' || qa.by === 'ai'))),
        )))
  );
}

function isValidFindingChange(val: unknown): val is FindingChange {
  if (!isRecord(val)) return false;
  if (typeof val.id !== 'string' || !val.id) return false;
  if (val.userConfirmed !== undefined && typeof val.userConfirmed !== 'boolean') return false;
  if (val.dismissed !== undefined && typeof val.dismissed !== 'boolean') return false;
  return true;
}

function isValidConversation(val: unknown): val is Conversation {
  if (!isRecord(val) || typeof val.request !== 'string' || val.request.length > MAX_REQUEST_CHARS || !Array.isArray(val.replies)) {
    return false;
  }
  return val.replies.every(
    (r) =>
      isRecord(r) &&
      typeof r.index === 'number' &&
      Number.isInteger(r.index) &&
      r.index >= 1 &&
      typeof r.text === 'string' &&
      r.text.length <= MAX_REQUEST_CHARS &&
      (r.label === undefined || typeof r.label === 'string'),
  );
}

function isValidAnsweredQuestion(val: unknown): val is StoredAnsweredQuestion {
  if (!isRecord(val)) return false;
  return (
    typeof val.id === 'string' &&
    typeof val.text === 'string' &&
    (val.decision === null || isDecisionKey(val.decision))
  );
}

function isValidAppliedReply(val: unknown): val is StoredAppliedReply {
  if (!isRecord(val)) return false;
  return (
    typeof val.replyIndex === 'number' &&
    Number.isInteger(val.replyIndex) &&
    val.replyIndex >= 1 &&
    isRecord(val.analysis) &&
    typeof val.analysis.text === 'string' &&
    val.analysis.text.length <= MAX_REQUEST_CHARS &&
    (val.analysis.replyIndex === undefined || (typeof val.analysis.replyIndex === 'number' && Number.isInteger(val.analysis.replyIndex))) &&
    (val.analysis.stillOpenQuestionIds === undefined || isStringArray(val.analysis.stillOpenQuestionIds)) &&
    (val.analysis.scopeId === undefined || (typeof val.analysis.scopeId === 'string' && /^#[0-9A-F]{4}$/.test(val.analysis.scopeId))) &&
    (val.analysis.scopeConfirmation === undefined || (typeof val.analysis.scopeConfirmation === 'string' && /^#[0-9A-F]{4}$/.test(val.analysis.scopeConfirmation))) &&
    Array.isArray(val.analysis.changes) &&
    Array.isArray(val.analysis.unmatched) &&
    val.analysis.unmatched.every(isValidSpan) &&
    (val.analysis.customAnswers === undefined ||
      (Array.isArray(val.analysis.customAnswers) &&
        val.analysis.customAnswers.every(
          (ca) =>
            isRecord(ca) &&
            typeof ca.id === 'string' &&
            typeof ca.questionId === 'string' &&
            typeof ca.text === 'string' &&
            typeof ca.answer === 'string' &&
            isValidSpan(ca.quote),
        ))) &&
    val.analysis.changes.every(
      (c) =>
        isRecord(c) &&
        typeof c.id === 'string' &&
        isDecisionKey(c.decision) &&
        typeof c.kind === 'string' &&
        VALID_CHANGE_KINDS.has(c.kind) &&
        isRecord(c.before) &&
        (c.before.value === null || typeof c.before.value === 'string') &&
        isRecord(c.after) &&
        (c.after.value === null || typeof c.after.value === 'string') &&
        Array.isArray(c.quotes) &&
        c.quotes.every(isValidSpan),
    ) &&
    isStringArray(val.acceptedIds) &&
    isSafeRecord(val.choices) &&
    Object.values(val.choices).every((ch) => typeof ch === 'string' && VALID_EDIT_CHOICES.has(ch)) &&
    isStringArray(val.changedDecisions) &&
    val.changedDecisions.every(isDecisionKey) &&
    Array.isArray(val.summaries) &&
    val.summaries.every(
      (s) =>
        isRecord(s) &&
        typeof s.id === 'string' &&
        isDecisionKey(s.decision) &&
        typeof s.kind === 'string' &&
        (s.beforeValue === null || typeof s.beforeValue === 'string') &&
        (s.afterValue === null || typeof s.afterValue === 'string'),
    ) &&
    (val.answeredQuestions === undefined ||
      (Array.isArray(val.answeredQuestions) && val.answeredQuestions.every(isValidAnsweredQuestion)))
  );
}

/** Backups are user-supplied. Validate the full draft before passing it to the workspace. */
export function isValidStoredSession(val: unknown): val is StoredSession {
  return isRecord(val) && val.v === SCHEMA_VERSION &&
    (val.projectId === undefined || (typeof val.projectId === 'string' && val.projectId.trim().length > 0 && val.projectId.length <= 120)) &&
    typeof val.request === 'string' && Boolean(val.request.trim()) && val.request.length <= MAX_REQUEST_CHARS &&
    typeof val.savedAt === 'string' && Number.isFinite(Date.parse(val.savedAt)) && isValidDraft(val.draft) &&
    Array.isArray(val.findingChanges) && val.findingChanges.every(isValidFindingChange) &&
    (val.view === undefined || (typeof val.view === 'string' && STORED_VIEWS.includes(val.view))) &&
    (val.conversation === undefined || (isValidConversation(val.conversation) && val.conversation.request === val.request)) &&
    (val.appliedReplies === undefined || (Array.isArray(val.appliedReplies) && val.appliedReplies.every(isValidAppliedReply))) &&
    (val.replyChangedDecisions === undefined || (isStringArray(val.replyChangedDecisions) && val.replyChangedDecisions.every(isDecisionKey))) &&
    (val.activeLedgerDoc === undefined || (typeof val.activeLedgerDoc === 'string' && /^(request|reply-\d+)$/.test(val.activeLedgerDoc))) &&
    (val.reviewChecklistIds === undefined || (isSafeRecord(val.reviewChecklistIds) && Object.values(val.reviewChecklistIds).every((v) => typeof v === 'string')));
}

export function shouldPersistSession(
  conversation: Conversation | null | undefined,
  draft: Draft | null | undefined,
): boolean {
  if (conversation && conversation.replies.length > 0) return true;
  // Returning from WhatsApp or Gmail may reload a backgrounded mobile tab before
  // the first reply. Keep the exact question order, letters and scope reference (including 0-question scope confirmations).
  if (draft?.finishedAgreement || draft?.liveHistory?.length) return true;
  if (draft?.sentScopeId && Array.isArray(draft.sentQuestionIds) && draft.sentOptions) return true;
  if (draft && draft.checklist.some((c) => Boolean(c.movedByPerson))) return true;
  return false;
}

/** Reads and validates the versioned session payload. Never throws. */
export function loadSession(storage?: Storage): LoadResult {
  const store = storage ?? getDefaultStorage();
  if (!store) return { data: null, ok: false };
  try {
    const raw = store.getItem(STORAGE_KEY);
    if (!raw) return { data: null, ok: true };
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.v !== SCHEMA_VERSION) {
      return { data: null, ok: true };
    }
    const recovery = typeof parsed.recoveryText === 'string' ? { recoveryText: parsed.recoveryText } : {};
    if (
      typeof parsed.request !== 'string' ||
      parsed.request.length > MAX_REQUEST_CHARS ||
      !isValidDraft(parsed.draft) ||
      !Array.isArray(parsed.findingChanges) ||
      !parsed.findingChanges.every(isValidFindingChange) ||
      typeof parsed.savedAt !== 'string' ||
      !Number.isFinite(Date.parse(parsed.savedAt))
    ) {
      return { data: null, ok: true, ...recovery };
    }
    const conversation = isValidConversation(parsed.conversation) ? parsed.conversation : undefined;
    const appliedReplies =
      Array.isArray(parsed.appliedReplies) && parsed.appliedReplies.every(isValidAppliedReply)
        ? parsed.appliedReplies
        : undefined;
    const replyChangedDecisions =
      Array.isArray(parsed.replyChangedDecisions) &&
      parsed.replyChangedDecisions.every(isDecisionKey)
        ? (parsed.replyChangedDecisions as DecisionKey[])
        : undefined;
    const activeLedgerDoc =
      typeof parsed.activeLedgerDoc === 'string' &&
      (parsed.activeLedgerDoc === 'request' || /^reply-\d+$/.test(parsed.activeLedgerDoc))
        ? (parsed.activeLedgerDoc as SpanDoc)
        : undefined;
    const projectId =
      typeof parsed.projectId === 'string' && parsed.projectId.trim().length > 0 && parsed.projectId.length <= 120
        ? parsed.projectId
        : undefined;
    const reviewChecklistIds =
      isSafeRecord(parsed.reviewChecklistIds) && Object.values(parsed.reviewChecklistIds).every((v) => typeof v === 'string')
        ? (parsed.reviewChecklistIds as Record<string, string>)
        : undefined;
    return {
      data: {
        v: SCHEMA_VERSION,
        ...(projectId ? { projectId } : {}),
        request: parsed.request,
        draft: parsed.draft,
        findingChanges: parsed.findingChanges,
        savedAt: parsed.savedAt,
        ...(typeof parsed.view === 'string' && STORED_VIEWS.includes(parsed.view) ? { view: parsed.view as StoredView } : {}),
        ...(conversation ? { conversation } : {}),
        ...(appliedReplies ? { appliedReplies } : {}),
        ...(replyChangedDecisions ? { replyChangedDecisions } : {}),
        ...(activeLedgerDoc ? { activeLedgerDoc } : {}),
        ...(reviewChecklistIds ? { reviewChecklistIds } : {}),
      },
      ok: true,
      ...recovery,
    };
  } catch {
    return { data: null, ok: false };
  }
}

/** One atomic write. A failed update must leave the previous session intact. */
export function saveChunkRecovery(composerText: string, session: StoredSession | null): boolean {
  const store = getDefaultStorage();
  if (!store) return false;
  try {
    store.setItem(STORAGE_KEY, JSON.stringify({ v: SCHEMA_VERSION, ...session, recoveryText: composerText }));
    return true;
  } catch {
    return false;
  }
}

/** Saves the current session draft without persisting the derived Review. Never throws. */
export function saveSession(
  payload: Omit<StoredSession, 'v' | 'savedAt'>,
  storage?: Storage,
): boolean {
  const store = storage ?? getDefaultStorage();
  if (!store) return false;
  try {
    const record: StoredSession = {
      v: SCHEMA_VERSION,
      ...(payload.projectId ? { projectId: payload.projectId } : {}),
      request: payload.request,
      draft: payload.draft,
      findingChanges: payload.findingChanges,
      savedAt: new Date().toISOString(),
      ...(payload.view ? { view: payload.view } : {}),
      ...(payload.conversation ? { conversation: payload.conversation } : {}),
      ...(payload.appliedReplies ? { appliedReplies: payload.appliedReplies } : {}),
      ...(payload.replyChangedDecisions ? { replyChangedDecisions: payload.replyChangedDecisions } : {}),
      ...(payload.activeLedgerDoc ? { activeLedgerDoc: payload.activeLedgerDoc } : {}),
      ...(payload.reviewChecklistIds && Object.keys(payload.reviewChecklistIds).length ? { reviewChecklistIds: payload.reviewChecklistIds } : {}),
    };
    store.setItem(STORAGE_KEY, JSON.stringify(record));
    return true;
  } catch {
    return false;
  }
}

/** Clears BriefReady's session storage entry. Never throws. */
export function clearSession(storage?: Storage): boolean {
  const store = storage ?? getDefaultStorage();
  if (!store) return false;
  try {
    store.removeItem(STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

/** Tab-only draft recovery (explicitly restored on click, never exposes client text on landing). */
export function saveDraftRecovery(recovery: DraftRecovery, storage?: Storage): boolean {
  const store = storage ?? getDefaultStorage();
  if (!store) return false;
  try {
    if (!recovery.composerText && !recovery.session) {
      store.removeItem(RECOVERY_KEY);
      return true;
    }
    store.setItem(RECOVERY_KEY, JSON.stringify(recovery));
    return true;
  } catch {
    return false;
  }
}

export function loadDraftRecovery(storage?: Storage): DraftRecovery | null {
  const store = storage ?? getDefaultStorage();
  if (!store) return null;
  try {
    const raw = store.getItem(RECOVERY_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    // Only reviewed requests have a 50,000-character limit. Keep the original paste
    // available for editing, including the tail of a larger imported text file.
    const composerText = typeof parsed.composerText === 'string' ? parsed.composerText : undefined;
    const session = isValidStoredSession(parsed.session) ? parsed.session : undefined;
    if (!composerText && !session) return null;
    return { ...(composerText !== undefined ? { composerText } : {}), ...(session ? { session } : {}) };
  } catch {
    return null;
  }
}

export function clearDraftRecovery(storage?: Storage): boolean {
  const store = storage ?? getDefaultStorage();
  if (!store) return false;
  try {
    store.removeItem(RECOVERY_KEY);
    return true;
  } catch {
    return false;
  }
}
