import { useRef, useState, type ChangeEvent, type DragEvent, type KeyboardEvent } from 'react';
import { SAMPLES } from '../engine';
import { copyText } from '../utils/clipboard';
import { shake } from '../utils/motion';
import { MAX_REQUEST_CHARS } from './state';

const COMPOSER_HINT = 'Paste the message exactly as the client sent it: chat, email or notes. Messy is fine.';
const MAX_IMPORT_BYTES = 512_000;
const TEXT_EXT_RE = /\.(txt|md|eml)$/i;

async function readFileAsText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('Could not read file.'));
    reader.readAsText(file);
  });
}

interface ComposerProps {
  composerText: string;
  hasReview: boolean;
  isStale: boolean;
  hasEdits: boolean;
  blankError: string | null;
  tooLongError: string | null;
  confirmingClear: boolean;
  pendingSampleText: string | null;
  onChangeText: (text: string) => void;
  onReview: (keepEdits?: boolean) => void;
  onReviewTruncated: () => void;
  onLoadSample: (text: string) => void;
  onRequestLoadSample: (text: string) => void;
  onCancelLoadSample: () => void;
  onConfirmLoadSample: () => void;
  onRequestClear: () => void;
  onCancelClear: () => void;
  onConfirmClear: () => void;
  onManualCopyText: (text: string) => void;
  onCopiedSourceText?: () => void;
}

export function Composer({
  composerText,
  hasReview,
  isStale,
  hasEdits,
  blankError,
  tooLongError,
  confirmingClear,
  pendingSampleText,
  onChangeText,
  onReview,
  onReviewTruncated,
  onLoadSample,
  onRequestLoadSample,
  onCancelLoadSample,
  onConfirmLoadSample,
  onRequestClear,
  onCancelClear,
  onConfirmClear,
  onManualCopyText,
  onCopiedSourceText,
}: ComposerProps) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [pendingImport, setPendingImport] = useState<{ name: string; content: string } | null>(null);

  const applyImportedContent = (name: string, content: string) => {
    setImportError(null);
    setPendingImport(null);
    onChangeText(content);
    const tooLongNote =
      content.length > MAX_REQUEST_CHARS
        ? ` (${content.length.toLocaleString('en-US')} chars — over the ${MAX_REQUEST_CHARS.toLocaleString('en-US')}-character review limit)`
        : '';
    setImportStatus(`Loaded ${name}${tooLongNote}`);
    inputRef.current?.focus();
  };

  const importChatFile = async (file: File) => {
    const looksText = TEXT_EXT_RE.test(file.name) || file.type.startsWith('text/');
    if (!looksText || file.size > MAX_IMPORT_BYTES) {
      setImportStatus(null);
      setPendingImport(null);
      setImportError('Please choose a plain text file (.txt, .md, or .eml) under 500 KB.');
      return;
    }
    try {
      const raw = await readFileAsText(file);
      const content = raw.replace(/^\uFEFF/, '');
      if (!content.trim()) {
        setImportStatus(null);
        setPendingImport(null);
        setImportError('That file appears to be empty.');
        return;
      }
      if (hasEdits || composerText.trim().length > 0) {
        setImportError(null);
        setImportStatus(null);
        setPendingImport({ name: file.name, content });
        return;
      }
      applyImportedContent(file.name, content);
    } catch {
      setImportStatus(null);
      setPendingImport(null);
      setImportError('Could not read that file. Try pasting the text instead.');
    }
  };

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void importChatFile(file);
  };

  const handleDragOver = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    if (!dragOver) setDragOver(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLElement>) => {
    const related = e.relatedTarget as Node | null;
    if (related && e.currentTarget.contains(related)) return;
    if (dragOver) setDragOver(false);
  };

  const handleDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) void importChatFile(file);
  };

  const handleSubmit = () => {
    setPendingImport(null);
    if (!composerText.trim()) {
      onReview(false);
      inputRef.current?.focus();
      shake(inputRef.current);
      return;
    }
    onReview(false);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleClearClick = () => {
    setImportStatus(null);
    setImportError(null);
    setPendingImport(null);
    if (hasEdits && !confirmingClear) {
      onRequestClear();
      return;
    }
    onConfirmClear();
    inputRef.current?.focus();
  };

  const handleCopySourceOnly = async () => {
    const res = await copyText(composerText);
    if (res === 'copied') {
      onCopiedSourceText?.();
    } else {
      onManualCopyText(composerText);
    }
  };

  const handleSampleChange = (sampleId: string) => {
    const found = SAMPLES.find((s) => s.id === sampleId);
    if (!found) return;
    setImportStatus(null);
    setImportError(null);
    setPendingImport(null);
    if (hasEdits || composerText.trim()) {
      onRequestLoadSample(found.text);
    } else {
      onLoadSample(found.text);
    }
  };

  const reviewBtnClass = !hasReview || isStale ? 'btn btn--primary' : 'btn btn--secondary';
  const fieldError = blankError ?? tooLongError;

  return (
    <section
      className={`pane-composer${dragOver ? ' composer--drag-over' : ''}`}
      aria-label="Request composer"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="composer">
        <div className="composer__label-row">
          <label htmlFor="client-request-input" className="composer__label">
            Client request
          </label>
          <span className="composer__hint">Ctrl+Enter to review</span>
        </div>

        <textarea
          ref={inputRef}
          id="client-request-input"
          name="clientRequest"
          className="field-textarea"
          value={composerText}
          onChange={(e) => {
            if (importStatus) setImportStatus(null);
            if (importError) setImportError(null);
            if (pendingImport) setPendingImport(null);
            onChangeText(e.target.value);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Paste one client message, email, or chat thread here…"
          aria-invalid={fieldError ? 'true' : undefined}
          aria-describedby="composer-helper"
        />

        <p
          id="composer-helper"
          className={fieldError ? 'field-helper field-helper--error' : 'field-helper'}
          role={fieldError ? 'alert' : undefined}
        >
          {fieldError ?? COMPOSER_HINT}
        </p>

        {tooLongError ? (
          <div className="notice-well notice-well--warn" role="region" aria-label="Trim long input option">
            <span>Review the first 50,000 characters now, or shorten the message above.</span>
            <div className="notice-well__actions">
              <button type="button" className="btn btn--secondary" onClick={onReviewTruncated}>
                Review trimmed text
              </button>
            </div>
          </div>
        ) : null}

        <div className="composer__actions">
          <div className="composer__action-group">
            <button type="button" className={reviewBtnClass} onClick={handleSubmit}>
              Review request
            </button>

            {isStale && hasEdits ? (
              <button type="button" className="btn btn--quiet" onClick={() => onReview(true)}>
                Review and keep edits
              </button>
            ) : null}

            {(composerText.trim().length > 0 || hasReview) && !confirmingClear ? (
              <button type="button" className="btn btn--quiet" onClick={handleClearClick}>
                Clear
              </button>
            ) : null}
          </div>

          {composerText.trim().length > 0 && isStale ? (
            <button type="button" className="btn btn--link" onClick={handleCopySourceOnly}>
              Copy typed text
            </button>
          ) : null}
        </div>

        {confirmingClear ? (
          <div className="notice-well notice-well--warn" role="region" aria-label="Confirm clear">
            <span>Clear this request and discard your draft edits?</span>
            <div className="notice-well__actions">
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => {
                  onConfirmClear();
                  inputRef.current?.focus();
                }}
              >
                Yes, clear all
              </button>
              <button type="button" className="btn btn--quiet" onClick={onCancelClear}>
                Cancel
              </button>
            </div>
          </div>
        ) : null}

        {pendingSampleText ? (
          <div className="notice-well notice-well--warn" role="region" aria-label="Confirm sample change">
            <span>
              {hasEdits
                ? 'Replace your current draft edits with this sample?'
                : 'Replace the request you typed with this sample?'}
            </span>
            <div className="notice-well__actions">
              <button type="button" className="btn btn--secondary" onClick={onConfirmLoadSample}>
                Yes, load sample
              </button>
              <button type="button" className="btn btn--quiet" onClick={onCancelLoadSample}>
                Cancel
              </button>
            </div>
          </div>
        ) : null}

        {pendingImport ? (
          <div className="notice-well notice-well--warn" role="region" aria-label="Confirm file import">
            <span>
              {hasEdits
                ? `Replace your current draft edits with ${pendingImport.name}?`
                : `Replace the request you typed with ${pendingImport.name}?`}
            </span>
            <div className="notice-well__actions">
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => applyImportedContent(pendingImport.name, pendingImport.content)}
              >
                Yes, load file
              </button>
              <button type="button" className="btn btn--quiet" onClick={() => setPendingImport(null)}>
                Cancel
              </button>
            </div>
          </div>
        ) : null}

        <div className="sample-strip">
          <label htmlFor="sample-select" className="sample-strip__label">
            Sample request
          </label>
          <select
            id="sample-select"
            className="field-select"
            value=""
            onChange={(e) => handleSampleChange(e.target.value)}
          >
            <option value="">Choose a sample…</option>
            {SAMPLES.map((sample) => (
              <option key={sample.id} value={sample.id}>
                {sample.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn--quiet btn--small"
            onClick={() => fileInputRef.current?.click()}
          >
            Import .txt chat
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".txt,.md,.eml,text/plain"
            className="visually-hidden"
            aria-label="Import text chat file"
            onChange={handleFileInputChange}
          />
        </div>
        {importStatus ? (
          <p className="composer__import-status" role="status">
            {importStatus}
          </p>
        ) : null}
        {importError ? (
          <p className="field-helper field-helper--error" role="alert">
            {importError}
          </p>
        ) : null}
      </div>
    </section>
  );
}
