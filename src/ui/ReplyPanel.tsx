import { useEffect, useRef, useState, type FormEvent } from 'react';
import { MAX_REQUEST_CHARS } from './state';

interface ReplyPanelProps {
  exampleReply?: string | null;
  onCheckReply: (replyText: string, meta?: { isExample?: boolean }) => void;
  onCancel: () => void;
}

export function ReplyPanel({ exampleReply = null, onCheckReply, onCancel }: ReplyPanelProps) {
  const [text, setText] = useState('');
  const [isExample, setIsExample] = useState(false);
  const [attemptedEmpty, setAttemptedEmpty] = useState(false);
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

  const handleTryExample = () => {
    if (!exampleReply) return;
    setText(exampleReply);
    setIsExample(true);
    setAttemptedEmpty(false);
    inputRef.current?.focus();
  };

  const submitReply = () => {
    const payload = tooLong ? text.slice(0, MAX_REQUEST_CHARS) : text;
    if (isExample) onCheckReply(payload, { isExample: true });
    else onCheckReply(payload);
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
