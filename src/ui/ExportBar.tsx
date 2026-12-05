import { useEffect, useRef } from 'react';
import {
  briefPlainText,
  checklistPlainText,
  fileName,
  questionsMessage,
  reviewPackMarkdown,
  type Draft,
  type Review,
} from '../engine';
import { copyText } from '../utils/clipboard';
import { downloadTextFile } from '../utils/download';
import type { CopyFeedback } from './state';

interface ExportBarProps {
  draft: Draft;
  review: Review;
  isStale: boolean;
  copyFeedback: CopyFeedback;
  onCopyFeedback: (feedback: CopyFeedback) => void;
  onDismissFeedback: () => void;
}

export function ExportBar({
  draft,
  review,
  isStale,
  copyFeedback,
  onCopyFeedback,
  onDismissFeedback,
}: ExportBarProps) {
  const manualRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (copyFeedback.kind === 'manual' && manualRef.current) {
      manualRef.current.focus();
      manualRef.current.select();
    }
  }, [copyFeedback.kind, copyFeedback.manualText]);

  const handleCopy = async (label: string, text: string) => {
    const res = await copyText(text);
    if (res === 'copied') {
      onCopyFeedback({ kind: 'copied', targetLabel: label, manualText: '' });
    } else {
      onCopyFeedback({ kind: 'manual', targetLabel: label, manualText: text });
    }
  };

  const handleDownload = () => {
    const md = reviewPackMarkdown(draft, review);
    const ok = downloadTextFile(fileName(draft), md);
    if (ok) {
      onCopyFeedback({ kind: 'copied', targetLabel: 'Markdown downloaded', manualText: '' });
    } else {
      onCopyFeedback({ kind: 'manual', targetLabel: 'Markdown export', manualText: md });
    }
  };

  // Single primary button rule: Copy brief is primary only when review is fresh.
  const copyBriefClass = isStale ? 'btn btn--secondary' : 'btn btn--primary';

  return (
    <section className="export-bar" aria-label="Copy and export">
      <div className="export-bar__buttons">
        <button
          type="button"
          className={copyBriefClass}
          disabled={isStale}
          onClick={() => handleCopy('Brief copied', briefPlainText(draft, review))}
        >
          Copy brief
        </button>

        <button
          type="button"
          className="btn btn--quiet"
          disabled={isStale}
          onClick={() => handleCopy('Checklist copied', checklistPlainText(draft))}
        >
          Copy checklist
        </button>

        <button
          type="button"
          className="btn btn--quiet"
          disabled={isStale}
          onClick={() => handleCopy('Client questions copied', questionsMessage(draft))}
        >
          Copy questions
        </button>

        <button
          type="button"
          className="btn btn--quiet"
          disabled={isStale}
          onClick={() => handleCopy('Markdown copied', reviewPackMarkdown(draft, review))}
        >
          Copy Markdown
        </button>

        <button
          type="button"
          className="btn btn--quiet"
          disabled={isStale}
          onClick={handleDownload}
        >
          Download .md
        </button>
      </div>

      <p className="export-status" aria-live="polite">
        {isStale
          ? 'Exports are paused because the client request changed. Select Review request to update.'
          : copyFeedback.kind === 'copied'
            ? copyFeedback.targetLabel
            : ''}
      </p>

      {copyFeedback.kind === 'manual' ? (
        <div className="manual-copy-box" role="region" aria-label="Manual copy fallback">
          <div className="manual-copy-box__head">
            <label htmlFor="manual-copy-textarea" className="composer__label">
              Clipboard access was blocked. Press Ctrl+C (or long-press and choose Copy):
            </label>
            <button type="button" className="btn btn--quiet" onClick={onDismissFeedback}>
              Close
            </button>
          </div>
          <textarea
            ref={manualRef}
            id="manual-copy-textarea"
            readOnly
            className="field-textarea"
            value={copyFeedback.manualText}
          />
        </div>
      ) : null}
    </section>
  );
}
