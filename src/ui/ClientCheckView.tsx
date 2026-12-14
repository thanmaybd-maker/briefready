import { useEffect, useRef, useState } from 'react';
import { copyText } from '../utils/clipboard';
import { buildEmailUrl, buildGmailComposeUrl, buildWhatsAppUrl, openExternalHandoff } from '../utils/handoff';
import {
  buildClientReplyText,
  type ClientSharePayload,
  type ClientShareQuestion,
} from './clientLink';

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

interface ClientCheckViewProps {
  mode: 'standalone' | 'preview';
  payload: ClientSharePayload;
  onUseReplyInApp?: (replyText: string) => void;
  onExitStandalone?: () => void;
}

export function ClientCheckView(props: ClientCheckViewProps) {
  // Hash navigation can replace a client link without unmounting the page.
  // Key by scope identity + title/counts so switching links resets typed answers and confirmation.
  const p = props.payload;
  const resetKey = `${p.scopeId}|${p.title}|${p.launch.length}|${p.later.length}|${p.excluded.length}|${p.questions.map((q) => q.id).join(',')}`;
  return <ClientCheckForm key={resetKey} {...props} />;
}

function ClientCheckForm({
  mode,
  payload,
  onUseReplyInApp,
  onExitStandalone,
}: ClientCheckViewProps) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [typed, setTyped] = useState<Record<string, boolean>>({});
  const [scopeConfirmed, setScopeConfirmed] = useState(false);
  const [handoffNote, setHandoffNote] = useState('');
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

  const hasQuestions = payload.questions.length > 0;
  const replyText = buildClientReplyText(payload, answers, scopeConfirmed);
  const effectiveReplyText = replyText;
  const answeredCount = payload.questions.filter((q) => (answers[q.id] ?? '').trim().length > 0).length;

  const resetFeedback = () => {
    setCopied(false);
    setManualText(null);
    setHandoffNote('');
  };

  const setAnswer = (qid: string, value: string, custom = false) => {
    resetFeedback();
    setTyped(prev => ({ ...prev, [qid]: custom }));
    setAnswers(prev => ({ ...prev, [qid]: value }));
  };

  const handleCopyReply = async () => {
    const msg = effectiveReplyText.trim();
    if (!msg) return;
    setHandoffNote('');
    const result = await copyText(msg);
    if (result === 'copied') {
      setManualText(null);
      setCopied(true);
    } else {
      setCopied(false);
      setManualText(msg);
    }
  };

  const handleSendVia = async (channel: 'whatsapp' | 'gmail' | 'email') => {
    const msg = effectiveReplyText.trim();
    if (!msg) return;
    const subject = `Scope confirmation: ${payload.title || 'Project brief'} (${payload.scopeId})`;
    const target =
      channel === 'whatsapp'
        ? buildWhatsAppUrl(msg)
        : channel === 'gmail'
          ? buildGmailComposeUrl(subject, msg)
          : buildEmailUrl(subject, msg);
    if (!target.truncated) openExternalHandoff(target.url);
    setHandoffNote(target.truncated
      ? 'Reply too long to prefill. Paste the full reply into your message.'
      : 'If no draft opens, paste the reply into your message.');
    const result = await copyText(msg);
    setCopied(result === 'copied');
    setManualText(result === 'copied' ? null : msg);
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
            {hasQuestions
              ? 'Review what is in Launch vs Phase 2, then tap your answers below.'
              : 'Review what is in Launch vs Phase 2, then confirm and reply below.'}
          </p>
        </div>
        {mode === 'standalone' && onExitStandalone ? (
          <button type="button" className="btn btn--quiet btn--small" onClick={onExitStandalone}>
            Open BriefReady workspace
          </button>
        ) : null}
      </header>

      <ScopeBuckets payload={payload} />

      {payload.questions.length > 0 ? (
        <ol className="client-check__questions">
          {payload.questions.map((q, idx) => {
            const current = answers[q.id] ?? '';
            return (
              <li key={q.id} className="client-check__q">
                <p className="client-check__q-text">
                  <strong>{idx + 1}.</strong> {q.text}
                </p>
                <ClientAnswerInput q={q} idx={idx} current={current} typed={!!typed[q.id]}
                  setAnswer={(value, custom) => setAnswer(q.id, value, custom)} />
              </li>
            );
          })}
        </ol>
      ) : (
        <div className="client-check__zero">
          <p className="client-check__empty">{payload.assumptions?.length ? 'Please check the proposed choices above before confirming.' : 'No questions were included with this scope.'}</p>
          <button
            type="button"
            className={`client-check__opt${scopeConfirmed ? ' is-selected' : ''}`}
            aria-pressed={scopeConfirmed}
            onClick={() => {
              resetFeedback();
              setScopeConfirmed((prev) => !prev);
            }}
          >
            {scopeConfirmed ? '✓ Launch vs Phase 2 scope confirmed' : 'Confirm Launch vs Phase 2 scope'}
          </button>
        </div>
      )}

      {effectiveReplyText.trim() ? (
        <p className="client-check__reply-preview">
          <strong>Reply ready to send:</strong>
          <code>{effectiveReplyText.split('\n').map((line, index) => <span key={index}><br />{line}</span>)}</code>
        </p>
      ) : null}

      <div className="client-check__footer">
        <p className="client-check__count">
          {hasQuestions
            ? `${answeredCount} of ${payload.questions.length} answered`
            : scopeConfirmed
              ? 'Scope confirmed'
              : 'Tap above to confirm'}
        </p>
        <div className="client-check__actions">
          {mode === 'preview' && onUseReplyInApp ? (
            <button
              type="button"
              className="btn btn--primary"
              disabled={!replyText.trim()}
              onClick={() => onUseReplyInApp(replyText)}
            >
              Review &amp; merge reply in BriefReady
            </button>
          ) : null}
          <button
            type="button"
            className={mode === 'standalone' ? 'btn btn--primary' : 'btn btn--secondary'}
            data-done={copied ? 'true' : undefined}
            disabled={!effectiveReplyText.trim()}
            onClick={() => void handleCopyReply()}
          >
            {copied ? 'Copied confirmation' : 'Copy confirmation reply'}
          </button>
          <button
            type="button"
            className="btn btn--quiet"
            disabled={!effectiveReplyText.trim()}
            onClick={() => void handleSendVia('whatsapp')}
          >
            Send on WhatsApp
          </button>
          <button
            type="button"
            className="btn btn--quiet"
            disabled={!effectiveReplyText.trim()}
            onClick={() => void handleSendVia('gmail')}
          >
            Send via Gmail
          </button>
          <button
            type="button"
            className="btn btn--quiet"
            disabled={!effectiveReplyText.trim()}
            onClick={() => void handleSendVia('email')}
          >
            Email app
          </button>
        </div>
      </div>

      {handoffNote ? <p role="status">{handoffNote}</p> : null}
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

export function ScopeBuckets({ payload }: { payload: ClientSharePayload }) {
  return (
    <div className="client-check__buckets">
      {!!payload.assumptions?.length && <div className="client-check__bucket client-check__bucket--assumed">
        <p className="client-check__bucket-title">Proposed choices to confirm ({payload.assumptions.length})</p>
        <ul>{payload.assumptions.map((line, i) => <li key={i}>{line}</li>)}</ul>
      </div>}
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
  );
}

export function ClientAnswerInput({ q, idx, current, typed, setAnswer }: {
  q: ClientShareQuestion;
  idx: number;
  current: string;
  typed: boolean;
  setAnswer: (value: string, custom?: boolean) => void;
}) {
  return (
    <>
      {q.options.length > 0 ? (
        <div className="client-check__opts" role="group" aria-label={`Choices for question ${idx + 1}`}>
          {q.options.map((opt, optIdx) => {
            const pressed = !typed && current === opt;
            return (
              <button
                key={opt}
                type="button"
                className={`client-check__opt${pressed ? ' is-selected' : ''}`}
                aria-pressed={pressed}
                onClick={() => setAnswer(pressed ? '' : opt)}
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
        maxLength={8000}
        className="field-input client-check__custom"
        placeholder={q.options.length > 0 ? 'Or type your own answer…' : 'Type your answer…'}
        value={typed ? current : ''}
        onChange={(e) => setAnswer(e.target.value, true)}
      />
    </>
  );
}
