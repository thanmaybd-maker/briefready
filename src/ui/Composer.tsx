import { useRef, type KeyboardEvent } from 'react';
import { refineEndpoint } from '../ai/cloud';
import { SAMPLES } from '../engine';
import { copyText } from '../utils/clipboard';
import { shake } from '../utils/motion';

// With a Gemini gateway configured, review text does leave the tab; say so before anyone pastes.
const PRIVACY_HINT = refineEndpoint() !== null
  ? 'The rules run in this tab. Gemini suggestions send the request to Google, so leave out anything confidential.'
  : 'Stays in your browser tab only. Nothing is sent over the network.';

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
}: ComposerProps) {
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const handleSubmit = () => {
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
    if (hasEdits && !confirmingClear) {
      onRequestClear();
      return;
    }
    onConfirmClear();
    inputRef.current?.focus();
  };

  const handleCopySourceOnly = async () => {
    const res = await copyText(composerText);
    if (res === 'manual') {
      onManualCopyText(composerText);
    }
  };

  const handleSampleChange = (sampleId: string) => {
    const found = SAMPLES.find((s) => s.id === sampleId);
    if (!found) return;
    if (hasEdits || composerText.trim()) {
      onRequestLoadSample(found.text);
    } else {
      onLoadSample(found.text);
    }
  };

  const reviewBtnClass = !hasReview || isStale ? 'btn btn--primary' : 'btn btn--secondary';
  const fieldError = blankError ?? tooLongError;

  return (
    <section className="pane-composer" aria-label="Request composer">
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
          onChange={(e) => onChangeText(e.target.value)}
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
          {fieldError ?? PRIVACY_HINT}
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
        </div>
      </div>
    </section>
  );
}
