import { useEffect, useMemo, useRef, useState } from 'react';
import {
  META,
  TO_BE_CONFIRMED,
  type ChangeKind,
  type Draft,
  type EditChoice,
  type ReplyAnalysis,
  type ReplyChange,
  type SourceSpan,
} from '../engine';
import type { StoredAppliedReply } from '../utils/storage';
import { buildDocumentRuns, type DocumentSpanInput } from '../utils/ledgerRuns';
import { prefersReducedMotion } from '../utils/motion';

interface ReplyReviewProps {
  requestText: string;
  draft: Draft;
  analysis: ReplyAnalysis;
  appliedReplies: StoredAppliedReply[];
  isExampleReply?: boolean;
  onApply: (acceptedIds: string[], choices: Record<string, EditChoice>) => void;
  onCancel: () => void;
}

function statusChipText(change: ReplyChange, questionNumById: Map<string, number>): string {
  switch (change.kind) {
    case 'answers': {
      const qNum = change.answersQuestionId ? questionNumById.get(change.answersQuestionId) : undefined;
      return qNum ? `Answers question ${qNum}` : 'Answers question';
    }
    case 'resolves':
      return 'Resolves conflict';
    case 'adds':
      return 'New request';
    case 'removes':
      return 'Removes';
    case 'changes':
      return 'Changes value';
    case 'defers':
      return 'Moves to later';
    case 'unclear':
      return 'Unclear';
    case 'restates':
      return 'Already in brief';
  }
}

function spanLabelForKind(kind: ChangeKind): DocumentSpanInput['label'] {
  if (kind === 'resolves' || kind === 'changes') return 'conflict';
  if (kind === 'unclear') return 'unclear';
  return 'confirmed';
}

function relevantRequestQuotes(c: ReplyChange): SourceSpan[] {
  const req = c.before.quotes.filter((q) => q.doc === 'request');
  if (c.kind !== 'defers') return req;
  const words = (c.after.value ?? '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);
  if (words.length === 0) return [];
  return req.filter((q) => words.some((w) => q.text.toLowerCase().includes(w)));
}

export function ReplyReview({
  requestText,
  draft,
  analysis,
  appliedReplies,
  isExampleReply = false,
  onApply,
  onCancel,
}: ReplyReviewProps) {
  const customAnswers = analysis.customAnswers ?? [];
  const [accepted, setAccepted] = useState<Record<string, boolean>>(() => ({
    ...Object.fromEntries(analysis.changes.map((c) => [c.id, c.defaultAccept])),
    ...Object.fromEntries(customAnswers.map((ca) => [ca.id, true])),
  }));
  const [choices, setChoices] = useState<Record<string, EditChoice>>(() =>
    Object.fromEntries(
      analysis.changes.filter((c) => c.touchesEditedField).map((c) => [c.id, 'keep-mine' as EditChoice]),
    ),
  );
  const [activeChangeId, setActiveChangeId] = useState<string | null>(null);
  const [activeDoc, setActiveDoc] = useState<{ doc: 'request' | 'reply'; start: number; end: number } | null>(null);
  const [mobileDocView, setMobileDocView] = useState<{
    doc: 'request' | 'reply';
    changeId: string;
    start: number;
    end: number;
  } | null>(null);
  const [showEarlier, setShowEarlier] = useState(false);
  const [applying, setApplying] = useState(false);
  const applyingRef = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    setAccepted({
      ...Object.fromEntries(analysis.changes.map((c) => [c.id, c.defaultAccept])),
      ...Object.fromEntries(customAnswers.map((ca) => [ca.id, true])),
    });
    setChoices(
      Object.fromEntries(
        analysis.changes.filter((c) => c.touchesEditedField).map((c) => [c.id, 'keep-mine' as EditChoice]),
      ),
    );
    setActiveChangeId(analysis.changes[0]?.id ?? customAnswers[0]?.id ?? null);
    setActiveDoc(null);
    setMobileDocView(null);
    setApplying(false);
    applyingRef.current = false;
    headingRef.current?.focus();
  }, [analysis]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.querySelector('.device-check, .saved-briefs')) return;
        e.preventDefault();
        if (mobileDocView) {
          const returnId = `reply-change-${mobileDocView.changeId}`;
          setMobileDocView(null);
          window.requestAnimationFrame(() => document.getElementById(returnId)?.focus());
        } else {
          onCancel();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileDocView, onCancel]);

  const questionNumById = useMemo(() => {
    const map = new Map<string, number>();
    const ids =
      draft.sentQuestionIds ??
      draft.questions.filter((q) => q.included && q.text.trim()).map((q) => q.id);
    ids.forEach((id, i) => map.set(id, i + 1));
    return map;
  }, [draft.questions, draft.sentQuestionIds]);

  const requestSpanInputs = useMemo<DocumentSpanInput[]>(() => {
    const out: DocumentSpanInput[] = [];
    for (const c of analysis.changes) {
      for (const q of relevantRequestQuotes(c)) {
        out.push({
          itemId: c.id,
          start: q.start,
          end: q.end,
          label: spanLabelForKind(c.kind),
          title: META[c.decision].title,
        });
      }
    }
    return out;
  }, [analysis.changes]);

  const replySpanInputs = useMemo<DocumentSpanInput[]>(() => {
    const out: DocumentSpanInput[] = [];
    for (const c of analysis.changes) {
      for (const q of c.quotes) {
        out.push({
          itemId: c.id,
          start: q.start,
          end: q.end,
          label: spanLabelForKind(c.kind),
          title: META[c.decision].title,
        });
      }
    }
    for (const ca of customAnswers) {
      out.push({
        itemId: ca.id,
        start: ca.quote.start,
        end: ca.quote.end,
        label: 'confirmed',
        title: ca.text,
      });
    }
    analysis.unmatched.forEach((u, i) => {
      out.push({
        itemId: `unmatched-${i}`,
        start: u.start,
        end: u.end,
        label: 'unmatched',
        title: 'Not matched to a question',
      });
    });
    return out;
  }, [analysis.changes, analysis.unmatched, customAnswers]);

  const requestRuns = useMemo(
    () => buildDocumentRuns(requestText, requestSpanInputs),
    [requestText, requestSpanInputs],
  );
  const replyRuns = useMemo(
    () => buildDocumentRuns(analysis.text, replySpanInputs),
    [analysis.text, replySpanInputs],
  );

  const highlightInColumn = (doc: 'request' | 'reply', changeId: string, start: number, end: number) => {
    setActiveChangeId(changeId);
    setActiveDoc({ doc, start, end });
    window.requestAnimationFrame(() => {
      const targetId = doc === 'request' ? 'reply-req-active-span' : 'reply-rep-active-span';
      const el = document.getElementById(targetId);
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: prefersReducedMotion() ? 'instant' : 'smooth', block: 'center' });
      }
    });
  };

  const focusChangeCard = (itemId: string) => {
    setActiveChangeId(itemId);
    window.requestAnimationFrame(() => {
      const el = document.getElementById(`reply-change-${itemId}`);
      if (el) {
        if (typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ behavior: prefersReducedMotion() ? 'instant' : 'smooth', block: 'nearest' });
        }
        el.focus();
      }
    });
  };

  if (analysis.duplicateOf !== undefined) {
    const earlier = appliedReplies.find((r) => r.replyIndex === analysis.duplicateOf);
    return (
      <section className="reply-review pane-sheet" aria-labelledby="reply-review-heading">
        <header className="reply-review__head">
          <div>
            <h2 id="reply-review-heading" ref={headingRef} tabIndex={-1} className="reply-review__title">
              Client reply already checked
            </h2>
          </div>
          <button type="button" className="btn btn--quiet" onClick={onCancel}>
            Close
          </button>
        </header>
        <div className="reply-duplicate-banner" role="status">
          <p className="reply-duplicate-banner__title">
            This reply is already merged (Reply {analysis.duplicateOf}).
          </p>
          <p className="reply-duplicate-banner__sub">
            Nothing will be applied again. You can inspect what Reply {analysis.duplicateOf} changed or paste a newer reply.
          </p>
          {earlier ? (
            <button
              type="button"
              className="btn btn--link"
              aria-expanded={showEarlier}
              onClick={() => setShowEarlier((prev) => !prev)}
            >
              {showEarlier ? `Hide Reply ${earlier.replyIndex} changes` : `See Reply ${earlier.replyIndex} changes`}
            </button>
          ) : null}
        </div>
        {showEarlier && earlier ? (
          <ul className="reply-earlier-list">
            {earlier.summaries.length === 0 ? (
              <li>
                {earlier.analysis.scopeConfirmation
                  ? `Client confirmed scope ${earlier.analysis.scopeConfirmation}.`
                  : `No brief fields were changed by Reply ${earlier.replyIndex}.`}
              </li>
            ) : (
              earlier.summaries.map((s) => (
                <li key={s.id}>
                  <strong>{META[s.decision].title}:</strong>{' '}
                  {s.kind === 'defers'
                    ? `Moved “${s.afterValue ?? TO_BE_CONFIRMED}” to Later (phase 2)`
                    : s.kind === 'removes'
                      ? `Removed “${s.afterValue ?? s.beforeValue ?? TO_BE_CONFIRMED}”`
                      : s.kind === 'adds'
                        ? `Added “${s.afterValue ?? TO_BE_CONFIRMED}”`
                        : `${s.beforeValue ?? TO_BE_CONFIRMED} → ${s.afterValue ?? TO_BE_CONFIRMED}`}
                </li>
              ))
            )}
          </ul>
        ) : null}
        <footer className="reply-review__foot">
          <button type="button" className="btn btn--quiet" onClick={onCancel}>
            Back to brief
          </button>
        </footer>
      </section>
    );
  }

  const selectableChanges = analysis.changes.filter((c) => c.kind !== 'restates');
  const selectableIds = [...selectableChanges.map((c) => c.id), ...customAnswers.map((ca) => ca.id)];
  const acceptedIds = selectableIds.filter((id) => accepted[id]);
  const allSelectableChecked =
    selectableIds.length >= 2 && acceptedIds.length === selectableIds.length;

  const handleToggleAll = () => {
    const nextVal = !allSelectableChecked;
    setAccepted((prev) => {
      const next = { ...prev };
      for (const id of selectableIds) next[id] = nextVal;
      return next;
    });
  };

  const handleApplyClick = () => {
    if (applyingRef.current || acceptedIds.length === 0) return;
    applyingRef.current = true;
    setApplying(true);
    onApply(acceptedIds, choices);
  };

  const renderDocRuns = (
    runs: ReturnType<typeof buildDocumentRuns>,
    doc: 'request' | 'reply',
  ) =>
    runs.map((run) => {
      if (run.isSpeaker) {
        return (
          <span key={run.key} className="ledger-speaker">
            {run.text}
          </span>
        );
      }
      if (!run.label || run.itemIds.length === 0) {
        return <span key={run.key}>{run.text}</span>;
      }
      const isSelected = Boolean(
        (activeDoc?.doc === doc && run.start >= activeDoc.start && run.end <= activeDoc.end) ||
          (activeChangeId && run.itemIds.includes(activeChangeId)),
      );
      const anchorId =
        activeDoc?.doc === doc && run.start === activeDoc.start
          ? doc === 'request'
            ? 'reply-req-active-span'
            : 'reply-rep-active-span'
          : undefined;
      return (
        <span
          key={run.key}
          id={anchorId}
          role="button"
          tabIndex={0}
          className="quote-btn"
          aria-label={`Highlight ${run.titles.join(', ')}: ${run.text}`}
          aria-pressed={isSelected}
          onClick={() => focusChangeCard(run.itemIds[0]!)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              focusChangeCard(run.itemIds[0]!);
            }
          }}
        >
          <mark
            className={`quote-mark quote-mark--${run.label}${isSelected ? ' quote-mark--active' : ''}`}
          >
            {run.text}
          </mark>
        </span>
      );
    });

  return (
    <section className="reply-review pane-sheet" aria-labelledby="reply-review-heading">
      <header className="reply-review__head">
        <div>
          <h2 id="reply-review-heading" ref={headingRef} tabIndex={-1} className="reply-review__title">
            Review changes from Reply {analysis.replyIndex}
          </h2>
          <p className="reply-review__sub">
            {analysis.changes.length + customAnswers.length} proposed{' '}
            {analysis.changes.length + customAnswers.length === 1 ? 'change' : 'changes'}
            {analysis.unmatched.length > 0 ? ` · ${analysis.unmatched.length} unmatched` : ''}. Accept what looks right; your manual edits stay safe.
          </p>
        </div>
        <button type="button" className="btn btn--quiet" onClick={onCancel}>
          Cancel
        </button>
      </header>

      {analysis.scopeMismatch ? (
        <p className="reply-panel__example-note" role="alert">
          This scope reference does not match the last questions shared from this brief. No changes applied.
          Open the matching saved brief or ask the client to answer the latest link.
        </p>
      ) : null}

      {isExampleReply ? (
        <p className="reply-panel__example-note" role="status">
          Example reply preview — not from your client. Click Apply to test the merge (you can Undo anytime).
        </p>
      ) : null}

      {mobileDocView ? (
        <div className="reply-mobile-sheet" role="region" aria-label={mobileDocView.doc === 'request' ? 'Original request quote' : 'Client reply quote'}>
          <div className="reply-mobile-sheet__head">
            <h3 className="reply-col__title">
              {mobileDocView.doc === 'request' ? 'Original request' : `Client reply ${analysis.replyIndex}`}
            </h3>
            <button
              type="button"
              className="btn btn--primary btn--small"
              onClick={() => {
                const targetId = `reply-change-${mobileDocView.changeId}`;
                setMobileDocView(null);
                window.requestAnimationFrame(() => document.getElementById(targetId)?.focus());
              }}
            >
              Back to changes
            </button>
          </div>
          <p className="proof-text" dir="auto">
            {renderDocRuns(
              mobileDocView.doc === 'request' ? requestRuns : replyRuns,
              mobileDocView.doc,
            )}
          </p>
        </div>
      ) : (
        <div className="reply-review__grid">
          <section className="reply-review__col reply-review__col--request" aria-labelledby="reply-orig-heading">
            <h3 id="reply-orig-heading" className="reply-col__title">Original request</h3>
            <p className="proof-text" dir="auto">
              {renderDocRuns(requestRuns, 'request')}
            </p>
          </section>

          <section className="reply-review__col reply-review__col--changes" aria-labelledby="reply-changes-heading">
            <div className="reply-col__head">
              <h3 id="reply-changes-heading" className="reply-col__title">Changes</h3>
              {selectableIds.length >= 2 ? (
                <button
                  type="button"
                  className="btn btn--link btn--small"
                  onClick={handleToggleAll}
                >
                  {allSelectableChecked ? 'Clear all' : 'Select all'}
                </button>
              ) : null}
            </div>
            {analysis.changes.length === 0 && customAnswers.length === 0 ? (
              <p className="reply-empty-note">
                No automatic decision updates matched this reply. Review any unmatched client lines below.
              </p>
            ) : (
              <ul className="reply-change-list">
                {customAnswers.map((ca) => (
                  <li
                    key={ca.id}
                    id={`reply-change-${ca.id}`}
                    tabIndex={-1}
                    className={`reply-change-card reply-change-card--answers${activeChangeId === ca.id ? ' reply-change-card--selected' : ''}`}
                  >
                    <div className="reply-change-card__top">
                      <label className="reply-change-card__toggle">
                        <input
                          id={`accept-change-${ca.id}`}
                          type="checkbox"
                          className="checklist-row__check"
                          checked={Boolean(accepted[ca.id])}
                          onChange={(e) =>
                            setAccepted((prev) => ({ ...prev, [ca.id]: e.target.checked }))
                          }
                        />
                        <strong>{ca.text}</strong>
                      </label>
                      <span className="reply-kind-chip reply-kind-chip--answers">Question answer</span>
                    </div>
                    <div className="reply-change-diff">
                      <span className="reply-change-diff__after">
                        <span className="reply-change-diff__label">Answer:</span> {ca.answer}
                      </span>
                    </div>
                    <div className="reply-change-quotes">
                      <button
                        type="button"
                        className="quote-pill-btn"
                        onClick={() => highlightInColumn('reply', ca.id, ca.quote.start, ca.quote.end)}
                      >
                        “{ca.quote.text}” (in reply)
                      </button>
                    </div>
                    <div className="reply-mobile-doc-btns">
                      <button
                        type="button"
                        className="btn btn--link btn--small"
                        onClick={() => {
                          setActiveChangeId(ca.id);
                          setActiveDoc({ doc: 'reply', start: ca.quote.start, end: ca.quote.end });
                          setMobileDocView({
                            doc: 'reply',
                            changeId: ca.id,
                            start: ca.quote.start,
                            end: ca.quote.end,
                          });
                        }}
                      >
                        Show in reply
                      </button>
                    </div>
                  </li>
                ))}
                {analysis.changes.map((c) => {
                  const isRestates = c.kind === 'restates';
                  const isChecked = !isRestates && Boolean(accepted[c.id]);
                  const isSelected = activeChangeId === c.id;
                  const choice = choices[c.id] ?? 'keep-mine';
                  const chip = statusChipText(c, questionNumById);
                  const currentField = draft.fields.find((f) => f.key === c.decision);
                  const replacesAiGuess = Boolean(
                    currentField &&
                      currentField.decidedByAi &&
                      !currentField.manualAnswer &&
                      !currentField.customWording &&
                      !c.touchesEditedField &&
                      c.kind !== 'unclear' &&
                      c.kind !== 'restates',
                  );
                  const reqQuotes = relevantRequestQuotes(c);
                  const reqQuote = reqQuotes[0];
                  const repQuote = c.quotes[0];

                  return (
                    <li
                      key={c.id}
                      id={`reply-change-${c.id}`}
                      tabIndex={-1}
                      className={`reply-change-card reply-change-card--${c.kind}${isSelected ? ' reply-change-card--selected' : ''}`}
                    >
                      <div className="reply-change-card__top">
                        <label className="reply-change-card__toggle">
                          <input
                            id={`accept-change-${c.id}`}
                            type="checkbox"
                            className="checklist-row__check"
                            checked={isChecked}
                            disabled={isRestates}
                            onChange={(e) =>
                              setAccepted((prev) => ({ ...prev, [c.id]: e.target.checked }))
                            }
                          />
                          <strong>{META[c.decision].title}</strong>
                        </label>
                        <span className={`reply-kind-chip reply-kind-chip--${c.kind}`}>{chip}</span>
                      </div>

                      {c.kind === 'defers' ? (
                        <div className="reply-change-diff reply-change-diff--defer">
                          <span className="reply-change-diff__after">
                            <span className="reply-change-diff__label">Move to later:</span>{' '}
                            {c.after.value ?? TO_BE_CONFIRMED}
                            <span className="tag-inline">Later (phase 2)</span>
                          </span>
                        </div>
                      ) : (
                        <div className="reply-change-diff">
                          <span className="reply-change-diff__before">
                            <span className="reply-change-diff__label">Before:</span>{' '}
                            {c.before.value ?? TO_BE_CONFIRMED}
                            {replacesAiGuess ? (
                              <span className="tag-inline">Replaces AI suggestion</span>
                            ) : null}
                          </span>
                          <span className="reply-change-diff__arrow" aria-hidden="true">→</span>
                          <span className="reply-change-diff__after">
                            <span className="reply-change-diff__label">After:</span>{' '}
                            {c.after.value ?? TO_BE_CONFIRMED}
                            {c.after.phase === 'later' ? (
                              <span className="tag-inline">Later (phase 2)</span>
                            ) : null}
                          </span>
                        </div>
                      )}

                      <p className="reply-change-card__reason">{c.reason}</p>

                      {c.quotes.length > 0 || reqQuote ? (
                        <div className="reply-change-quotes">
                          {c.quotes.map((q) => (
                            <button
                              key={`${q.start}-${q.end}`}
                              type="button"
                              className="quote-pill-btn"
                              onClick={() => highlightInColumn('reply', c.id, q.start, q.end)}
                            >
                              “{q.text}” (in reply)
                            </button>
                          ))}
                          {reqQuotes.map((q) => (
                            <button
                              key={`req-${q.start}-${q.end}`}
                              type="button"
                              className="quote-pill-btn"
                              onClick={() => highlightInColumn('request', c.id, q.start, q.end)}
                            >
                              “{q.text}” (in request)
                            </button>
                          ))}
                        </div>
                      ) : null}

                      <div className="reply-mobile-doc-btns">
                        {repQuote ? (
                          <button
                            type="button"
                            className="btn btn--link btn--small"
                            onClick={() => {
                              setActiveChangeId(c.id);
                              setActiveDoc({ doc: 'reply', start: repQuote.start, end: repQuote.end });
                              setMobileDocView({
                                doc: 'reply',
                                changeId: c.id,
                                start: repQuote.start,
                                end: repQuote.end,
                              });
                            }}
                          >
                            Show in reply
                          </button>
                        ) : null}
                        {reqQuote ? (
                          <button
                            type="button"
                            className="btn btn--link btn--small"
                            onClick={() => {
                              setActiveChangeId(c.id);
                              setActiveDoc({ doc: 'request', start: reqQuote.start, end: reqQuote.end });
                              setMobileDocView({
                                doc: 'request',
                                changeId: c.id,
                                start: reqQuote.start,
                                end: reqQuote.end,
                              });
                            }}
                          >
                            Show in request
                          </button>
                        ) : null}
                      </div>

                      {c.touchesEditedField && isChecked ? (
                        <fieldset className="reply-edit-choice">
                          <legend>You edited {META[c.decision].title}</legend>
                          <label className="reply-edit-choice__opt">
                            <input
                              type="radio"
                              name={`edit-choice-${c.id}`}
                              value="keep-mine"
                              checked={choice === 'keep-mine'}
                              onChange={() =>
                                setChoices((prev) => ({ ...prev, [c.id]: 'keep-mine' }))
                              }
                            />
                            <span>Keep my wording</span>
                          </label>
                          <label className="reply-edit-choice__opt">
                            <input
                              type="radio"
                              name={`edit-choice-${c.id}`}
                              value="use-client"
                              checked={choice === 'use-client'}
                              onChange={() =>
                                setChoices((prev) => ({ ...prev, [c.id]: 'use-client' }))
                              }
                            />
                            <span>Use client&apos;s answer</span>
                          </label>
                        </fieldset>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}

            {analysis.unmatched.length > 0 ? (
              <div className="reply-unmatched" role="region" aria-label="Not matched to a question">
                <h4 className="reply-unmatched__title">Not matched to a question</h4>
                <p className="reply-unmatched__hint">
                  Shown verbatim so nothing in the client&apos;s reply is hidden.
                </p>
                <ul className="reply-unmatched__list">
                  {analysis.unmatched.map((u, idx) => (
                    <li key={`${u.start}-${u.end}-${idx}`} id={`reply-change-unmatched-${idx}`}>
                      <button
                        type="button"
                        className="quote-pill-btn"
                        onClick={() => highlightInColumn('reply', `unmatched-${idx}`, u.start, u.end)}
                      >
                        “{u.text}”
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>

          <section className="reply-review__col reply-review__col--reply" aria-labelledby="reply-msg-heading">
            <h3 id="reply-msg-heading" className="reply-col__title">Client reply {analysis.replyIndex}</h3>
            <p className="proof-text" dir="auto">
              {renderDocRuns(replyRuns, 'reply')}
            </p>
          </section>
        </div>
      )}

      <footer className="reply-review__foot">
        {analysis.scopeConfirmation && analysis.changes.length === 0 && customAnswers.length === 0 ? (
          <button
            type="button"
            className="btn btn--primary"
            disabled={applying}
            onClick={() => {
              if (applyingRef.current) return;
              applyingRef.current = true;
              setApplying(true);
              onApply([], {});
            }}
          >
            Record confirmation
          </button>
        ) : (
          <button
            type="button"
            className="btn btn--primary"
            disabled={acceptedIds.length === 0 || applying}
            onClick={handleApplyClick}
          >
            Apply {acceptedIds.length} {acceptedIds.length === 1 ? 'change' : 'changes'}
          </button>
        )}
        <button type="button" className="btn btn--quiet" onClick={onCancel}>
          Cancel
        </button>
      </footer>
    </section>
  );
}
