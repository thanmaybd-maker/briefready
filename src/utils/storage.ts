import type { Draft } from '../engine';

export const STORAGE_KEY = 'briefready:v1';
export const SCHEMA_VERSION = 1;

export interface FindingChange {
  id: string;
  userConfirmed?: boolean;
  dismissed?: boolean;
}

export interface StoredSession {
  v: 1;
  request: string;
  draft: Draft;
  findingChanges: FindingChange[];
  savedAt: string;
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

function isValidDraft(val: unknown): val is Draft {
  if (!isRecord(val)) return false;
  return (
    typeof val.title === 'string' &&
    Array.isArray(val.fields) &&
    Array.isArray(val.checklist) &&
    Array.isArray(val.questions)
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
