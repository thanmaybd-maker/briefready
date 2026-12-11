import type { StoredSession } from '../utils/storage';

export const SAVED_BRIEFS_KEY = 'briefready.saved.v1';
export const MAX_SAVED_BRIEFS = 12;

export interface SavedBriefEntry {
  id: string;
  title: string;
  savedAt: string;
  confirmedCount: number;
  openCount: number;
  replyCount: number;
  session: StoredSession;
}

export interface BackupEnvelope {
  format: 'briefready-backup';
  version: 1;
  exportedAt: string;
  entries: SavedBriefEntry[];
}

function getDefaultLocalStorage(): Storage | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    return window.localStorage;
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
    (val.value === null || typeof val.value === 'string')
  );
}

function isValidDraftQuestion(val: unknown): boolean {
  if (!isRecord(val)) return false;
  return (
    typeof val.id === 'string' &&
    typeof val.text === 'string' &&
    typeof val.included === 'boolean'
  );
}

function isValidStoredSession(val: unknown): val is StoredSession {
  if (!isRecord(val)) return false;
  if (val.v !== 1 || typeof val.savedAt !== 'string' || typeof val.request !== 'string' || !val.request.trim()) {
    return false;
  }
  if (
    !isRecord(val.draft) ||
    !Array.isArray(val.draft.fields) ||
    !val.draft.fields.every(isValidDraftField) ||
    !Array.isArray(val.draft.questions) ||
    !val.draft.questions.every(isValidDraftQuestion)
  ) {
    return false;
  }
  if (val.draft.checklist !== undefined) {
    if (
      !Array.isArray(val.draft.checklist) ||
      !val.draft.checklist.every((item) => isRecord(item) && typeof item.id === 'string' && typeof item.text === 'string')
    ) {
      return false;
    }
  }
  if (!Array.isArray(val.findingChanges) || !val.findingChanges.every((fc) => isRecord(fc) && typeof fc.id === 'string')) {
    return false;
  }
  return true;
}

function isValidSavedEntry(val: unknown): val is SavedBriefEntry {
  if (!isRecord(val)) return false;
  return (
    typeof val.id === 'string' &&
    val.id.trim().length > 0 &&
    typeof val.title === 'string' &&
    typeof val.savedAt === 'string' &&
    typeof val.confirmedCount === 'number' &&
    Number.isFinite(val.confirmedCount) &&
    val.confirmedCount >= 0 &&
    typeof val.openCount === 'number' &&
    Number.isFinite(val.openCount) &&
    val.openCount >= 0 &&
    typeof val.replyCount === 'number' &&
    Number.isFinite(val.replyCount) &&
    val.replyCount >= 0 &&
    isValidStoredSession(val.session)
  );
}

function deriveEntryFromSession(session: StoredSession): SavedBriefEntry {
  const confirmedCount = session.draft.fields.filter(
    (f) => f.value !== null && f.value.trim() !== '',
  ).length;
  const openCount = session.draft.questions.filter((q) => q.included && q.text.trim() !== '').length;
  const replyCount = session.appliedReplies?.length ?? 0;
  const title = session.draft.title?.trim() || 'Project brief';
  const savedAt = session.savedAt || new Date().toISOString();
  const slug = Math.abs(
    Array.from(session.request).reduce((acc, ch) => ((acc * 31 + ch.charCodeAt(0)) | 0), 7),
  ).toString(36);

  return {
    id: `sb-${slug}-${savedAt}`,
    title,
    savedAt,
    confirmedCount,
    openCount,
    replyCount,
    session,
  };
}

export function loadSavedBriefs(storage: Storage | undefined = getDefaultLocalStorage()): SavedBriefEntry[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(SAVED_BRIEFS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidSavedEntry).slice(0, MAX_SAVED_BRIEFS);
  } catch {
    return [];
  }
}

function persistSavedBriefs(
  entries: SavedBriefEntry[],
  storage: Storage | undefined = getDefaultLocalStorage(),
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(SAVED_BRIEFS_KEY, JSON.stringify(entries.slice(0, MAX_SAVED_BRIEFS)));
    return true;
  } catch {
    return false;
  }
}

export function upsertSavedBrief(
  session: StoredSession,
  storage: Storage | undefined = getDefaultLocalStorage(),
): { entries: SavedBriefEntry[]; saved: SavedBriefEntry; ok: boolean } {
  const existing = loadSavedBriefs(storage);
  const nextEntry = deriveEntryFromSession(session);
  const filtered = existing.filter((e) => e.session.request !== session.request);
  const entries = [nextEntry, ...filtered].slice(0, MAX_SAVED_BRIEFS);
  const ok = persistSavedBriefs(entries, storage);
  return { entries, saved: nextEntry, ok };
}

export function mergeSavedBriefs(
  imported: SavedBriefEntry[],
  storage: Storage | undefined = getDefaultLocalStorage(),
): { entries: SavedBriefEntry[]; addedCount: number; ok: boolean } {
  const existing = loadSavedBriefs(storage);
  const byRequest = new Map<string, SavedBriefEntry>();
  for (const item of imported) {
    if (isValidSavedEntry(item)) {
      byRequest.set(item.session.request, item);
    }
  }
  const newCount = Array.from(byRequest.keys()).filter(
    (req) => !existing.some((e) => e.session.request === req),
  ).length;
  for (const item of existing) {
    if (!byRequest.has(item.session.request)) {
      byRequest.set(item.session.request, item);
    }
  }
  const merged = Array.from(byRequest.values())
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
    .slice(0, MAX_SAVED_BRIEFS);
  const ok = persistSavedBriefs(merged, storage);
  return { entries: merged, addedCount: newCount, ok };
}

export function deleteSavedBrief(
  id: string,
  storage: Storage | undefined = getDefaultLocalStorage(),
): SavedBriefEntry[] {
  const existing = loadSavedBriefs(storage);
  const next = existing.filter((e) => e.id !== id);
  persistSavedBriefs(next, storage);
  return next;
}

export function serializeBackup(entries: SavedBriefEntry[]): string {
  const envelope: BackupEnvelope = {
    format: 'briefready-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    entries,
  };
  return JSON.stringify(envelope, null, 2);
}

export function parseBackupJson(
  raw: string,
): { ok: true; entries: SavedBriefEntry[] } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'Could not read that file as JSON.' };
  }

  if (isRecord(parsed) && parsed.format === 'briefready-backup' && Array.isArray(parsed.entries)) {
    if (parsed.entries.length === 0) {
      return { ok: false, error: 'That backup file contains no saved briefs.' };
    }
    const valid = parsed.entries.filter(isValidSavedEntry);
    if (valid.length === 0) {
      return { ok: false, error: 'No valid saved briefs found in that backup file.' };
    }
    return { ok: true, entries: valid };
  }

  if (isValidSavedEntry(parsed)) {
    return { ok: true, entries: [parsed] };
  }

  if (isValidStoredSession(parsed)) {
    return { ok: true, entries: [deriveEntryFromSession(parsed)] };
  }

  return { ok: false, error: 'That file is not a valid BriefReady backup.' };
}
