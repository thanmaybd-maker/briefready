import { useEffect, useRef, useState } from 'react';
import { copyText } from '../utils/clipboard';
import { buildWhatsAppUrl, openExternalHandoff } from '../utils/handoff';
import {
  buildClientReplyText,
  type ClientSharePayload,
} from './clientLink';

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

interface ClientCheckViewProps {
  mode: 'standalone' | 'preview';
  payload: ClientSharePayload;
  onUseReplyInApp?: (replyText: string) => void;
  onExitStandalone?: () => void;
}

export function ClientCheckView({
  mode,
  payload,
  onUseReplyInApp,
  onExitStandalone,
}: ClientCheckViewProps) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState(false);
  const [manualText, setManualText] = useState<string | null>(null);
  const manualRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!manualText || !manualRef.current) return;
    manualRef.current.focus();
    manualRef.current.select();
  }, [manualText]);

  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(t);
  }, [copied]);

  const replyText = buildClientReplyText(payload, answers);
  const answeredCount = payload.questions.filter((q) => (answers[q.id] ?? '').trim().length > 0).length;

  const pickOption = (qid: string, option: string) => {
    setAnswers((prev) => ({
      ...prev,
      [qid]: prev[qid] === option ? '' : option,
    }));
  };

  const handleCopyReply = async () => {
    if (!replyText.trim()) return;
    const result = await copyText(replyText);
    if (result === 'copied') {
      setManualText(null);
      setCopied(true);
    } else {
      setCopied(false);
      setManualText(replyText);
    }
  };

  const handleSendWhatsApp = () => {
    if (!replyText.trim()) return;
    openExternalHandoff(buildWhatsAppUrl(replyText).url);
  };

  const handleUseInBriefReady = () => {
    if (!onUseReplyInApp) return;
    if (replyText.trim()) {
      onUseReplyInApp(replyText);
      return;
    }
    // If testing quickly without tapping every card, auto-pick each first option as a live client simulation.
    const autoAnswers: Record<string, string> = {};
    for (const q of payload.questions) {
      if (q.options[0]) autoAnswers[q.id] = q.options[0];
    }
    setAnswers(autoAnswers);
    const built = buildClientReplyText(payload, autoAnswers);
    if (built.trim()) onUseReplyInApp(built);
  };

  return (
    <section
      className={`client-check${mode === 'standalone' ? ' client-check--standalone pane-sheet' : ' client-check--preview'}`}
      aria-label="Client scope confirmation view"
    >
      <header className="client-check__head">
        <div>
          <span className="tag tag--you">Scope {payload.scopeId} · No login needed</span>
          <h2 className="client-check__title">{payload.title}</h2>
          <p className="client-check__sub">
            Review what is in Launch vs Phase 2, then tap your answers below.
          </p>
        </div>
        {mode === 'standalone' && onExitStandalone ? (
          <button type="button" className="btn btn--quiet btn--small" onClick={onExitStandalone}>
            Open BriefReady workspace
          </button>
        ) : null}
      </header>

      <div className="client-check__buckets">
        <div className="client-check__bucket client-check__bucket--launch">
          <p className="client-check__bucket-title">Launch scope ({payload.launch.length})</p>
          {payload.launch.length > 0 ? (
            <ul>
              {payload.launch.map((item, idx) => <li key={`${idx}-${item}`}>{item}</li>)}
            </ul>
          ) : (
            <p className="client-check__empty">To be confirmed</p>
          )}
        </div>
        <div className="client-check__bucket client-check__bucket--later">
          <p className="client-check__bucket-title">Later · Phase 2 ({payload.later.length})</p>
          {payload.later.length > 0 ? (
            <ul>
              {payload.later.map((item, idx) => <li key={`${idx}-${item}`}>{item}</li>)}
            </ul>
          ) : (
            <p className="client-check__empty">None deferred</p>
          )}
        </div>
        <div className="client-check__bucket client-check__bucket--excluded">
          <p className="client-check__bucket-title">Not included ({payload.excluded.length})</p>
          {payload.excluded.length > 0 ? (
            <ul>
              {payload.excluded.map((item, idx) => <li key={`${idx}-${item}`}>{item}</li>)}
            </ul>
          ) : (
            <p className="client-check__empty">None listed</p>
          )}
        </div>
      </div>

      {payload.questions.length > 0 ? (
        <ol className="client-check__questions">
          {payload.questions.map((q, idx) => {
            const current = answers[q.id] ?? '';
            return (
              <li key={q.id} className="client-check__q">
                <p className="client-check__q-text">
                  <strong>{idx + 1}.</strong> {q.text}
                </p>
                {q.options.length > 0 ? (
                  <div className="client-check__opts" role="group" aria-label={`Choices for question ${idx + 1}`}>
                    {q.options.map((opt, optIdx) => {
                      const pressed = current === opt;
                      return (
                        <button
                          key={`${optIdx}-${opt}`}
                          type="button"
                          className={`client-check__opt${pressed ? ' is-selected' : ''}`}
                          aria-pressed={pressed}
                          onClick={() => pickOption(q.id, opt)}
                        >
                          <span className="qopt__letter" aria-hidden="true">
                            {LETTERS[optIdx] ?? String(optIdx + 1)}
                          </span>
                          <span>{opt}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : null}
                <label htmlFor={`client-custom-${q.id}`} className="visually-hidden">
                  Custom answer for {q.text}
                </label>
                <input
                  id={`client-custom-${q.id}`}
                  type="text"
                  className="field-input client-check__custom"
                  placeholder="Or type your own answer…"
                  value={q.options.includes(current) ? '' : current}
                  onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                />
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="client-check__empty">All client questions are already answered.</p>
      )}

      {replyText.trim() ? (
        <p className="client-check__reply-preview">
          <strong>Reply ready to send:</strong>{' '}
          <code>{replyText.replace(/\n/g, ' · ')}</code>
        </p>
      ) : null}

      <div className="client-check__footer">
        <p className="client-check__count">
          {answeredCount} of {payload.questions.length} answered
        </p>
        <div className="client-check__actions">
          {mode === 'preview' && onUseReplyInApp ? (
            <button
              type="button"
              className="btn btn--primary"
              disabled={payload.questions.length === 0}
              onClick={handleUseInBriefReady}
            >
              Review &amp; merge reply in BriefReady
            </button>
          ) : null}
          <button
            type="button"
            className={mode === 'standalone' ? 'btn btn--primary' : 'btn btn--secondary'}
            data-done={copied ? 'true' : undefined}
            disabled={!replyText.trim()}
            onClick={() => void handleCopyReply()}
          >
            {copied ? 'Copied confirmation' : 'Copy confirmation reply'}
          </button>
          <button
            type="button"
            className="btn btn--quiet"
            disabled={!replyText.trim()}
            onClick={handleSendWhatsApp}
          >
            Send on WhatsApp
          </button>
        </div>
      </div>

      {manualText ? (
        <div className="manual-copy-box" role="region" aria-label="Manual copy fallback">
          <div className="manual-copy-box__head">
            <label htmlFor="client-check-manual" className="composer__label">
              Copy this reply text (Ctrl+C):
            </label>
            <button type="button" className="btn btn--quiet" onClick={() => setManualText(null)}>
              Close
            </button>
          </div>
          <textarea
            id="client-check-manual"
            ref={manualRef}
            readOnly
            className="field-textarea"
            value={manualText}
          />
        </div>
      ) : null}
    </section>
  );
}
