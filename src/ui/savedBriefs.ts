import { isValidStoredSession, type StoredSession } from '../utils/storage';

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

function isValidSavedEntry(val: unknown): val is SavedBriefEntry {
  if (!isRecord(val)) return false;
  return (
    typeof val.id === 'string' &&
    val.id.trim().length > 0 &&
    typeof val.title === 'string' &&
    typeof val.savedAt === 'string' &&
    Number.isFinite(Date.parse(val.savedAt)) &&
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

function entryIdentity(session: StoredSession): string {
  return session.projectId ? `id:${session.projectId}` : `req:${session.request}`;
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
  const id = session.projectId ? `sb-${session.projectId}` : `sb-${slug}-${savedAt}`;

  return {
    id,
    title,
    savedAt,
    confirmedCount,
    openCount,
    replyCount,
    session,
  };
}

function readSavedBriefs(storage: Storage | undefined): SavedBriefEntry[] | null {
  if (!storage) return null;
  let raw: string | null;
  try {
    raw = storage.getItem(SAVED_BRIEFS_KEY);
  } catch {
    // A blocked read must never turn a subsequent save into a replacement of the entire library.
    return null;
  }
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isValidSavedEntry).slice(0, MAX_SAVED_BRIEFS) : [];
  } catch {
    return [];
  }
}

export function loadSavedBriefs(storage: Storage | undefined = getDefaultLocalStorage()): SavedBriefEntry[] {
  return readSavedBriefs(storage) ?? [];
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
  const existing = readSavedBriefs(storage);
  const nextEntry = deriveEntryFromSession(session);
  if (!existing) return { entries: [], saved: nextEntry, ok: false };
  const identity = entryIdentity(session);
  const filtered = existing.filter((e) => entryIdentity(e.session) !== identity);
  const entries = [nextEntry, ...filtered].slice(0, MAX_SAVED_BRIEFS);
  const ok = persistSavedBriefs(entries, storage);
  return { entries: ok ? entries : existing, saved: nextEntry, ok };
}

export function mergeSavedBriefs(
  imported: SavedBriefEntry[],
  storage: Storage | undefined = getDefaultLocalStorage(),
): { entries: SavedBriefEntry[]; addedCount: number; updatedCount: number; ok: boolean } {
  const existing = readSavedBriefs(storage);
  const failed = { entries: existing ?? [], addedCount: 0, updatedCount: 0, ok: false };
  if (!existing) return failed;
  const previous = new Map(existing.map((entry) => [entryIdentity(entry.session), entry]));
  const byIdentity = new Map(previous);
  for (const item of imported) {
    if (!isValidSavedEntry(item)) continue;
    const identity = entryIdentity(item.session);
    const local = byIdentity.get(identity);
    if (!local || Date.parse(item.savedAt) > Date.parse(local.savedAt)) {
      byIdentity.set(identity, item);
    }
  }
  const merged = Array.from(byIdentity.values())
    .sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt))
    .slice(0, MAX_SAVED_BRIEFS);
  if (!persistSavedBriefs(merged, storage)) return failed;
  let addedCount = 0;
  let updatedCount = 0;
  for (const entry of merged) {
    const old = previous.get(entryIdentity(entry.session));
    if (!old) addedCount++;
    else if (entry !== old) updatedCount++;
  }
  return { entries: merged, addedCount, updatedCount, ok: true };
}

export function deleteSavedBrief(
  id: string,
  storage: Storage | undefined = getDefaultLocalStorage(),
): SavedBriefEntry[] | null {
  const existing = loadSavedBriefs(storage);
  const next = existing.filter((e) => e.id !== id);
  if (next.length === existing.length) return null;
  return persistSavedBriefs(next, storage) ? next : null;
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

  if (isRecord(parsed) && parsed.format === 'briefready-backup' && parsed.version === 1 && Array.isArray(parsed.entries)) {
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
