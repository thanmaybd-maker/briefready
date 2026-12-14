import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  MAX_BACKUP_BYTES,
  MAX_SAVED_BRIEFS,
  parseBackupJson,
  serializeBackup,
  utf8ByteLength,
  type SavedBriefEntry,
  type SavedFieldConflict,
  type UpsertSavedBriefOptions,
  type UpsertSavedBriefResult,
} from './savedBriefs';

export interface SavedDrawerPendingEditPrompt {
  label: string;
  actionLabel: string;
  onSaveAndContinue: () => void;
  onDiscardAndContinue: () => void;
  onReturnToEditing: () => void;
}

async function readFileAsText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('Could not read file.'));
    reader.readAsText(file);
  });
}

interface SavedBriefsDrawerProps {
  open: boolean;
  entries: SavedBriefEntry[];
  canSaveCurrent: boolean;
  pendingEditPrompt?: SavedDrawerPendingEditPrompt | null;
  externalSaveEvent?: { seq: number; result: UpsertSavedBriefResult } | null;
  onSaveCurrent: (options?: UpsertSavedBriefOptions) => UpsertSavedBriefResult | boolean | void;
  onLoadEntry: (entry: SavedBriefEntry) => void;
  onDeleteEntry: (id: string) => boolean | void;
  onImportEntries: (entries: SavedBriefEntry[]) => boolean | { ok: boolean; addedCount?: number; updatedCount?: number; skippedCount?: number } | void;
  onClose: () => void;
}

function downloadBackupJson(filename: string, content: string): boolean {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return false;
  }
  try {
    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    return true;
  } catch {
    return false;
  }
}

function formatShortTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function requestSnippet(req: string, max = 96): string {
  const clean = req.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function entryAccessibleLabel(entry: SavedBriefEntry): string {
  const snip = requestSnippet(entry.session.request, 48);
  return snip ? `${entry.title} — ${snip}` : entry.title;
}

export function SavedBriefsDrawer({
  open,
  entries,
  canSaveCurrent,
  pendingEditPrompt = null,
  externalSaveEvent = null,
  onSaveCurrent,
  onLoadEntry,
  onDeleteEntry,
  onImportEntries,
  onClose,
}: SavedBriefsDrawerProps) {
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastDeleted, setLastDeleted] = useState<SavedBriefEntry | null>(null);
  const [capacityBlocked, setCapacityBlocked] = useState(false);
  const [conflictState, setConflictState] = useState<{
    fields: SavedFieldConflict[];
    existing: SavedBriefEntry;
  } | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const importRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setStatusMessage(null);
    setErrorMessage(null);
    setLastDeleted(null);
    setCapacityBlocked(false);
    setConflictState(null);
    headingRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const applySaveResult = (saved: UpsertSavedBriefResult | boolean | void) => {
    setErrorMessage(null);
    if (saved === false) {
      setStatusMessage(null);
      setCapacityBlocked(false);
      setConflictState(null);
      setErrorMessage('Could not save to browser storage (storage may be full or blocked).');
      return;
    }
    if (typeof saved === 'object' && saved !== null) {
      if (!saved.ok) {
        setStatusMessage(null);
        if (saved.reason === 'capacity') {
          setConflictState(null);
          setCapacityBlocked(true);
          return;
        }
        if (saved.reason === 'conflict' && saved.existingEntry) {
          setCapacityBlocked(false);
          setConflictState({ fields: saved.conflictingFields ?? [], existing: saved.existingEntry });
          return;
        }
        if (saved.reason === 'storage') {
          setCapacityBlocked(false);
          setConflictState(null);
          setErrorMessage('Could not save to browser storage (storage may be full or blocked).');
        }
        return;
      }
      setCapacityBlocked(false);
      setConflictState(null);
      setLastDeleted(null);
      setStatusMessage(
        saved.merged
          ? 'Merged changes from another tab and saved.'
          : 'Saved current brief to this browser.',
      );
      return;
    }
    setCapacityBlocked(false);
    setConflictState(null);
    setLastDeleted(null);
    setStatusMessage('Saved current brief to this browser.');
  };

  useEffect(() => {
    if (!open || !externalSaveEvent) return;
    applySaveResult(externalSaveEvent.result);
  }, [open, externalSaveEvent]);

  if (!open) return null;

  const handleSave = () => {
    applySaveResult(onSaveCurrent());
  };

  const handleExport = () => {
    setErrorMessage(null);
    const content = serializeBackup(entries);
    if (utf8ByteLength(content) > MAX_BACKUP_BYTES) {
      setStatusMessage(null);
      setErrorMessage('Backup exceeds the 16 MB export limit.');
      return;
    }
    if (downloadBackupJson('briefready-saved-briefs.json', content)) {
      setStatusMessage(`Exported ${entries.length} brief${entries.length === 1 ? '' : 's'} as JSON.`);
    } else {
      setStatusMessage(null);
      setErrorMessage('Could not start the JSON download in this browser.');
    }
  };

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setStatusMessage(null);
    setErrorMessage(null);
    if (file.size > MAX_BACKUP_BYTES) {
      setErrorMessage('Backup file is larger than 16 MB.');
      return;
    }
    let raw: string;
    try {
      raw = (await readFileAsText(file)).replace(/^\uFEFF/, '');
    } catch {
      setErrorMessage('Could not read that backup file.');
      return;
    }
    const result = parseBackupJson(raw);
    if (!result.ok) {
      setErrorMessage(result.error);
      return;
    }
    const importedResult = onImportEntries(result.entries);
    const storageFailed =
      importedResult === false ||
      (typeof importedResult === 'object' && importedResult !== null && !importedResult.ok);
    if (storageFailed) {
      setErrorMessage('Could not import the backup. Browser storage may be full or blocked.');
      return;
    }
    const added = typeof importedResult === 'object' && importedResult?.addedCount !== undefined
      ? importedResult.addedCount
      : result.entries.length;
    const updated = typeof importedResult === 'object' && importedResult?.updatedCount !== undefined
      ? importedResult.updatedCount
      : 0;
    const skipped = (typeof importedResult === 'object' && importedResult?.skippedCount !== undefined
      ? importedResult.skippedCount
      : 0);
    const invalid = result.invalidCount;
    const applied = added + updated;
    const notes: string[] = [];
    if (skipped > 0) notes.push(`${skipped} skipped`);
    if (invalid > 0) notes.push(`${invalid} invalid ignored`);
    if (entries.length + added > MAX_SAVED_BRIEFS) {
      notes.push(`capped at ${MAX_SAVED_BRIEFS} most recent`);
    }
    const suffix = notes.length > 0 ? ` (${notes.join(', ')})` : '';
    setStatusMessage(applied === 0
      ? `No new or newer briefs were added${suffix}.`
      : `Imported ${applied} brief${applied === 1 ? '' : 's'}${suffix}.`);
  };

  return (
    <section
      className="saved-briefs pane-sheet"
      role="dialog"
      aria-modal="false"
      aria-labelledby="saved-briefs-heading"
    >
      <header className="saved-briefs__head">
        <div>
          <h2 id="saved-briefs-heading" ref={headingRef} tabIndex={-1} className="saved-briefs__title">
            Saved briefs (local)
          </h2>
          <p className="saved-briefs__sub">
            Stored only in this browser. Nothing is uploaded.
          </p>
        </div>
        <button type="button" className="btn btn--quiet" onClick={onClose}>
          Close
        </button>
      </header>

      <div className="saved-briefs__actions">
        <button
          type="button"
          className={canSaveCurrent ? 'btn btn--primary' : 'btn btn--secondary'}
          disabled={!canSaveCurrent}
          onClick={handleSave}
        >
          Save current brief
        </button>
        <button
          type="button"
          className="btn btn--secondary"
          disabled={entries.length === 0}
          onClick={handleExport}
        >
          Export backup (.json)
        </button>
        <button
          type="button"
          className="btn btn--quiet"
          onClick={() => importRef.current?.click()}
        >
          Import backup (.json)
        </button>
        <input
          ref={importRef}
          type="file"
          accept=".json,application/json"
          className="visually-hidden"
          aria-label="Import saved briefs JSON"
          onChange={(e) => {
            void handleImportFile(e);
          }}
        />
      </div>

      {statusMessage ? (
        <div className="saved-briefs__status" role="status">
          <span>{statusMessage}</span>
          {lastDeleted ? (
            <button
              type="button"
              className="btn btn--link btn--small"
              onClick={() => {
                const restore = lastDeleted;
                const imported = onImportEntries([restore]);
                const failed =
                  imported === false ||
                  (typeof imported === 'object' && imported !== null && !imported.ok);
                if (failed) {
                  setStatusMessage(null);
                  setErrorMessage('Could not restore the deleted brief. Check browser storage.');
                  return;
                }
                setLastDeleted(null);
                setErrorMessage(null);
                setStatusMessage(`Restored ${restore.title}.`);
              }}
            >
              Undo delete
            </button>
          ) : null}
        </div>
      ) : null}
      {errorMessage ? (
        <p className="field-helper field-helper--error" role="alert">
          {errorMessage}
        </p>
      ) : null}
      {pendingEditPrompt ? (
        <div className="unsaved-edit-guard" role="alertdialog" aria-labelledby="drawer-unsaved-heading">
          <p id="drawer-unsaved-heading" className="unsaved-edit-guard__text">
            You have an unsaved edit in <strong>{pendingEditPrompt.label}</strong> before you {pendingEditPrompt.actionLabel}.
          </p>
          <div className="unsaved-edit-guard__actions">
            <button type="button" className="btn btn--primary btn--small" onClick={pendingEditPrompt.onSaveAndContinue}>
              Save changes &amp; continue
            </button>
            <button type="button" className="btn btn--secondary btn--small" onClick={pendingEditPrompt.onDiscardAndContinue}>
              Discard edit &amp; continue
            </button>
            <button type="button" className="btn btn--quiet btn--small" onClick={pendingEditPrompt.onReturnToEditing}>
              Return to editing
            </button>
          </div>
        </div>
      ) : null}
      {capacityBlocked ? (
        <div className="saved-briefs__notice" role="alert">
          <p className="saved-briefs__notice-text">
            All {MAX_SAVED_BRIEFS} local slots are full. No existing brief was removed. Export a backup, choose a saved brief below to replace, or cancel.
          </p>
          <div className="saved-briefs__notice-actions">
            <button type="button" className="btn btn--secondary btn--small" onClick={handleExport}>
              Export backup (.json)
            </button>
            <button type="button" className="btn btn--quiet btn--small" onClick={() => setCapacityBlocked(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}
      {conflictState ? (
        <div className="saved-briefs__conflict" role="alert">
          <p className="saved-briefs__conflict-title">
            Another tab saved changes to this brief. Choose how to resolve conflicting fields:
          </p>
          <ul className="saved-briefs__conflict-list">
            {conflictState.fields.map((c) => (
              <li key={c.key}>
                <strong>{c.label}:</strong> Saved &ldquo;{c.savedValue || 'empty'}&rdquo; vs This tab &ldquo;{c.localValue || 'empty'}&rdquo;
              </li>
            ))}
          </ul>
          <div className="saved-briefs__notice-actions">
            <button
              type="button"
              className="btn btn--primary btn--small"
              onClick={() => applySaveResult(onSaveCurrent({ conflictStrategy: 'copy' }))}
            >
              Save as separate copy
            </button>
            <button
              type="button"
              className="btn btn--secondary btn--small"
              onClick={() => applySaveResult(onSaveCurrent({ conflictStrategy: 'overwrite' }))}
            >
              Keep my version
            </button>
            <button
              type="button"
              className="btn btn--quiet btn--small"
              onClick={() => {
                const target = conflictState.existing;
                setConflictState(null);
                onLoadEntry(target);
              }}
            >
              Open saved version
            </button>
          </div>
        </div>
      ) : null}

      {entries.length === 0 ? (
        <p className="saved-briefs__empty">
          No saved briefs yet. Review a client request and click &ldquo;Save current brief&rdquo; to keep multiple clients ready to switch.
        </p>
      ) : (
        <ul className="saved-briefs__list">
          {entries.map((entry) => (
            <li key={entry.id} className="saved-briefs__item">
              <div className="saved-briefs__info">
                <strong className="saved-briefs__item-title">{entry.title}</strong>
                <p className="saved-briefs__snippet">{requestSnippet(entry.session.request)}</p>
                <p className="saved-briefs__meta">
                  <span>{entry.confirmedCount}/12 confirmed</span>
                  <span> · {entry.openCount} open</span>
                  {entry.replyCount > 0 ? (
                    <span> · {entry.replyCount} {entry.replyCount === 1 ? 'reply' : 'replies'}</span>
                  ) : null}
                  <span> · {formatShortTime(entry.savedAt)}</span>
                </p>
              </div>
              <div className="saved-briefs__item-actions">
                {capacityBlocked ? (
                  <button
                    type="button"
                    className="btn btn--primary btn--small"
                    aria-label={`Replace ${entryAccessibleLabel(entry)}`}
                    onClick={() => applySaveResult(onSaveCurrent({ replaceId: entry.id }))}
                  >
                    Replace
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn btn--secondary btn--small"
                  aria-label={`Open ${entryAccessibleLabel(entry)}`}
                  onClick={() => onLoadEntry(entry)}
                >
                  Open
                </button>
                <button
                  type="button"
                  className="btn btn--quiet btn--small"
                  aria-label={`Delete ${entryAccessibleLabel(entry)}`}
                  onClick={() => {
                    setErrorMessage(null);
                    if (onDeleteEntry(entry.id) === false) {
                      setStatusMessage(null);
                      setErrorMessage('Could not delete this brief. Check browser storage and try again.');
                      return;
                    }
                    setCapacityBlocked(false);
                    setConflictState(null);
                    setLastDeleted(entry);
                    setStatusMessage('Removed saved brief.');
                  }}
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
