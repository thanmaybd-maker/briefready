import { useEffect, useRef, useState, type FormEvent } from 'react';
import { sameReplyText, type Conversation, type Draft } from '../engine';
import { MAX_REQUEST_CHARS } from './state';

interface ReplyPanelProps {
  draft?: Draft;
  conversation?: Conversation | null;
  exampleReply?: string | null;
  onCheckReply: (replyText: string, meta?: { isExample?: boolean; scopeId?: string }) => void;
  onCancel: () => void;
}

export function ReplyPanel({ draft, conversation = null, exampleReply = null, onCheckReply, onCancel }: ReplyPanelProps) {
  const [text, setText] = useState('');
  const [isExample, setIsExample] = useState(false);
  const [attemptedEmpty, setAttemptedEmpty] = useState(false);
  const [selectedScopeId, setSelectedScopeId] = useState('');
  const [attemptedMissingScope, setAttemptedMissingScope] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.querySelector('.device-check, .saved-briefs')) return;
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  const trimmed = text.trim();
  const tooLong = text.length > MAX_REQUEST_CHARS;
  const sendsList = [
    ...(draft?.sentScopeId && draft.sentQuestions
      ? [{ sentScopeId: draft.sentScopeId, count: draft.sentQuestions.length }]
      : []),
    ...(draft?.previousSends ?? []).map((p) => ({ sentScopeId: p.sentScopeId, count: p.sentQuestions.length })),
  ].filter((item, idx, arr) => arr.findIndex((x) => x.sentScopeId === item.sentScopeId) === idx);
  const hasExplicitScope = /\[Scope\s+#[0-9A-F]{4}\]/i.test(trimmed);
  const hasStandaloneLetters = trimmed.length > 0 && (() => {
    const stripped = trimmed
      .replace(/\b(?:and|then|also|ok(?:ay)?|sure|yes|thanks?|thank\s+you|thx|ty|regards|cheers|done|here|you|go|answers?|options?|picks?|choices?|my|are|is|for|the|questions?|pls|please|hi|hello|hey|sir|madam|bhaiya|ji)\b/gi, ' ')
      .replace(/[\s,;/&|.!?:()[\]\-–—+*]/g, ' ');
    const tokens = stripped.trim().split(/\s+/).filter(Boolean);
    return tokens.length >= 2 && tokens.every((t) => /^[A-H]$/i.test(t));
  })();
  const hasUnmarkedNumbering =
    /(?:^|\s)(?:(?:q(?:uestion)?|no\.?|#)\s*)?\d+\s*[-–—.:)]?\s*[A-H]\b|^\s*(?:(?:q(?:uestion)?|no\.?|#)\s*)?\d+\s*[.):]/im.test(trimmed) ||
    hasStandaloneLetters;
  const isDuplicateReply = Boolean(conversation?.replies.some((r) => sameReplyText(r.text, trimmed)));
  const needsScopeChoice = Boolean(
    !isDuplicateReply &&
      draft?.previousSends &&
      draft.previousSends.length > 0 &&
      sendsList.length > 1 &&
      hasUnmarkedNumbering &&
      !hasExplicitScope,
  );

  const handleTryExample = () => {
    if (!exampleReply) return;
    setText(exampleReply);
    setIsExample(true);
    setAttemptedEmpty(false);
    setAttemptedMissingScope(false);
    inputRef.current?.focus();
  };

  const submitReply = () => {
    if (needsScopeChoice && !selectedScopeId) {
      setAttemptedMissingScope(true);
      return;
    }
    const payload = tooLong ? text.slice(0, MAX_REQUEST_CHARS) : text;
    if (isExample || selectedScopeId) {
      onCheckReply(payload, {
        ...(isExample ? { isExample: true } : {}),
        ...(selectedScopeId ? { scopeId: selectedScopeId } : {}),
      });
    } else {
      onCheckReply(payload);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!trimmed) {
      setAttemptedEmpty(true);
      inputRef.current?.focus();
      return;
    }
    submitReply();
  };

  return (
    <section className="reply-panel pane-sheet" role="dialog" aria-modal="false" aria-labelledby="reply-panel-heading">
      <header className="reply-panel__head">
        <div>
          <h2 id="reply-panel-heading" className="reply-panel__title">Paste client reply</h2>
          <p className="reply-panel__sub">
            Works with WhatsApp copies, numbered email answers, or short notes. Nothing changes until you confirm.
          </p>
        </div>
        <button type="button" className="btn btn--quiet" onClick={onCancel}>
          Cancel
        </button>
      </header>

      <form className="reply-panel__form" onSubmit={handleSubmit}>
        <label htmlFor="reply-paste-input" className="composer__label">
          Paste the client&apos;s reply — WhatsApp, email or chat
        </label>
        <textarea
          ref={inputRef}
          id="reply-paste-input"
          className="field-textarea reply-panel__textarea"
          dir="auto"
          rows={6}
          placeholder="Example:&#10;1. 5 pages is fine&#10;2. Go with 20 Dec, the Instagram date was wrong&#10;3. No card payments, UPI only"
          value={text}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && trimmed) {
              e.preventDefault();
              submitReply();
            }
          }}
          onChange={(e) => {
            const next = e.target.value;
            setText(next);
            if (!next.trim()) setIsExample(false);
            else {
              setAttemptedEmpty(false);
              if (exampleReply && next !== exampleReply) setIsExample(false);
            }
          }}
        />
        {isExample && trimmed ? (
          <p className="reply-panel__example-note" role="status">
            Example reply, not from your client
          </p>
        ) : null}
        {needsScopeChoice ? (
          <div className="reply-panel__scope-pick">
            <label htmlFor="reply-scope-select" className="composer__label">
              Which message did they answer?
            </label>
            <select
              id="reply-scope-select"
              className="field-select"
              value={selectedScopeId}
              onChange={(e) => {
                setSelectedScopeId(e.target.value);
                setAttemptedMissingScope(false);
              }}
            >
              <option value="">Choose a sent message version…</option>
              {sendsList.map((s) => (
                <option key={s.sentScopeId} value={s.sentScopeId}>
                  Scope {s.sentScopeId} ({s.count} {s.count === 1 ? 'question' : 'questions'})
                </option>
              ))}
            </select>
            {attemptedMissingScope ? (
              <p className="reply-panel__hint" role="alert">
                Select which sent message the client replied to before checking.
              </p>
            ) : null}
          </div>
        ) : null}
        {!trimmed ? (
          <p className="reply-panel__hint" role={attemptedEmpty ? 'alert' : undefined}>
            {attemptedEmpty
              ? 'Paste a non-empty reply before checking.'
              : 'Paste the client’s message above, then click Check reply.'}
          </p>
        ) : null}
        {tooLong ? (
          <p className="reply-panel__hint" role="alert">
            Replies longer than {MAX_REQUEST_CHARS.toLocaleString('en-US')} characters will be checked using the first {MAX_REQUEST_CHARS.toLocaleString('en-US')} characters.
          </p>
        ) : null}
        <div className="reply-panel__actions">
          <button type="submit" className="btn btn--primary" disabled={!trimmed}>
            Check reply
          </button>
          {!trimmed && exampleReply ? (
            <button type="button" className="btn btn--secondary" onClick={handleTryExample}>
              Try an example reply
            </button>
          ) : null}
          <button type="button" className="btn btn--quiet" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </form>
    </section>
  );
}
