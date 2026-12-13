import { useState, type FormEvent } from 'react';
import { META, questionsMessage, type Draft, type Review } from '../engine';
import { copyText } from '../utils/clipboard';
import { buildEmailUrl, buildWhatsAppUrl, openExternalHandoff } from '../utils/handoff';
import { withViewTransition } from '../utils/motion';
import type { StoredAnsweredQuestion } from '../utils/storage';
import { EditorStepNav } from './EditorStepNav';
import { ExportIconCluster } from './ExportIcons';
import type { CopyFeedback } from './state';

const findingsHint = (n: number) => `${n} ${n === 1 ? 'finding' : 'findings'} to check`;

interface QuestionsProps {
  draft: Draft;
  review: Review;
  isStale: boolean;
  answeredQuestionIds?: string[];
  answeredQuestions?: StoredAnsweredQuestion[];
  hasAppliedReplies?: boolean;
  onEditQuestion: (id: string, text: string) => void;
  onToggleQuestion: (id: string) => void;
  onAddQuestion: (text: string) => void;
  onRemoveQuestion: (id: string) => void;
  onMoveQuestion: (id: string, delta: -1 | 1) => void;
  onCopyFeedback: (feedback: CopyFeedback) => void;
  onRecordSentQuestions?: (sourceDraft?: Draft) => void;
  onOpenReplyPanel?: () => void;
  onBackToBrief?: () => void;
  onNextToFindings?: () => void;
}

export function Questions({
  draft,
  review,
  isStale,
  answeredQuestionIds = [],
  answeredQuestions = [],
  hasAppliedReplies = false,
  onEditQuestion,
  onToggleQuestion,
  onAddQuestion,
  onRemoveQuestion,
  onMoveQuestion,
  onCopyFeedback,
  onRecordSentQuestions,
  onOpenReplyPanel,
  onBackToBrief,
  onNextToFindings,
}: QuestionsProps) {
  const [newQuestion, setNewQuestion] = useState('');
  const quotesById = new Map([...review.questions, ...(review.laterQuestions ?? [])].map((q) => [q.id, q.quotes]));

  const handleCopyMessage = async () => {
    const sourceDraft = draft;
    const msg = questionsMessage(sourceDraft, review);
    const res = await copyText(msg);
    if (res === 'copied') {
      onRecordSentQuestions?.(sourceDraft);
      onCopyFeedback({ kind: 'copied', targetLabel: 'Client questions copied', manualText: '' });
    } else {
      onCopyFeedback({ kind: 'manual', targetLabel: 'Client questions', manualText: msg });
    }
  };

  const handleSendVia = async (channel: 'whatsapp' | 'email') => {
    const sourceDraft = draft;
    const msg = questionsMessage(sourceDraft, review);
    const target =
      channel === 'whatsapp'
        ? buildWhatsAppUrl(msg)
        : buildEmailUrl(`Questions about ${draft.title || 'your project brief'}`, msg);
    let recorded = false;
    const recordOnce = () => {
      if (recorded) return;
      recorded = true;
      onRecordSentQuestions?.(sourceDraft);
    };
    if (!target.truncated) {
      openExternalHandoff(target.url);
      recordOnce();
    }
    const res = await copyText(msg);
    const label = channel === 'whatsapp' ? 'WhatsApp' : 'Email';
    if (res === 'copied') {
      recordOnce();
      onCopyFeedback({
        kind: 'copied',
        targetLabel: target.truncated
          ? `Questions copied. Too long to prefill. Paste them into ${label}.`
          : `Questions copied. Paste them into ${label} if no draft opens.`,
        manualText: '',
      });
    } else {
      onCopyFeedback({ kind: 'manual', targetLabel: `Client questions (${label})`, manualText: msg });
    }
  };

  const handleAddSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!newQuestion.trim()) return;
    onAddQuestion(newQuestion);
    setNewQuestion('');
  };

  const includedCount = draft.questions.filter((q) => q.included && q.text.trim()).length;
  const answeredOnlyRows = hasAppliedReplies
    ? answeredQuestions.filter((q) => q.text.trim() && !draft.questions.some((dq) => dq.id === q.id))
    : [];

  return (
    <section id="questions-section" className="result-section" aria-labelledby="questions-heading">
      <div className="pane-head">
        <h2 id="questions-heading" tabIndex={-1}>Client questions</h2>
        <div className="questions-head-actions">
          <span className="pane-head__meta">
            <span className="agate">{includedCount}</span> selected (max 7 by default)
          </span>
          <button
            type="button"
            className="btn btn--secondary btn--with-icons"
            disabled={isStale}
            onClick={handleCopyMessage}
          >
            <span>Copy as message</span>
            <ExportIconCluster kind="client" />
          </button>
          <button
            type="button"
            className="btn btn--quiet"
            disabled={isStale}
            onClick={() => void handleSendVia('whatsapp')}
          >
            WhatsApp
          </button>
          <button
            type="button"
            className="btn btn--quiet"
            disabled={isStale}
            onClick={() => void handleSendVia('email')}
          >
            Email
          </button>
          {onOpenReplyPanel ? (
            <button
              type="button"
              className="btn btn--secondary"
              disabled={isStale}
              onClick={onOpenReplyPanel}
            >
              Client reply
            </button>
          ) : null}
        </div>
      </div>

      <p className="section-intro">
        Ordered by scope and delivery impact so the client can reply directly in chat or email.
      </p>

      {answeredOnlyRows.length > 0 ? (
        <div className="reply-sent-status" role="region" aria-label="Answered client questions">
          <p className="send__label">Answered by client reply</p>
          <ul className="reply-sent-status__list">
            {answeredOnlyRows.map((q) => (
              <li key={q.id} className="reply-sent-status__row">
                <span className="reply-sent-status__text">
                  <strong>{q.decision ? META[q.decision].title : 'Sent question'}:</strong> {q.text}
                </span>
                <span className="tag-inline tag-inline--reply">Answered</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {draft.questions.length === 0 ? (
        <p className="section-intro">All 12 decisions are settled. No follow-up questions needed.</p>
      ) : (
        <ul className="question-list">
          {draft.questions.map((q, idx) => {
            const quotes = quotesById.get(q.id) ?? [];
            const topicTitle = q.decision ? META[q.decision].title : 'Added question';

            return (
              <li
                key={q.id}
                className={`question-row${q.included ? '' : ' question-row--excluded'}`}
              >
                <div className="question-row__top">
                  <div className="question-row__meta">
                    <label className="check-target-inline">
                      <input
                        id={`q-include-${q.id}`}
                        name={`q-include-${q.id}`}
                        type="checkbox"
                        className="checklist-row__check"
                        checked={q.included}
                        onChange={() => onToggleQuestion(q.id)}
                      />
                      <span>Include</span>
                    </label>
                    {q.tier ? <span className={`tier-tag tier-tag--${q.tier}`}>{q.tier}</span> : null}
                    <strong>{topicTitle}</strong>
                    {hasAppliedReplies ? (
                      answeredQuestionIds.includes(q.id) ? (
                        <span className="tag-inline tag-inline--reply">Answered</span>
                      ) : q.included ? (
                        <span className="tag-inline">Still open</span>
                      ) : null
                    ) : null}
                    {q.edited ? <span className="tag-inline tag-inline--edited">Edited by you</span> : null}
                  </div>

                  <div className="question-row__controls">
                    {q.edited ? (
                      <button
                        type="button"
                        className="btn btn--quiet"
                        aria-label={`Reset "${topicTitle}" question`}
                        onClick={() => onEditQuestion(q.id, q.original)}
                      >
                        Reset
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn--quiet"
                      disabled={idx === 0}
                      aria-label={`Move "${topicTitle}" question up`}
                      onClick={() => withViewTransition(() => onMoveQuestion(q.id, -1))}
                    >
                      Up
                    </button>
                    <button
                      type="button"
                      className="btn btn--quiet"
                      disabled={idx === draft.questions.length - 1}
                      aria-label={`Move "${topicTitle}" question down`}
                      onClick={() => withViewTransition(() => onMoveQuestion(q.id, 1))}
                    >
                      Down
                    </button>
                    {q.added ? (
                      <button
                        type="button"
                        className="btn btn--quiet"
                        aria-label={`Remove "${topicTitle}" question`}
                        onClick={() => onRemoveQuestion(q.id)}
                      >
                        Remove
                      </button>
                    ) : null}
                  </div>
                </div>

                <label htmlFor={`q-edit-${q.id}`} className="visually-hidden">
                  Question text for {topicTitle}
                </label>
                <textarea
                  id={`q-edit-${q.id}`}
                  className="field-textarea field-textarea--compact question-row__textarea"
                  rows={Math.max(2, Math.ceil(q.text.length / 40))}
                  value={q.text}
                  onChange={(e) => onEditQuestion(q.id, e.target.value)}
                />

                {quotes.length > 0 ? (
                  <p className="question-quotes">
                    Cites: {quotes.map((qt) => `"${qt}"`).join(', ')}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <form className="add-form" onSubmit={handleAddSubmit}>
        <label htmlFor="add-question-input" className="visually-hidden">
          Add custom client question
        </label>
        <input
          id="add-question-input"
          type="text"
          className="field-input"
          placeholder="Add another question for the client…"
          value={newQuestion}
          onChange={(e) => setNewQuestion(e.target.value)}
        />
        <button type="submit" className="btn btn--secondary" disabled={!newQuestion.trim()}>
          Add question
        </button>
      </form>

      {onNextToFindings ? (
        <EditorStepNav
          step={3}
          back={onBackToBrief ? { label: 'Back to checklist', onClick: onBackToBrief } : undefined}
          next={{ label: 'Next: Findings', onClick: onNextToFindings }}
          hint={findingsHint(review.findings.filter((f) => !f.dismissed).length)}
        />
      ) : null}
    </section>
  );
}
