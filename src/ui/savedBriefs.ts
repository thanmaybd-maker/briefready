import { analyze, applyFindingChanges, applyReply, createDraft, settledLaunchCount, type Conversation, type Review } from '../engine';
import { isValidStoredSession, type StoredSession } from '../utils/storage';

export const SAVED_BRIEFS_KEY = 'briefready.saved.v1';
export const MAX_SAVED_BRIEFS = 12;
export const MAX_BACKUP_BYTES = 16 * 1024 * 1024;

export function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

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

function deriveReviewForSession(session: StoredSession): Review | undefined {
  try {
    const base = analyze(session.request);
    const rulesOnly = session.findingChanges.filter((c) => !c.id.startsWith('ai-'));
    let rev = rulesOnly.length > 0 ? applyFindingChanges(base, rulesOnly) : base;
    if (session.appliedReplies?.length) {
      let conv: Conversation = { request: session.request, replies: [] };
      let replayDraft = createDraft(rev);
      for (const entry of session.appliedReplies) {
        const scopedDraft = {
          ...replayDraft,
          sentScopeId: entry.analysis.scopeConfirmation ?? entry.analysis.scopeId ?? session.draft.sentScopeId,
          sentQuestionIds: session.draft.sentQuestionIds,
          sentOptions: session.draft.sentOptions,
          previousSends: session.draft.previousSends,
        };
        const effectiveAccepted = entry.acceptedIds.filter((id) => {
          const ch = entry.analysis.changes.find((c) => c.id === id);
          if (ch && ch.touchesEditedField && (entry.choices[id] ?? 'keep-mine') === 'keep-mine') return false;
          return true;
        });
        const out = applyReply(conv, rev, scopedDraft, entry.analysis, effectiveAccepted, entry.choices);
        conv = out.conversation;
        rev = out.review;
        replayDraft = out.draft;
      }
      if (rulesOnly.length > 0) rev = applyFindingChanges(rev, rulesOnly);
    }
    return rev;
  } catch {
    return undefined;
  }
}

function deriveEntryFromSession(session: StoredSession, review?: Review): SavedBriefEntry {
  const effectiveReview = review ?? deriveReviewForSession(session);
  const confirmedCount = settledLaunchCount(session.draft, effectiveReview);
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
  review?: Review,
): { entries: SavedBriefEntry[]; saved: SavedBriefEntry; ok: boolean } {
  const existing = readSavedBriefs(storage);
  const nextEntry = deriveEntryFromSession(session, review);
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
): { entries: SavedBriefEntry[]; addedCount: number; updatedCount: number; skippedCount: number; ok: boolean } {
  const existing = readSavedBriefs(storage);
  const failed = { entries: existing ?? [], addedCount: 0, updatedCount: 0, skippedCount: 0, ok: false };
  if (!existing) return failed;
  const previous = new Map(existing.map((entry) => [entryIdentity(entry.session), entry]));
  const byIdentity = new Map(previous);
  let validImported = 0;
  for (const item of imported) {
    if (!isValidSavedEntry(item)) continue;
    validImported++;
    const identity = entryIdentity(item.session);
    const local = byIdentity.get(identity);
    if (!local || Date.parse(item.savedAt) > Date.parse(local.savedAt)) {
      byIdentity.set(identity, item);
    }
  }
  const mergedAll = Array.from(byIdentity.values())
    .sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt));
  const merged = mergedAll.slice(0, MAX_SAVED_BRIEFS);
  if (!persistSavedBriefs(merged, storage)) return failed;
  let addedCount = 0;
  let updatedCount = 0;
  for (const entry of merged) {
    const old = previous.get(entryIdentity(entry.session));
    if (!old) addedCount++;
    else if (entry !== old) updatedCount++;
  }
  const skippedCount = Math.max(0, validImported - addedCount - updatedCount);
  return { entries: merged, addedCount, updatedCount, skippedCount, ok: true };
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
  return JSON.stringify(envelope);
}

export function parseBackupJson(
  raw: string,
): { ok: true; entries: SavedBriefEntry[]; invalidCount: number } | { ok: false; error: string } {
  if (utf8ByteLength(raw) > MAX_BACKUP_BYTES) {
    return { ok: false, error: 'Backup file exceeds the 16 MB limit.' };
  }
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
    return { ok: true, entries: valid, invalidCount: parsed.entries.length - valid.length };
  }

  if (isValidSavedEntry(parsed)) {
    return { ok: true, entries: [parsed], invalidCount: 0 };
  }

  if (isValidStoredSession(parsed)) {
    return { ok: true, entries: [deriveEntryFromSession(parsed)], invalidCount: 0 };
  }

  return { ok: false, error: 'That file is not a valid BriefReady backup.' };
}
