import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { parseBackupJson, serializeBackup, type SavedBriefEntry } from './savedBriefs';

interface SavedBriefsDrawerProps {
  open: boolean;
  entries: SavedBriefEntry[];
  canSaveCurrent: boolean;
  onSaveCurrent: () => void;
  onLoadEntry: (entry: SavedBriefEntry) => void;
  onDeleteEntry: (id: string) => void;
  onImportEntries: (entries: SavedBriefEntry[]) => void;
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
    onSaveCurrent();
    setStatusMessage('Saved current brief to this browser.');
  };

  const handleExport = () => {
    setErrorMessage(null);
    const content = serializeBackup(entries);
    if (downloadBackupJson('briefready-saved-briefs.json', content)) {
      setStatusMessage(`Exported ${entries.length} brief${entries.length === 1 ? '' : 's'} as JSON.`);
    } else {
      setErrorMessage('Could not start the JSON download in this browser.');
    }
  };

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setStatusMessage(null);
    setErrorMessage(null);
    const raw = await file.text();
    const result = parseBackupJson(raw);
    if (!result.ok) {
      setErrorMessage(result.error);
      return;
    }
    onImportEntries(result.entries);
    setStatusMessage(`Imported ${result.entries.length} brief${result.entries.length === 1 ? '' : 's'}.`);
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
                  onClick={() => onDeleteEntry(entry.id)}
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
