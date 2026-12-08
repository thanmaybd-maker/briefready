import { useState, type FormEvent } from 'react';
import { META, questionsMessage, type Draft, type Review } from '../engine';
import { copyText } from '../utils/clipboard';
import { withViewTransition } from '../utils/motion';
import { ExportIconCluster } from './ExportIcons';
import type { CopyFeedback } from './state';

interface QuestionsProps {
  draft: Draft;
  review: Review;
  isStale: boolean;
  onEditQuestion: (id: string, text: string) => void;
  onToggleQuestion: (id: string) => void;
  onAddQuestion: (text: string) => void;
  onRemoveQuestion: (id: string) => void;
  onMoveQuestion: (id: string, delta: -1 | 1) => void;
  onCopyFeedback: (feedback: CopyFeedback) => void;
  onBackToBrief?: () => void;
  onNextToFindings?: () => void;
}

export function Questions({
  draft,
  review,
  isStale,
  onEditQuestion,
  onToggleQuestion,
  onAddQuestion,
  onRemoveQuestion,
  onMoveQuestion,
  onCopyFeedback,
  onBackToBrief,
  onNextToFindings,
}: QuestionsProps) {
  const [newQuestion, setNewQuestion] = useState('');
  const quotesById = new Map([...review.questions, ...(review.laterQuestions ?? [])].map((q) => [q.id, q.quotes]));

  const handleCopyMessage = async () => {
    const msg = questionsMessage(draft);
    const res = await copyText(msg);
    if (res === 'copied') {
      onCopyFeedback({ kind: 'copied', targetLabel: 'Client questions copied', manualText: '' });
    } else {
      onCopyFeedback({ kind: 'manual', targetLabel: 'Client questions', manualText: msg });
    }
  };

  const handleAddSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!newQuestion.trim()) return;
    onAddQuestion(newQuestion);
    setNewQuestion('');
  };

  const includedCount = draft.questions.filter((q) => q.included).length;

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
        </div>
      </div>

      <p className="section-intro">
        Ordered by scope and delivery impact so the client can reply directly in chat or email.
      </p>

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
                  className="field-textarea field-textarea--compact"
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
        <button type="submit" className="btn btn--secondary">
          Add question
        </button>
      </form>

      {onBackToBrief || onNextToFindings ? (
        <nav className="editor-step-nav" aria-label="Full editor steps">
          {onBackToBrief ? (
            <button type="button" className="btn btn--quiet" onClick={onBackToBrief}>
              <span aria-hidden="true">←</span> Back to brief
            </button>
          ) : null}
          {onNextToFindings ? (
            <button type="button" className="btn btn--secondary" onClick={onNextToFindings}>
              Next: Findings <span aria-hidden="true">→</span>
            </button>
          ) : null}
        </nav>
      ) : null}
    </section>
  );
}
