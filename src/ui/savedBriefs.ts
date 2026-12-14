import {
  analyze,
  applyFindingChanges,
  applyReply,
  createDraft,
  settledLaunchCount,
  type Conversation,
  type Draft,
  type DraftChecklistItem,
  type DraftField,
  type DraftQuestion,
  type Review,
} from '../engine';
import { isValidStoredSession, type StoredSession } from '../utils/storage';

export const SAVED_BRIEFS_KEY = 'briefready.saved.v1';
export const MAX_SAVED_BRIEFS = 12;
export const MAX_BACKUP_BYTES = 16 * 1024 * 1024;

export function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

export interface SavedBriefEntry {
  id: string;
  revision?: number;
  title: string;
  savedAt: string;
  confirmedCount: number;
  openCount: number;
  replyCount: number;
  session: StoredSession;
}

export interface SavedFieldConflict {
  key: string;
  label: string;
  savedValue: string;
  localValue: string;
}

export interface UpsertSavedBriefOptions {
  baseSession?: StoredSession;
  baseRevision?: number;
  replaceId?: string;
  conflictStrategy?: 'merge' | 'copy' | 'overwrite';
}

export interface UpsertSavedBriefResult {
  entries: SavedBriefEntry[];
  saved: SavedBriefEntry;
  ok: boolean;
  reason?: 'storage' | 'capacity' | 'conflict';
  merged?: boolean;
  mergedSession?: StoredSession;
  conflictingFields?: SavedFieldConflict[];
  existingEntry?: SavedBriefEntry;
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
    (val.revision === undefined || (typeof val.revision === 'number' && Number.isInteger(val.revision) && val.revision >= 1)) &&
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

export function savedEntryIdentity(session: StoredSession): string {
  return session.projectId ? `id:${session.projectId}` : `req:${session.request}`;
}
const entryIdentity = savedEntryIdentity;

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

function deriveEntryFromSession(session: StoredSession, review?: Review, revision = 1): SavedBriefEntry {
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
    revision,
    title,
    savedAt,
    confirmedCount,
    openCount,
    replyCount,
    session,
  };
}

function fieldSig(f: DraftField | undefined): string {
  if (!f) return '';
  return JSON.stringify([
    f.value ?? '',
    Boolean(f.edited),
    f.original ?? '',
    f.customWording ?? '',
    Boolean(f.answeredInReview),
    Boolean(f.decidedByAi),
    f.decidedBy ?? '',
    f.reviewAnswer ?? '',
    f.clientAnswer ?? null,
  ]);
}

function mergeKeyedList<T extends { id: string }>(base: T[], stored: T[], local: T[]): T[] {
  const baseById = new Map(base.map((x) => [x.id, x]));
  const storedById = new Map(stored.map((x) => [x.id, x]));
  const localById = new Map(local.map((x) => [x.id, x]));
  const orderedIds: string[] = [];
  const pushId = (id: string) => {
    if (!orderedIds.includes(id)) orderedIds.push(id);
  };
  for (const x of stored) pushId(x.id);
  for (const x of local) pushId(x.id);
  const out: T[] = [];
  for (const id of orderedIds) {
    const b = baseById.get(id);
    const s = storedById.get(id);
    const l = localById.get(id);
    const sb = b ? JSON.stringify(b) : null;
    const ss = s ? JSON.stringify(s) : null;
    const sl = l ? JSON.stringify(l) : null;
    if (b) {
      if (sl !== sb && ss === sb) {
        if (l) out.push(l);
      } else if (ss !== sb && sl === sb) {
        if (s) out.push(s);
      } else if (l) {
        out.push(l);
      } else if (s) {
        out.push(s);
      }
    } else if (l && s) {
      out.push(ss === sl ? l : l);
    } else if (l ?? s) {
      out.push((l ?? s)!);
    }
  }
  return out;
}

function mergeSessionsThreeWay(
  base: StoredSession,
  stored: StoredSession,
  local: StoredSession,
): { merged: StoredSession; conflicts: SavedFieldConflict[] } {
  const conflicts: SavedFieldConflict[] = [];
  const mergedFields: DraftField[] = [];
  const allKeys = [...new Set([
    ...stored.draft.fields.map((f) => f.key),
    ...local.draft.fields.map((f) => f.key),
  ])];

  for (const key of allKeys) {
    const bf = base.draft.fields.find((f) => f.key === key);
    const sf = stored.draft.fields.find((f) => f.key === key);
    const lf = local.draft.fields.find((f) => f.key === key);
    const bSig = fieldSig(bf);
    const sSig = fieldSig(sf);
    const lSig = fieldSig(lf);
    if (lSig !== bSig && sSig === bSig) {
      if (lf) mergedFields.push(lf);
    } else if (sSig !== bSig && lSig === bSig) {
      if (sf) mergedFields.push(sf);
    } else if (sSig === lSig) {
      if (lf ?? sf) mergedFields.push((lf ?? sf)!);
    } else {
      conflicts.push({
        key,
        label: sf?.title ?? lf?.title ?? key,
        savedValue: sf?.value ?? '',
        localValue: lf?.value ?? '',
      });
      if (lf ?? sf) mergedFields.push((lf ?? sf)!);
    }
  }

  let title = local.draft.title;
  if (stored.draft.title !== base.draft.title && local.draft.title === base.draft.title) {
    title = stored.draft.title;
  } else if (stored.draft.title !== base.draft.title && local.draft.title !== base.draft.title && stored.draft.title !== local.draft.title) {
    conflicts.push({
      key: 'title',
      label: 'Project title',
      savedValue: stored.draft.title,
      localValue: local.draft.title,
    });
  }

  const checklist = mergeKeyedList<DraftChecklistItem>(base.draft.checklist, stored.draft.checklist, local.draft.checklist);
  const questions = mergeKeyedList<DraftQuestion>(base.draft.questions, stored.draft.questions, local.draft.questions);

  const mergedQa: NonNullable<Draft['questionAnswers']> = { ...(stored.draft.questionAnswers ?? {}) };
  const baseQa = base.draft.questionAnswers ?? {};
  const localQa = local.draft.questionAnswers ?? {};
  const storedQa = stored.draft.questionAnswers ?? {};
  for (const qId of new Set([...Object.keys(localQa), ...Object.keys(storedQa)])) {
    const bVal = JSON.stringify(baseQa[qId] ?? null);
    const sVal = JSON.stringify(storedQa[qId] ?? null);
    const lVal = JSON.stringify(localQa[qId] ?? null);
    if (lVal !== bVal && sVal === bVal) {
      if (localQa[qId]) mergedQa[qId] = localQa[qId]!;
      else delete mergedQa[qId];
    } else if (sVal !== bVal && lVal === bVal) {
      if (storedQa[qId]) mergedQa[qId] = storedQa[qId]!;
      else delete mergedQa[qId];
    } else if (sVal !== lVal && localQa[qId] && storedQa[qId]) {
      conflicts.push({
        key: `qa:${qId}`,
        label: localQa[qId]!.text,
        savedValue: storedQa[qId]!.answer,
        localValue: localQa[qId]!.answer,
      });
    }
  }

  const removedChecklist = (() => {
    const baseR = base.draft.removedChecklist ?? [];
    const storedR = stored.draft.removedChecklist ?? [];
    const localR = local.draft.removedChecklist ?? [];
    const byId = new Map<string, (typeof localR)[number]>();
    for (const r of [...storedR, ...localR]) byId.set(r.id, r);
    const baseIds = new Set(baseR.map((r) => r.id));
    for (const id of baseIds) {
      const inStored = storedR.some((r) => r.id === id);
      const inLocal = localR.some((r) => r.id === id);
      if (!inStored || !inLocal) byId.delete(id);
    }
    return [...byId.values()];
  })();

  const localReplies = local.conversation?.replies ?? [];
  const storedReplies = stored.conversation?.replies ?? [];
  const repliesByIdx = new Map(storedReplies.map((r) => [r.index, r]));
  for (const r of localReplies) repliesByIdx.set(r.index, r);
  const mergedReplies = [...repliesByIdx.values()].sort((a, b) => a.index - b.index);

  const localChanged = JSON.stringify(local.draft.fields) !== JSON.stringify(base.draft.fields);
  const storedChanged = JSON.stringify(stored.draft.fields) !== JSON.stringify(base.draft.fields);
  const finishedAgreement = localChanged && storedChanged ? undefined : local.draft.finishedAgreement ?? stored.draft.finishedAgreement;

  const mergedDraft: Draft = {
    ...local.draft,
    title,
    fields: mergedFields,
    checklist,
    questions,
    ...(Object.keys(mergedQa).length > 0 ? { questionAnswers: mergedQa } : {}),
    ...(removedChecklist.length > 0 ? { removedChecklist } : {}),
    finishedAgreement,
  };

  const merged: StoredSession = {
    ...local,
    savedAt: new Date().toISOString(),
    draft: mergedDraft,
    findingChanges: mergeKeyedList(base.findingChanges, stored.findingChanges, local.findingChanges),
    conversation: {
      request: local.request,
      replies: mergedReplies,
    },
    appliedReplies: stored.appliedReplies && stored.appliedReplies.length >= (local.appliedReplies?.length ?? 0)
      ? stored.appliedReplies
      : local.appliedReplies,
    replyChangedDecisions: [...new Set([
      ...(stored.replyChangedDecisions ?? []),
      ...(local.replyChangedDecisions ?? []),
    ])],
  };
  return { merged, conflicts };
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
  options?: UpsertSavedBriefOptions,
): UpsertSavedBriefResult {
  const existing = readSavedBriefs(storage);
  const nextEntry = deriveEntryFromSession(session, review);
  if (!existing) return { entries: [], saved: nextEntry, ok: false, reason: 'storage' };

  const identity = entryIdentity(session);
  const strategy = options?.conflictStrategy ?? 'merge';
  const existingEntry = existing.find((e) => entryIdentity(e.session) === identity);

  if (existingEntry && strategy === 'copy') {
    const copyId = `${session.projectId ?? 'copy'}-copy-${Date.now().toString(36)}`;
    const copySession: StoredSession = { ...session, projectId: copyId, savedAt: new Date().toISOString() };
    return upsertSavedBrief(copySession, storage, review, { replaceId: options?.replaceId });
  }

  // R04: Adding a new project at capacity never evicts the oldest entry silently.
  if (!existingEntry && existing.length >= MAX_SAVED_BRIEFS) {
    if (options?.replaceId) {
      const kept = existing.filter((e) => e.id !== options.replaceId);
      if (kept.length === existing.length) {
        return { entries: existing, saved: nextEntry, ok: false, reason: 'capacity' };
      }
      const nextEntries = [nextEntry, ...kept];
      const ok = persistSavedBriefs(nextEntries, storage);
      return { entries: ok ? nextEntries : existing, saved: nextEntry, ok, ...(!ok ? { reason: 'storage' as const } : {}) };
    }
    return { entries: existing, saved: nextEntry, ok: false, reason: 'capacity' };
  }

  // R03: Detect and 3-way merge concurrent multi-tab edits against the base snapshot.
  const currentRev = existingEntry?.revision ?? 1;
  const staleAgainstBase = Boolean(
    existingEntry &&
      strategy === 'merge' &&
      ((options?.baseRevision !== undefined && options.baseRevision !== currentRev) ||
        (options?.baseSession && options.baseSession.savedAt !== existingEntry.session.savedAt)),
  );
  if (existingEntry && staleAgainstBase && options?.baseSession) {
    const { merged, conflicts } = mergeSessionsThreeWay(options.baseSession, existingEntry.session, session);
    if (conflicts.length > 0) {
      return {
        entries: existing,
        saved: nextEntry,
        ok: false,
        reason: 'conflict',
        conflictingFields: conflicts,
        existingEntry,
      };
    }
    const mergedEntry = deriveEntryFromSession(merged, deriveReviewForSession(merged), currentRev + 1);
    const filtered = existing.filter((e) => entryIdentity(e.session) !== identity);
    const nextEntries = [mergedEntry, ...filtered].slice(0, MAX_SAVED_BRIEFS);
    const ok = persistSavedBriefs(nextEntries, storage);
    return {
      entries: ok ? nextEntries : existing,
      saved: mergedEntry,
      ok,
      merged: ok,
      ...(ok ? { mergedSession: merged } : { reason: 'storage' as const }),
    };
  }

  const nextRev = existingEntry ? currentRev + 1 : 1;
  const committedEntry = deriveEntryFromSession(session, review, nextRev);
  const filtered = existing.filter((e) => entryIdentity(e.session) !== identity);
  const entries = [committedEntry, ...filtered].slice(0, MAX_SAVED_BRIEFS);
  const ok = persistSavedBriefs(entries, storage);
  return { entries: ok ? entries : existing, saved: committedEntry, ok, ...(!ok ? { reason: 'storage' as const } : {}) };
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
