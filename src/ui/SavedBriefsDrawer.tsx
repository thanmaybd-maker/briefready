import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { MAX_BACKUP_BYTES, MAX_SAVED_BRIEFS, parseBackupJson, serializeBackup, utf8ByteLength, type SavedBriefEntry } from './savedBriefs';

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
  onSaveCurrent: () => boolean | void;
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

function requestSnippet(req: string): string {
  const clean = req.replace(/\s+/g, ' ').trim();
  return clean.length > 96 ? `${clean.slice(0, 95)}…` : clean;
}

export function SavedBriefsDrawer({
  open,
  entries,
  canSaveCurrent,
  onSaveCurrent,
  onLoadEntry,
  onDeleteEntry,
  onImportEntries,
  onClose,
}: SavedBriefsDrawerProps) {
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const importRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setStatusMessage(null);
    setErrorMessage(null);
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

  if (!open) return null;

  const handleSave = () => {
    setErrorMessage(null);
    const saved = onSaveCurrent();
    if (saved === false) {
      setStatusMessage(null);
      setErrorMessage('Could not save to browser storage (storage may be full or blocked).');
      return;
    }
    setStatusMessage('Saved current brief to this browser.');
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
        <p className="saved-briefs__status" role="status">
          {statusMessage}
        </p>
      ) : null}
      {errorMessage ? (
        <p className="field-helper field-helper--error" role="alert">
          {errorMessage}
        </p>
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
                <button
                  type="button"
                  className="btn btn--secondary btn--small"
                  aria-label={`Open ${entry.title}`}
                  onClick={() => onLoadEntry(entry)}
                >
                  Open
                </button>
                <button
                  type="button"
                  className="btn btn--quiet btn--small"
                  aria-label={`Delete ${entry.title}`}
                  onClick={() => {
                    setErrorMessage(null);
                    if (onDeleteEntry(entry.id) === false) {
                      setStatusMessage(null);
                      setErrorMessage('Could not delete this brief. Check browser storage and try again.');
                      return;
                    }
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
