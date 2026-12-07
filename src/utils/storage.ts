import type { Draft } from '../engine';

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

export interface StoredSession {
  v: 1;
  request: string;
  draft: Draft;
  findingChanges: FindingChange[];
  savedAt: string;
  view?: StoredView;
}

export interface LoadResult {
  data: StoredSession | null;
  ok: boolean;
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

function isValidDraftField(val: unknown): boolean {
  if (!isRecord(val)) return false;
  return (
    typeof val.key === 'string' &&
    typeof val.title === 'string' &&
    (val.value === null || typeof val.value === 'string') &&
    (val.original === null || typeof val.original === 'string') &&
    typeof val.edited === 'boolean'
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
    val.questions.every(isValidQuestion)
  );
}

function isValidFindingChange(val: unknown): val is FindingChange {
  if (!isRecord(val)) return false;
  if (typeof val.id !== 'string' || !val.id) return false;
  if (val.userConfirmed !== undefined && typeof val.userConfirmed !== 'boolean') return false;
  if (val.dismissed !== undefined && typeof val.dismissed !== 'boolean') return false;
  return true;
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
    if (
      typeof parsed.request !== 'string' ||
      !isValidDraft(parsed.draft) ||
      !Array.isArray(parsed.findingChanges) ||
      !parsed.findingChanges.every(isValidFindingChange) ||
      typeof parsed.savedAt !== 'string'
    ) {
      return { data: null, ok: true };
    }
    return {
      data: {
        v: SCHEMA_VERSION,
        request: parsed.request,
        draft: parsed.draft,
        findingChanges: parsed.findingChanges,
        savedAt: parsed.savedAt,
        ...(typeof parsed.view === 'string' && STORED_VIEWS.includes(parsed.view) ? { view: parsed.view as StoredView } : {}),
      },
      ok: true,
    };
  } catch {
    return { data: null, ok: false };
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
