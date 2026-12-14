import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  briefPlainText,
  briefPrompt,
  checklistPlainText,
  fileName,
  reviewPackMarkdown,
  type Draft,
  type Review,
} from '../engine';
import { copyText } from '../utils/clipboard';
import { downloadTextFile } from '../utils/download';
import { AiHandoffMenu } from './AiHandoffMenu';
import { clientMessage } from './changes';
import { ExportIconCluster, DownloadGlyph, type ExportIconKind } from './ExportIcons';
import type { CopyFeedback } from './state';

type ExportKey = 'brief' | 'prompt' | 'checklist' | 'questions' | 'markdown' | 'download';

const FLASH_MS = 1500;

/** Label that crossfades to a confirmation; the accessible name stays the idle label. */
function SwapLabel({ idle, done, active, iconKind }: { idle: string; done: string; active: boolean; iconKind?: ExportIconKind }) {
  return (
    <span className="btn-swap-wrap">
      <span className="btn-swap" data-done={active ? 'true' : 'false'}>
        <span className="btn-swap__idle">{idle}</span>
        <span className="btn-swap__done" aria-hidden="true">
          {done}
        </span>
      </span>
      {iconKind ? <ExportIconCluster kind={iconKind} /> : null}
    </span>
  );
}

interface ExportBarProps {
  draft: Draft;
  review: Review;
  finished?: boolean;
  isStale: boolean;
  copyFeedback: CopyFeedback;
  onCopyFeedback: (feedback: CopyFeedback) => void;
  onDismissFeedback: () => void;
  onRecordSentQuestions?: (sourceDraft?: Draft) => void;
  mode?: 'full' | 'primary' | 'secondary' | 'feedback';
  forceOpenSeq?: number;
}

export function ExportBar({
  draft,
  review,
  finished = false,
  isStale,
  copyFeedback,
  onCopyFeedback,
  onDismissFeedback,
  onRecordSentQuestions,
  mode = 'full',
  forceOpenSeq = 0,
}: ExportBarProps) {
  const manualRef = useRef<HTMLTextAreaElement>(null);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const [flash, setFlash] = useState<{ key: ExportKey; seq: number } | null>(null);
  const staleRef = useRef(isStale);
  staleRef.current = isStale;
  const revision = useRef(0);
  const allowFeedback = !isStale && (finished || /^(?:Client questions|Typed request|Your pasted request)/.test(copyFeedback.targetLabel));
  const flashKey = flash?.key ?? null;

  useLayoutEffect(() => {
    if (isStale || !finished) setFlash(null);
    return () => { revision.current++; };
  }, [draft, review, finished, isStale]);

  useEffect(() => {
    if (forceOpenSeq > 0 && detailsRef.current) {
      detailsRef.current.open = true;
    }
  }, [forceOpenSeq, finished]);

  useEffect(() => {
    if (!flash) return;
    const timer = window.setTimeout(() => setFlash(null), FLASH_MS);
    return () => window.clearTimeout(timer);
  }, [flash]);

  useEffect(() => {
    if (copyFeedback.kind === 'manual' && manualRef.current) {
      manualRef.current.focus();
      manualRef.current.select();
    }
  }, [copyFeedback.kind, copyFeedback.manualText]);

  const handleCopy = async (key: ExportKey, label: string, text: string): Promise<boolean> => {
    if (staleRef.current || (!finished && key !== 'questions')) return false;
    const action = ++revision.current;
    const res = await copyText(text);
    if (staleRef.current || (key !== 'questions' && action !== revision.current)) return false;
    if (res === 'copied') {
      setFlash((prev) => ({ key, seq: (prev?.seq ?? 0) + 1 }));
      onCopyFeedback({ kind: 'copied', targetLabel: label, manualText: '' });
      return true;
    } else {
      setFlash(null);
      onCopyFeedback({ kind: 'manual', targetLabel: label, manualText: text });
      return false;
    }
  };

  const handleDownload = () => {
    if (!finished || staleRef.current) return;
    const md = reviewPackMarkdown(draft, review);
    const ok = downloadTextFile(fileName(draft), md);
    if (ok) {
      setFlash((prev) => ({ key: 'download', seq: (prev?.seq ?? 0) + 1 }));
      onCopyFeedback({ kind: 'copied', targetLabel: 'Markdown downloaded', manualText: '' });
    } else {
      onCopyFeedback({ kind: 'manual', targetLabel: 'Markdown export', manualText: md });
    }
  };

  // Single primary button rule: Copy brief is primary only when review is fresh.
  const copyBriefClass = isStale ? 'btn btn--secondary' : 'btn btn--primary';

  const primaryButton = (
    <button
      type="button"
      className={`${copyBriefClass} btn--with-icons`}
      disabled={isStale}
      onClick={() => handleCopy('brief', 'Brief copied', briefPlainText(draft, review))}
    >
      <SwapLabel idle="Copy brief" done="✓ Copied brief" active={flashKey === 'brief'} iconKind="brief" />
    </button>
  );

  const questionsButton = (
      <button
        type="button"
        className="btn btn--quiet btn--with-icons"
        disabled={isStale}
        onClick={() => {
          const sourceDraft = draft;
          void handleCopy('questions', 'Client questions copied', clientMessage(sourceDraft, review, false)).then((ok) => {
            if (ok && !staleRef.current) onRecordSentQuestions?.(sourceDraft);
          });
        }}
      >
        <SwapLabel idle="Copy questions" done="✓ Copied" active={flashKey === 'questions'} iconKind="client" />
      </button>
  );

  const secondaryButtons = (
    <div className="export-bar__buttons">
      <button
        type="button"
        className="btn btn--quiet"
        disabled={isStale}
        onClick={() => handleCopy('checklist', 'Checklist copied', checklistPlainText(draft, review))}
      >
        <SwapLabel idle="Copy checklist" done="✓ Copied" active={flashKey === 'checklist'} />
      </button>

      {questionsButton}

      <button
        type="button"
        className="btn btn--quiet btn--with-icons"
        disabled={isStale}
        onClick={() => handleCopy('markdown', 'Markdown copied', reviewPackMarkdown(draft, review))}
      >
        <SwapLabel idle="Copy Markdown" done="✓ Copied" active={flashKey === 'markdown'} iconKind="brief" />
      </button>

      <button
        type="button"
        className="btn btn--quiet btn--with-icons"
        disabled={isStale}
        onClick={() => handleCopy('prompt', 'AI prompt copied', briefPrompt(draft, review))}
      >
        <SwapLabel idle="Copy as AI prompt" done="✓ Copied" active={flashKey === 'prompt'} iconKind="prompt" />
      </button>

      <button
        type="button"
        className="btn btn--quiet btn--with-icons"
        disabled={isStale}
        onClick={handleDownload}
      >
        <DownloadGlyph />
        <SwapLabel idle="Download .md" done="✓ Saved" active={flashKey === 'download'} />
      </button>

      <AiHandoffMenu
        finished={finished}
        draft={draft}
        review={review}
        disabled={isStale}
        onStatus={(message) => onCopyFeedback({ kind: 'copied', targetLabel: message, manualText: '' })}
        onManualCopy={(text) => onCopyFeedback({ kind: 'manual', targetLabel: 'AI prompt', manualText: text })}
      />
    </div>
  );

  const feedbackBlock = (
    <>
      <p className="export-status" aria-live="polite" role="status">
        {isStale
          ? 'Exports are paused because the client request changed. Select Review request to update.'
          : allowFeedback && copyFeedback.kind === 'copied'
            ? copyFeedback.targetLabel
            : ''}
      </p>

      {allowFeedback && copyFeedback.kind === 'manual' ? (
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
    </>
  );

  if (!finished && mode !== 'feedback') {
    return mode === 'full' ? <div>{questionsButton}{feedbackBlock}</div> : null;
  }

  if (mode === 'primary') {
    return <div className="export-primary-wrap">{primaryButton}</div>;
  }

  if (mode === 'feedback') {
    return <div>{feedbackBlock}</div>;
  }

  if (mode === 'secondary') {
    return (
      <details ref={detailsRef} id="more-exports-disclosure" className="disclosure">
        <summary className="disclosure__summary">
          <span>More export options</span>
          <span className="disclosure__meta">Checklist, questions, Markdown (.md)</span>
        </summary>
        <div className="disclosure__body export-bar">
          {secondaryButtons}
        </div>
      </details>
    );
  }

  return (
    <section className="export-bar" aria-label="Copy and export">
      <div className="export-bar__buttons">
        {primaryButton}
        {secondaryButtons}
      </div>
      {feedbackBlock}
    </section>
  );
}
