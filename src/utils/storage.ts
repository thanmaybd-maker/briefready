import type {
  Conversation,
  DecisionKey,
  Draft,
  EditChoice,
  ReplyAnalysis,
  SpanDoc,
} from '../engine';

export const STORAGE_KEY = 'briefready:v1';
export const SCHEMA_VERSION = 1;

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
  request: string;
  draft: Draft;
  findingChanges: FindingChange[];
  savedAt: string;
  view?: StoredView;
  conversation?: Conversation;
  appliedReplies?: StoredAppliedReply[];
  replyChangedDecisions?: DecisionKey[];
  activeLedgerDoc?: SpanDoc;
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

function isValidDraftField(val: unknown): boolean {
  if (!isRecord(val)) return false;
  return (
    typeof val.key === 'string' &&
    typeof val.title === 'string' &&
    (val.value === null || typeof val.value === 'string') &&
    (val.original === null || typeof val.original === 'string') &&
    typeof val.edited === 'boolean' &&
    ['reviewAnswer', 'customWording', 'answeredQuestionId', 'decidedBy'].every(
      (key) => val[key] === undefined || typeof val[key] === 'string',
    )
  );
}

function isValidChecklistItem(val: unknown): boolean {
  if (!isRecord(val)) return false;
  return (
    typeof val.id === 'string' &&
    typeof val.kind === 'string' &&
    typeof val.text === 'string' &&
    typeof val.original === 'string' &&
    typeof val.open === 'boolean' &&
    typeof val.done === 'boolean' &&
    typeof val.edited === 'boolean' &&
    typeof val.added === 'boolean'
  );
}

function isValidQuestion(val: unknown): boolean {
  if (!isRecord(val)) return false;
  return (
    typeof val.id === 'string' &&
    (val.decision === null || typeof val.decision === 'string') &&
    (val.tier === null || typeof val.tier === 'string') &&
    typeof val.text === 'string' &&
    typeof val.original === 'string' &&
    typeof val.included === 'boolean' &&
    (val.customOptions === undefined || isStringArray(val.customOptions)) &&
    typeof val.edited === 'boolean' &&
    typeof val.added === 'boolean'
  );
}

function isValidDraft(val: unknown): val is Draft {
  if (!isRecord(val)) return false;
  return (
    typeof val.title === 'string' &&
    Array.isArray(val.fields) &&
    val.fields.every(isValidDraftField) &&
    Array.isArray(val.checklist) &&
    val.checklist.every(isValidChecklistItem) &&
    Array.isArray(val.questions) &&
    val.questions.every(isValidQuestion) &&
    (val.reserve === undefined || (Array.isArray(val.reserve) && val.reserve.every(isValidQuestion))) &&
    (val.sentScopeId === undefined || (typeof val.sentScopeId === 'string' && /^#[0-9A-F]{4}$/.test(val.sentScopeId))) &&
    (val.sentQuestionIds === undefined || isStringArray(val.sentQuestionIds)) &&
    (val.sentQuestions === undefined || (Array.isArray(val.sentQuestions) && val.sentQuestions.every(
      (q) => isRecord(q) && typeof q.id === 'string' && typeof q.text === 'string' && typeof q.answered === 'boolean',
    ))) &&
    (val.sentOptions === undefined || (isRecord(val.sentOptions) && Object.values(val.sentOptions).every(isStringArray)))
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
  if (!isRecord(val) || typeof val.request !== 'string' || !Array.isArray(val.replies)) return false;
  return val.replies.every(
    (r) =>
      isRecord(r) &&
      typeof r.index === 'number' &&
      Number.isFinite(r.index) &&
      typeof r.text === 'string',
  );
}

function isValidAnsweredQuestion(val: unknown): val is StoredAnsweredQuestion {
  if (!isRecord(val)) return false;
  return (
    typeof val.id === 'string' &&
    typeof val.text === 'string' &&
    (val.decision === null || typeof val.decision === 'string')
  );
}

function isValidAppliedReply(val: unknown): val is StoredAppliedReply {
  if (!isRecord(val)) return false;
  return (
    typeof val.replyIndex === 'number' &&
    isRecord(val.analysis) &&
    typeof val.analysis.text === 'string' &&
    Array.isArray(val.analysis.changes) &&
    Array.isArray(val.analysis.unmatched) &&
    val.analysis.changes.every((c) => isRecord(c) && typeof c.id === 'string' && isRecord(c.before) && isRecord(c.after) && Array.isArray(c.quotes)) &&
    isStringArray(val.acceptedIds) &&
    isRecord(val.choices) &&
    isStringArray(val.changedDecisions) &&
    Array.isArray(val.summaries) &&
    val.summaries.every((s) => isRecord(s) && typeof s.id === 'string' && typeof s.decision === 'string') &&
    (val.answeredQuestions === undefined ||
      (Array.isArray(val.answeredQuestions) && val.answeredQuestions.every(isValidAnsweredQuestion)))
  );
}

/** Backups are user-supplied. Validate the full draft before passing it to the workspace. */
export function isValidStoredSession(val: unknown): val is StoredSession {
  return isRecord(val) && val.v === SCHEMA_VERSION &&
    typeof val.request === 'string' && Boolean(val.request.trim()) &&
    typeof val.savedAt === 'string' && isValidDraft(val.draft) &&
    Array.isArray(val.findingChanges) && val.findingChanges.every(isValidFindingChange) &&
    (val.view === undefined || (typeof val.view === 'string' && STORED_VIEWS.includes(val.view))) &&
    (val.conversation === undefined || (isValidConversation(val.conversation) && val.conversation.request === val.request)) &&
    (val.appliedReplies === undefined || (Array.isArray(val.appliedReplies) && val.appliedReplies.every(isValidAppliedReply))) &&
    (val.replyChangedDecisions === undefined || isStringArray(val.replyChangedDecisions)) &&
    (val.activeLedgerDoc === undefined || (typeof val.activeLedgerDoc === 'string' && /^(request|reply-\d+)$/.test(val.activeLedgerDoc)));
}

export function shouldPersistSession(
  conversation: Conversation | null | undefined,
  draft: Draft | null | undefined,
): boolean {
  if (conversation && conversation.replies.length > 0) return true;
  // Returning from WhatsApp or Gmail may reload a backgrounded mobile tab before
  // the first reply. Keep the exact question order, letters and scope reference.
  if (draft?.sentScopeId && draft.sentQuestionIds?.length && draft.sentOptions) return true;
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
      !isValidDraft(parsed.draft) ||
      !Array.isArray(parsed.findingChanges) ||
      !parsed.findingChanges.every(isValidFindingChange) ||
      typeof parsed.savedAt !== 'string'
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
      parsed.replyChangedDecisions.every((d) => typeof d === 'string')
        ? (parsed.replyChangedDecisions as DecisionKey[])
        : undefined;
    const activeLedgerDoc =
      typeof parsed.activeLedgerDoc === 'string' &&
      (parsed.activeLedgerDoc === 'request' || /^reply-\d+$/.test(parsed.activeLedgerDoc))
        ? (parsed.activeLedgerDoc as SpanDoc)
        : undefined;
    return {
      data: {
        v: SCHEMA_VERSION,
        request: parsed.request,
        draft: parsed.draft,
        findingChanges: parsed.findingChanges,
        savedAt: parsed.savedAt,
        ...(typeof parsed.view === 'string' && STORED_VIEWS.includes(parsed.view) ? { view: parsed.view as StoredView } : {}),
        ...(conversation ? { conversation } : {}),
        ...(appliedReplies ? { appliedReplies } : {}),
        ...(replyChangedDecisions ? { replyChangedDecisions } : {}),
        ...(activeLedgerDoc ? { activeLedgerDoc } : {}),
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
      request: payload.request,
      draft: payload.draft,
      findingChanges: payload.findingChanges,
      savedAt: new Date().toISOString(),
      ...(payload.view ? { view: payload.view } : {}),
      ...(payload.conversation ? { conversation: payload.conversation } : {}),
      ...(payload.appliedReplies ? { appliedReplies: payload.appliedReplies } : {}),
      ...(payload.replyChangedDecisions ? { replyChangedDecisions: payload.replyChangedDecisions } : {}),
      ...(payload.activeLedgerDoc ? { activeLedgerDoc: payload.activeLedgerDoc } : {}),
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
