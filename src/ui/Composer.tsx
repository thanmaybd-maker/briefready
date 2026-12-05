import { useRef, type KeyboardEvent } from 'react';
import { SAMPLES } from '../engine';
import { copyText } from '../utils/clipboard';

interface ComposerProps {
  composerText: string;
  hasReview: boolean;
  isStale: boolean;
  hasEdits: boolean;
  blankError: string | null;
  confirmingClear: boolean;
  onChangeText: (text: string) => void;
  onReview: (keepEdits?: boolean) => void;
  onLoadSample: (text: string) => void;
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
  confirmingClear,
  onChangeText,
  onReview,
  onLoadSample,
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

  // Exactly one filled primary button on the screen (Finish F4):
  // Review request is primary before review or when stale; Copy brief is primary when review is fresh.
  const reviewBtnClass = !hasReview || isStale ? 'btn btn--primary' : 'btn btn--secondary';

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
          placeholder="Paste one client message, email, or chat thread here..."
          aria-invalid={blankError ? 'true' : undefined}
          aria-describedby="composer-helper"
        />

        <p
          id="composer-helper"
          className={blankError ? 'field-helper field-helper--error' : 'field-helper'}
          role={blankError ? 'alert' : undefined}
        >
          {blankError ?? 'Stays in your browser tab only. Nothing is sent over the network.'}
        </p>

        <div className="composer__actions">
          <div className="composer__action-group">
            <button type="button" className={reviewBtnClass} onClick={handleSubmit}>
              Review request
            </button>

            {isStale && hasEdits ? (
              <button
                type="button"
                className="btn btn--quiet"
                onClick={() => onReview(true)}
              >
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

        <div className="sample-strip">
          <label htmlFor="sample-select" className="sample-strip__label">
            Sample request
          </label>
          <select
            id="sample-select"
            className="field-select"
            value=""
            onChange={(e) => {
              const found = SAMPLES.find((s) => s.id === e.target.value);
              if (found) onLoadSample(found.text);
            }}
          >
            <option value="">Choose a sample...</option>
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
