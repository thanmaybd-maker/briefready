import { decidedLaunchCount } from '../engine/draft';
import type { LiveSession } from './useLiveOwner';
import { liveSnapshot } from './liveMerge';
import { ShareDesk } from './ShareDesk';
import { useEffect, useId, useMemo, useRef, useState, type Dispatch, type ReactNode, type RefObject } from 'react';
import { briefPlainText, briefPrompt, fileName, MAX_QUESTION_OPTIONS, NON_COMMITTING_ANSWER_RE, reviewPackMarkdown, type Draft, type DraftQuestion, type Review } from '../engine';
import { copyText } from '../utils/clipboard';
import { downloadTextFile } from '../utils/download';
import { buildEmailUrl, buildGmailComposeUrl, buildWhatsAppUrl, openExternalHandoff } from '../utils/handoff';
import { prefersReducedMotion } from '../utils/motion';
import type { StoredAnsweredQuestion, StoredAppliedReply } from '../utils/storage';
import { AiHandoffMenu } from './AiHandoffMenu';
import { clientMessage, clientOptions, decisionChanges, openQuestions, scopeChangeEntries, settledCount, updatedRequestLines, updatedRequestText } from './changes';
import { ClientCheckView } from './ClientCheckView';
import {
  buildClientSharePayload,
  buildClientWhatsAppShareText,
  buildScopePushbackMessage,
  encodeClientShareHash,
} from './clientLink';
import { DownloadGlyph, ExportIconCluster, PrintGlyph } from './ExportIcons';
import { ScopeHistory } from './ScopeHistory';
import type { AppAction, ReviewStep } from './state';
import { explainDecisionChoice } from './whyChosen';

const STEPS: { key: ReviewStep; label: string }[] = [
  { key: 'review', label: 'Brief' },
  { key: 'changes', label: 'What changed' },
  { key: 'ask', label: 'Client questions' },
];

export function Stepper({ current, dispatch }: { current: ReviewStep; dispatch: Dispatch<AppAction> }) {
  const at = STEPS.findIndex((s) => s.key === current);
  return (
    <nav className="stepper" aria-label="Review steps">
      <ol className="stepper__list">
        {STEPS.map((s, i) => (
          <li key={s.key} className={`stepper__item${i === at ? ' is-current' : ''}${i < at ? ' is-done' : ''}`}>
            <button type="button" className="stepper__btn" aria-current={i === at ? 'step' : undefined} onClick={() => dispatch({ type: 'GO_STEP', step: s.key })}>
              <span className="stepper__num" aria-hidden="true">{i < at ? '✓' : i + 1}</span>
              <span className="stepper__label">{s.label}</span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

function useCopy() {
  const [handoffNote, setHandoffNote] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const [manual, setManual] = useState<{ id: string; label: string; text: string } | null>(null);
  const manualRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!done) return;
    const t = window.setTimeout(() => setDone(null), 1800);
    return () => window.clearTimeout(t);
  }, [done]);
  useEffect(() => {
    if (!manual || !manualRef.current) return;
    manualRef.current.focus();
    manualRef.current.select();
  }, [manual]);
  const copy = (
    key: string,
    label: string,
    text: string,
    target?: { url: string; truncated: boolean },
    onCopied?: () => void,
  ) => {
    let recorded = false;
    const recordOnce = () => {
      if (recorded) return;
      recorded = true;
      onCopied?.();
    };
    if (target && !target.truncated) {
      openExternalHandoff(target.url);
      recordOnce();
    }
    setHandoffNote(!target ? '' : target.truncated
      ? 'Too long to prefill. Paste the full text into your message.'
      : 'If no draft opens, paste the text into your message.');
    void copyText(text).then((r) => {
      if (r === 'copied') {
        setManual(null);
        setDone(key);
        recordOnce();
      } else {
        setDone(null);
        setManual({ id: key, label, text });
      }
    });
  };
  return {
    copied: done,
    handoffNote,
    setHandoffNote,
    manual,
    manualRef,
    showManual: (label: string, text: string) => {
      setDone(null);
      setManual({ id: 'ai-handoff', label, text });
    },
    clearManual: () => setManual(null),
    copy,
  };
}

function ManualCopyBackup({
  manual,
  manualRef,
  onClose,
}: {
  manual: { id: string; label: string; text: string } | null;
  manualRef: RefObject<HTMLTextAreaElement | null>;
  onClose: () => void;
}) {
  if (!manual) return null;
  const inputId = `manual-copy-step-${manual.id}`;
  return (
    <div className="manual-copy-box" role="region" aria-label={`Manual copy fallback for ${manual.label}`}>
      <div className="manual-copy-box__head">
        <label htmlFor={inputId} className="composer__label">
          Clipboard access was blocked for {manual.label}. Press Ctrl+C (or long-press and choose Copy):
        </label>
        <button type="button" className="btn btn--quiet" onClick={onClose}>
          Close
        </button>
      </div>
      <textarea ref={manualRef} id={inputId} readOnly className="field-textarea" value={manual.text} />
    </div>
  );
}

function Bar({ pct }: { pct: number }) {
  return (
    <svg className="settle-meter__bar" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true">
      <rect className="settle-meter__track" width="100" height="8" rx="2" />
      <rect className="settle-meter__fill" width={Math.max(0, Math.min(100, pct))} height="8" rx="2" />
    </svg>
  );
}

const RING_C = 2 * Math.PI * 26;

function Ring({ value }: { value: number }) {
  return (
    <span className="ring" role="img" aria-label={`Brief readiness ${value} percent`}>
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle className="ring__track" cx="32" cy="32" r="26" />
        <circle className="ring__fill" cx="32" cy="32" r="26" strokeDasharray={`${(RING_C * value) / 100} ${RING_C}`} transform="rotate(-90 32 32)" />
      </svg>
      <span className="ring__val">{value}<small>%</small></span>
    </span>
  );
}

const NOW_TAG: Record<string, string> = { client: 'tag--client', ai: 'tag--ai', you: 'tag--you', open: 'tag--open' };

/* ---------- Step 2: what changed ---------- */

export function ChangesPage({
  finished = false,
  draft,
  review,
  appliedReplies = [],
  issueSummary,
  dispatch,
}: {
  draft: Draft;
  review: Review;
  appliedReplies?: StoredAppliedReply[];
  finished?: boolean;
  issueSummary?: ReactNode;
  dispatch: Dispatch<AppAction>;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headingRef.current?.focus({ preventScroll: false }), []);
  const changes = decisionChanges(draft, review);
  const lines = updatedRequestLines(draft, review);
  const before = review.decisions.filter((d) => d.label === 'confirmed').length;
  const now = decidedLaunchCount(draft, review);
  const proposed = now - settledCount(draft, review);
  const open = changes.filter((c) => c.now.status === 'open').length;
  const toSend = openQuestions(draft).length;
  const { copied, handoffNote, manual, manualRef, clearManual, copy } = useCopy();
  const total = changes.length;

  // The client's words with their verdict marks, for the side-by-side.
  const marked = useMemo(() => {
    const spans = review.findings
      .filter((f) => !f.dismissed && f.kind !== 'missing' && (f.label === 'confirmed' || f.label === 'unclear' || f.userConfirmed))
      .flatMap((f) =>
        f.spans
          .filter((sp) => sp.doc === 'request' && sp.start >= 0 && sp.end <= review.request.length)
          .map((sp) => ({ start: sp.start, end: sp.end, label: f.userConfirmed ? 'confirmed' : f.label })),
      )
      .sort((a, b) => a.start - b.start);
    const parts: { text: string; label?: string }[] = [];
    let at = 0;
    for (const sp of spans) {
      if (sp.start < at) continue;
      if (sp.start > at) parts.push({ text: review.request.slice(at, sp.start) });
      parts.push({ text: review.request.slice(sp.start, sp.end), label: sp.label });
      at = sp.end;
    }
    if (at < review.request.length) parts.push({ text: review.request.slice(at) });
    return parts;
  }, [review]);

  const { scopeId, launch: launchScopeItems, later: laterScopeItems, excluded: excludedScopeItems } =
    useMemo(() => buildClientSharePayload(draft, review), [draft, review]);
  const pushbackMsg = useMemo(
    () => buildScopePushbackMessage(draft, review, scopeId, appliedReplies),
    [draft, review, scopeId, appliedReplies],
  );
  const showBoundaryTools =
    appliedReplies.length > 0 ||
    launchScopeItems.length > 0 ||
    laterScopeItems.length > 0 ||
    excludedScopeItems.length > 0;

  return (
    <section className="step-page pane-sheet" aria-labelledby="changes-heading">
      <Stepper current="changes" dispatch={dispatch} />
      <header className="step-page__head">
        <h2 id="changes-heading" ref={headingRef} tabIndex={-1} className="step-page__title">What changed</h2>
        <p className="step-page__sub">Every answer, yours or the AI’s, is applied here, in the brief, the findings and the client questions.</p>
      </header>
      {issueSummary}

      <div className="settle-meter" role="img" aria-label={`${proposed ? 'Filled' : 'Settled'}: ${before} of ${total} before, ${now} of ${total} now${proposed ? ', ' + proposed + ' proposed' : ''}`}>
        <div className="settle-meter__row">
          <span className="settle-meter__label">From the client’s words</span>
          <Bar pct={(before / total) * 100} />
          <span className="settle-meter__val">{before} of {total}</span>
        </div>
        <div className="settle-meter__row settle-meter__row--now">
          <span className="settle-meter__label">{proposed ? 'Filled now (' + proposed + ' proposed)' : 'Settled now'}</span>
          <Bar pct={(now / total) * 100} />
          <span className="settle-meter__val">{now} of {total}</span>
        </div>
      </div>

      <div className="compare">
        <section className="compare__col" aria-labelledby="orig-heading">
          <h3 id="orig-heading" className="compare__title">Original request</h3>
          <blockquote className="compare__quote">
            {marked.map((p, i) => (p.label ? <mark key={i} className={`vmark vmark--${p.label}`}>{p.text}</mark> : <span key={i}>{p.text}</span>))}
          </blockquote>
        </section>
        <section className="compare__col compare__col--now" aria-labelledby="upd-heading">
          <div className="compare__head">
            <h3 id="upd-heading" className="compare__title">Updated request</h3>
            {finished && <button type="button" className="btn btn--secondary btn--small" data-done={copied === 'upd' ? 'true' : undefined} onClick={() => copy('upd', 'updated request', updatedRequestText(draft, review))}>
              {copied === 'upd' ? 'Copied' : 'Copy'}
            </button>}
          </div>
          <ManualCopyBackup manual={manual} manualRef={manualRef} onClose={clearManual} />
          <ul className="upd-list">
            {lines.map((l) => {
              const change = changes.find((c) => c.title === l.title);
              const field = change ? draft.fields.find((f) => f.key === change.key) : undefined;
              return (
                <li key={l.title} className="upd-list__row">
                  <span className="upd-list__title">{l.title}</span>
                  <span className="upd-list__text">
                    {l.text}
                    {l.status === 'ai' && change && field ? (
                      <details className="why-chosen why-chosen--inline">
                        <summary className="why-chosen__summary">Why chosen</summary>
                        <p className="why-chosen__text">{explainDecisionChoice(change.key, field, review)}</p>
                      </details>
                    ) : null}
                  </span>
                  <span className={`tag ${NOW_TAG[l.status]}`}>{l.by}</span>
                </li>
              );
            })}
          </ul>
          {open ? (
            <p className="upd-open">
              <span className="upd-open__label">Still to confirm with the client</span>
              <span className="upd-open__list">
                {changes.filter((c) => c.now.status === 'open').map((c) => <span key={c.key} className="tag tag--open">{c.title}</span>)}
              </span>
            </p>
          ) : null}
        </section>
      </div>

      <section className="changes-table" aria-labelledby="findings-upd-heading">
        <h3 id="findings-upd-heading" className="compare__title">Findings, updated</h3>
        <p className="change-intro">Compare the original findings with the current brief.</p>
        {(() => {
          const scopeEntries = scopeChangeEntries(draft, review);
          return scopeEntries.length > 0 ? (
            <ul className="change-scope-list">
              {scopeEntries.map((entry) => (
                <li key={entry.id} className={`change-scope-item change-scope-item--${entry.kind}`}>
                  <span className={`change-badge change-badge--${entry.kind}`}>{entry.badge}</span>
                  <span className="change-scope-item__text">
                    {entry.kind === 'removed' ? <del>{entry.text}</del> : entry.text}
                  </span>
                  <span className="tag tag--you">{entry.source}</span>
                </li>
              ))}
            </ul>
          ) : null;
        })()}
        <ol className="ctable">
          {changes.map((c) => (
            <li key={c.key} className={`ctable__row ctable__row--${c.now.status}`}>
              <span className="ctable__title">{c.title}</span>
              <span className="ctable__before">
                <strong className="comparison-caption">Original finding</strong>
                <span className={`vchip vchip--${c.before.label}`}>{c.before.label === 'confirmed' ? 'Confirmed' : c.before.label === 'unclear' ? 'Unclear' : 'Missing'}</span>
                <span className="ctable__btext">{c.before.text}</span>
              </span>
              <span className="ctable__arrow" aria-hidden="true">→</span>
              <span className="ctable__now">
                <span className={`change-badge change-badge--${c.statusLabel.toLowerCase().replace(/\s+/g, '-')}`}>{c.statusLabel}</span>
                <span className="ctable__ntext">{c.now.text}</span>
                <span className={`tag ${NOW_TAG[c.now.status]}`}>{c.sourceLabel}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>

      <section className="scope-summary-block" aria-labelledby="scope-summary-heading">
        <div className="scope-summary-block__head">
          <div>
            <h3 id="scope-summary-heading" className="compare__title">Launch, Later &amp; Not Included ({scopeId})</h3>
            <p className="scope-summary-block__sub">What ships now, what waits for Phase 2, and what stays out of scope.</p>
          </div>
          <button type="button" className="btn btn--link btn--small" onClick={() => dispatch({ type: 'OPEN_EDITOR' })}>
            Edit phases in full editor
          </button>
        </div>
        <div className="scope-summary-grid">
          <div className="scope-summary-col scope-summary-col--launch">
            <p className="scope-summary-col__title">Launch v1 ({launchScopeItems.length})</p>
            <ul className="scope-summary-col__list">
              {launchScopeItems.length ? launchScopeItems.map((item, idx) => <li key={`${idx}-${item}`}>{item}</li>) : <li>To be confirmed</li>}
            </ul>
          </div>
          <div className="scope-summary-col scope-summary-col--later">
            <p className="scope-summary-col__title">Later · Phase 2 ({laterScopeItems.length})</p>
            <ul className="scope-summary-col__list">
              {laterScopeItems.length ? laterScopeItems.map((item, idx) => <li key={`${idx}-${item}`}>{item}</li>) : <li>None deferred</li>}
            </ul>
          </div>
          <div className="scope-summary-col scope-summary-col--excluded">
            <p className="scope-summary-col__title">Not included ({excludedScopeItems.length})</p>
            <ul className="scope-summary-col__list">
              {excludedScopeItems.length ? excludedScopeItems.map((item, idx) => <li key={`${idx}-${item}`}>{item}</li>) : <li>None listed</li>}
            </ul>
          </div>
        </div>
        {showBoundaryTools ? (
          <details className="scope-pushback-details">
            <summary className="scope-pushback-details__summary">
              Client asking for extra features mid-project? Ready-made scope reminder
            </summary>
            <div className="scope-pushback-details__body">
              <p className="scope-pushback-bar__text">
                Use this later if your client asks for Phase 2 or out-of-scope extras mid-build — separate from your initial Client Questions.
              </p>
              <pre className="scope-pushback-details__preview">{pushbackMsg}</pre>
              <div className="scope-pushback-details__actions">
                <button
                  type="button"
                  className="btn btn--secondary btn--small"
                  data-done={copied === 'pushback' ? 'true' : undefined}
                  onClick={() => copy('pushback', 'scope reminder', pushbackMsg)}
                >
                  {copied === 'pushback' ? 'Copied' : 'Copy scope reminder'}
                </button>
                <button
                  type="button"
                  className="btn btn--quiet btn--small"
                  onClick={() => {
                    copy('pushback', 'WhatsApp scope reminder', pushbackMsg, buildWhatsAppUrl(pushbackMsg));
                  }}
                >
                  WhatsApp
                </button>
                <button
                  type="button"
                  className="btn btn--quiet btn--small"
                  onClick={() => {
                    const subject = `Scope reminder: ${draft.title || 'Project brief'} (${scopeId})`;
                    copy('pushback', 'Gmail scope reminder', pushbackMsg, buildGmailComposeUrl(subject, pushbackMsg));
                  }}
                >
                  Gmail
                </button>
              </div>
              {handoffNote ? <p role="status">{handoffNote}</p> : null}
            </div>
          </details>
        ) : null}
      </section>

      <ScopeHistory appliedReplies={appliedReplies} draft={draft} />

      <footer className="step-page__foot">
        <button type="button" className="btn btn--quiet" onClick={() => dispatch({ type: 'GO_STEP', step: 'review' })}>Back to brief</button>
        <button type="button" className="btn btn--quiet" onClick={() => dispatch({ type: 'OPEN_EDITOR' })}>Open full editor</button>
        <button type="button" className="btn btn--primary" onClick={() => dispatch({ type: 'GO_STEP', step: 'ask' })}>
          {toSend ? `Proceed: ${toSend} client ${toSend === 1 ? 'question' : 'questions'}` : 'Proceed: send it'} <span aria-hidden="true">→</span>
        </button>
      </footer>
    </section>
  );
}

/* ---------- Step 3: client questions, one card at a time ---------- */

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

type CardAction = 'keep' | 'drop' | 'answer';

export function AskPage({
  live, finished = false,
  draft,
  review,
  projectId,
  issueSummary,
  dispatch,
  answeredQuestionIds = [],
  answeredQuestions = [],
  hasAppliedReplies = false,
  onPrintScope,
  onPreviewClientReply,
  onFinishReview,
}: {
  draft: Draft;
  review: Review;
  projectId?: string;
  issueSummary?: ReactNode;
  dispatch: Dispatch<AppAction>;
  answeredQuestionIds?: string[];
  answeredQuestions?: StoredAnsweredQuestion[];
  hasAppliedReplies?: boolean;
  onPrintScope?: () => void;
  onPreviewClientReply?: (replyText: string) => void;
  onFinishReview?: () => void;
  live?: LiveSession;
  finished?:boolean;
}) {
  // The deck starts with the open questions when the step opens, and also appends custom
  // questions added manually on this page so the person can answer/review or send them immediately.
  const [deck, setDeck] = useState<DraftQuestion[]>(() => openQuestions(draft));
  const previewLabelId = useId();
  const [index, setIndex] = useState(() => (hasAppliedReplies ? openQuestions(draft).length : 0));
  const [log, setLog] = useState<{ id: string; action: CardAction; key: DraftQuestion['decision']; hasDecision: boolean }[]>([]);
  const [answering, setAnswering] = useState(false);
  const [answer, setAnswer] = useState('');
  const [customOption, setCustomOption] = useState('');
  const [newQuestionText, setNewQuestionText] = useState('');
  const [uncertainNotice, setUncertainNotice] = useState('');
  const [previewAllOpen, setPreviewAllOpen] = useState(true);
  const [chooseAI, setChooseAI] = useState(false);
  const [mdDownloaded, setMdDownloaded] = useState(false);
  const [leaving, setLeaving] = useState<CardAction | null>(null);
  const { copied, handoffNote, setHandoffNote, manual, manualRef, showManual, clearManual, copy } = useCopy();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const leaveTimerRef = useRef<number | null>(null);
  const reduced = useMemo(() => prefersReducedMotion(), []);

  useEffect(() => () => {
    if (leaveTimerRef.current !== null) window.clearTimeout(leaveTimerRef.current);
  }, []);

  const prevHasAppliedRepliesRef = useRef(hasAppliedReplies);
  useEffect(() => {
    const hadReplies = prevHasAppliedRepliesRef.current;
    prevHasAppliedRepliesRef.current = hasAppliedReplies;
    if (hadReplies && !hasAppliedReplies) {
      const remaining = openQuestions(draft);
      setDeck(remaining);
      setIndex(0);
      setLog([]);
      setAnswering(false);
      setAnswer('');
    }
  }, [hasAppliedReplies, draft]);

  // Keep existing deck cards synced with draft mutations (e.g. added custom reply options D/E, Preview all toggles/edits)
  // and append newly added custom or re-included questions, without prematurely pruning the card mid-leave animation.
  useEffect(() => {
    if (leaving) return;
    const byId = new Map(draft.questions.map((q) => [q.id, q]));
    setDeck((prev) => {
      const prefix = prev.slice(0, index).map((q) => byId.get(q.id) ?? q);
      const upcoming = prev
        .slice(index)
        .map((q) => byId.get(q.id))
        .filter((q): q is DraftQuestion => Boolean(q && q.included && q.text.trim()));
      const seen = new Set([...prefix, ...upcoming].map((q) => q.id));
      const extras = draft.questions.filter((q) => q.included && q.text.trim() && !seen.has(q.id) && (q.added || prev.some((p) => p.id === q.id) || !hasAppliedReplies));
      const next = [...prefix, ...upcoming, ...extras];
      if (next.length === prev.length && next.every((q, i) => q === prev[i])) return prev;
      return next;
    });
  }, [draft.questions, hasAppliedReplies, index, leaving]);

  const rawCard = deck[index];
  const card = rawCard ? (draft.questions.find((q) => q.id === rawCard.id) ?? rawCard) : undefined;
  const toSend = openQuestions(draft).length;
  // Readiness reflects settled decisions vs still-open client questions, never 100% while open questions remain.
  const settledNow = settledCount(draft, review);
  const filled = decidedLaunchCount(draft, review);
  const rawScore = Math.round((filled / 12) * 100);
  const score = toSend > 0 ? Math.min(99, rawScore) : rawScore;
  let streak = 0;
  for (let i = log.length - 1; i >= 0 && log[i]!.action !== 'drop'; i--) streak++;

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
    setCustomOption('');
  }, [index]);

  const act = (action: CardAction, text?: string) => {
    if (!card || leaving) return;
    const resolvedKey = card.decision ?? 'features';
    setUncertainNotice('');
    if (action === 'drop' && card.included) dispatch({ type: 'TOGGLE_QUESTION', id: card.id });
    if (action === 'answer') {
      const value = (text ?? answer).trim();
      if (!value) return;
      if (NON_COMMITTING_ANSWER_RE.test(value)) {
        setUncertainNotice('Marked as uncertain — this question remains open for the client.');
        setLog((l) => [...l, { id: card.id, action: 'keep', key: resolvedKey, hasDecision: card.decision !== null }]);
        setAnswering(false);
        setAnswer('');
        setCustomOption('');
        setLeaving('keep');
        leaveTimerRef.current = window.setTimeout(() => {
          leaveTimerRef.current = null;
          setLeaving(null);
          setIndex((i) => i + 1);
        }, reduced ? 0 : 230);
        return;
      }
      dispatch({ type: 'ANSWER_QUESTION', id: card.id, key: resolvedKey, answer: value });
    }
    setLog((l) => [...l, { id: card.id, action, key: resolvedKey, hasDecision: card.decision !== null }]);
    setAnswering(false);
    setAnswer('');
    setCustomOption('');
    setLeaving(action);
    leaveTimerRef.current = window.setTimeout(() => {
      leaveTimerRef.current = null;
      setLeaving(null);
      setIndex((i) => i + 1);
    }, reduced ? 0 : 230);
  };

  const undo = () => {
    const last = log[log.length - 1];
    if (!last || leaving) return;
    setUncertainNotice('');
    if (last.action === 'drop') dispatch({ type: 'TOGGLE_QUESTION', id: last.id });
    if (last.action === 'answer' && last.key) {
      const passId = last.hasDecision || Boolean(draft.questionAnswers && Object.hasOwn(draft.questionAnswers, last.id));
      dispatch(passId ? { type: 'UNDO_DECISION', key: last.key, id: last.id } : { type: 'UNDO_DECISION', key: last.key });
    }
    setLog((l) => l.slice(0, -1));
    setIndex((i) => Math.max(0, i - 1));
  };

  const handleAddCustomOption = () => {
    const text = customOption.trim();
    if (!card || !text || leaving || options.length >= MAX_QUESTION_OPTIONS) return;
    dispatch({ type: 'ADD_QUESTION_OPTION', id: card.id, option: text });
    setCustomOption('');
  };

  const handleAddCustomQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    const text = newQuestionText.trim();
    if (!text) return;
    dispatch({ type: 'ADD_QUESTION', text });
    setNewQuestionText('');
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (answering || leaving) return;
      if (document.querySelector('[role="dialog"], .device-check, .saved-briefs')) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'TEXTAREA' ||
          target.tagName === 'INPUT' ||
          target.isContentEditable ||
          (typeof target.closest === 'function' && Boolean(target.closest('[role="dialog"], .device-check, .client-check, .saved-briefs'))))
      ) {
        return;
      }
      const k = e.key.toLowerCase();
      if (k === 'z' && (e.ctrlKey || e.metaKey) && !e.altKey) {
        e.preventDefault();
        undo();
        return;
      }
      if (!card || e.ctrlKey || e.metaKey || e.altKey) return;
      if (k === 'k') { e.preventDefault(); act('keep'); }
      else if (k === 'd') { e.preventDefault(); act('drop'); }
      else if (k === 'a') { e.preventDefault(); setAnswering(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [answering, leaving, card, index, log, undo, act]);

  const options = card ? clientOptions(card, draft) : [];
  const optionsFull = options.length >= MAX_QUESTION_OPTIONS;
  const message = clientMessage(draft, review, false);
  const [copiedClientOnce, setCopiedClientOnce] = useState(false);
  const [clientPreviewOpen, setClientPreviewOpen] = useState(false);
  const sharePayload = useMemo(() => liveSnapshot(draft,review).payload, [draft,review]);
  useEffect(() => {
    if (!finished) {
      setMdDownloaded(false);
      setChooseAI(false);
    }
  }, [finished]);

  const staticUrl = useMemo(() => {
    const hash = encodeClientShareHash(sharePayload);
    if (!hash || typeof window === 'undefined') return hash;
    return `${window.location.origin}${window.location.pathname}${hash}`;
  }, [sharePayload]);
  const showReplyPromptCard =
    copiedClientOnce ||
    Boolean(draft.sentQuestionIds && draft.sentQuestionIds.length > 0) ||
    hasAppliedReplies;

  const sentStatusRows = useMemo(() => {
    if (!hasAppliedReplies) return [];
    const byId = new Map<string, { id: string; text: string; answered: boolean }>();
    for (const q of answeredQuestions) {
      if (q.text.trim()) byId.set(q.id, { id: q.id, text: q.text, answered: true });
    }
    for (const q of draft.questions) {
      if (byId.has(q.id)) continue;
      if (answeredQuestionIds.includes(q.id) && q.text.trim()) {
        byId.set(q.id, { id: q.id, text: q.text, answered: true });
      } else if (q.included && q.text.trim()) {
        byId.set(q.id, { id: q.id, text: q.text, answered: false });
      }
    }
    const ordered: { id: string; text: string; answered: boolean }[] = [];
    for (const id of draft.sentQuestionIds ?? []) {
      const hit = byId.get(id);
      if (hit) {
        ordered.push(hit);
        byId.delete(id);
      }
    }
    for (const rest of byId.values()) ordered.push(rest);
    return ordered;
  }, [hasAppliedReplies, answeredQuestions, answeredQuestionIds, draft.questions, draft.sentQuestionIds]);

  const handleCopyForClient = () => {
    const sourceDraft = draft;
    copy('msg', 'client message', message, undefined, () => {
      dispatch({ type: 'RECORD_SENT_QUESTIONS', sourceDraft, projectId });
      setCopiedClientOnce(true);
    });
  };

  const handleSendVia = (channel: 'whatsapp' | 'gmail' | 'email') => {
    const sourceDraft = draft;
    const subject = `Questions about ${draft.title || 'your project brief'}`;
    const target =
      channel === 'whatsapp'
        ? buildWhatsAppUrl(message)
        : channel === 'gmail'
          ? buildGmailComposeUrl(subject, message)
          : buildEmailUrl(subject, message);
    copy(
      'msg',
      channel === 'whatsapp' ? 'WhatsApp client message' : channel === 'gmail' ? 'Gmail client message' : 'Email client message',
      message,
      target,
      () => {
        dispatch({ type: 'RECORD_SENT_QUESTIONS', sourceDraft, projectId });
        setCopiedClientOnce(true);
      },
    );
  };

  const handleCopyClientLink = async () => {
    const sourceDraft = draft;
    let urlToCopy = staticUrl;
    if (live) {
      const fresh = !live.url || live.changed ? await live.publish() : live.url;
      if (!fresh) return;
      urlToCopy = fresh;
    }
    if (!urlToCopy) return;
    copy('link', 'interactive client link', urlToCopy, undefined, () => {
      dispatch({ type: 'RECORD_SENT_QUESTIONS', sourceDraft, projectId });
      setCopiedClientOnce(true);
    });
  };

  const handleShareLinkVia = async (channel: 'whatsapp' | 'gmail' | 'email') => {
    const sourceDraft = draft;
    let liveUrl = '';
    if (live) {
      const fresh = !live.url || live.changed ? await live.publish() : live.url;
      if (!fresh) return;
      liveUrl = fresh;
    }
    const targetUrl = liveUrl || staticUrl;
    if (!targetUrl) return;
    const invite = liveUrl
      ? 'Please review the project and submit your answers here.\n' + liveUrl
      : buildClientWhatsAppShareText(targetUrl, sharePayload);
    const subject = `Scope check: ${live?.published?.title ?? sharePayload.title}`;
    const target =
      channel === 'whatsapp'
        ? buildWhatsAppUrl(invite)
        : channel === 'gmail'
          ? buildGmailComposeUrl(subject, invite)
          : buildEmailUrl(subject, invite);
    copy(
      'link',
      channel === 'whatsapp' ? 'WhatsApp client link invite' : channel === 'gmail' ? 'Gmail client link invite' : 'Email client link invite',
      invite,
      target,
      () => {
        dispatch({ type: 'RECORD_SENT_QUESTIONS', sourceDraft, projectId });
        setCopiedClientOnce(true);
      },
    );
  };

  const waitingForVersion = Boolean(
    live &&
    !live.expired &&
    live.version &&
    live.version >= 2 &&
    !(draft.liveHistory ?? []).some((h) => (h.version ?? 1) === live.version) &&
    (live.published?.questions.length ?? 0) > 0,
  );

  const handleReviewRemaining = () => {
    const remaining = openQuestions(draft);
    if (!remaining.length) return;
    setDeck(remaining);
    setIndex(0);
    setLog([]);
    setAnswering(false);
    setAnswer('');
  };

  return (
    <section className="step-page pane-sheet ask" aria-labelledby="ask-heading">
      <Stepper current="ask" dispatch={dispatch} />
      <header className="ask__head">
        <div>
          <h2 id="ask-heading" ref={headingRef} tabIndex={-1} className="step-page__title">
            {card ? 'Client questions' : 'Ready to send'}
          </h2>
          <p className="step-page__sub">
            {card ? 'Keep it for the client, answer it yourself, or drop it. One tap each.' : `${toSend} ${toSend === 1 ? 'question' : 'questions'} for the client, with tap-to-reply options.`}
          </p>
        </div>
        <div className="ask__score" aria-live="polite">
          <Ring value={score} />
          <span className="ask__score-label">Brief readiness</span>
          <span className="ask__score-meta">{filled > settledNow ? filled + ' of 12 filled · ' + (filled - settledNow) + ' proposed' : settledNow + ' of 12 decisions settled'}</span>
          {streak >= 2 && card ? <span key={streak} className="ask__streak">{streak} in a row</span> : null}
        </div>
      </header>
      {issueSummary}
      {waitingForVersion && live?.version ? (
        <div className="live-version-waiting" role="status">
          <strong>Waiting for Version {live.version}</strong>
          <p>Updated automatically based on new requirements. Scroll down to fill or re-send the updated link to your client.</p>
        </div>
      ) : null}
      {uncertainNotice ? <p className="ask__notice" role="status">{uncertainNotice}</p> : null}

      {card ? (
        <>
          <div className="ask__progress" aria-hidden="true">
            {deck.map((q, i) => <span key={q.id} className={i < index ? 'is-done' : i === index ? 'is-on' : undefined} />)}
          </div>
          <article className={`qcard${leaving ? ` qcard--leave-${leaving}` : ' qcard--enter'}`} key={card.id} aria-labelledby="qcard-text">
            <p className="qcard__meta">Question {index + 1} of {deck.length}</p>
            <h3 id="qcard-text" className="qcard__text">{card.text}</h3>
            <div className="qcard__opts">
              <p className="qcard__optlabel">Client options (tap one only to answer it yourself)</p>
              {options.length ? (
                <ol className="qcard__optlist">
                  {options.map((o, i) => (
                    <li key={o}>
                      <button type="button" className="qopt" onClick={() => act('answer', o)} title="Use this as your answer">
                        <span className="qopt__letter" aria-hidden="true">{LETTERS[i] ?? String(i + 1)}</span>{o}
                      </button>
                    </li>
                  ))}
                </ol>
              ) : null}
              <div className="qcard__custom">
                <span className="qopt__letter qopt__letter--custom" aria-hidden="true">
                  {LETTERS[options.length] ?? String(options.length + 1)}
                </span>
                <label htmlFor="qcard-custom-input" className="visually-hidden">
                  Custom reply option or answer for {card.text}
                </label>
                <input
                  id="qcard-custom-input"
                  type="text"
                  className="field-input qcard__custom-input"
                  placeholder="Custom option or answer…"
                  value={customOption}
                  onChange={(e) => setCustomOption(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && customOption.trim()) {
                      e.preventDefault();
                      handleAddCustomOption();
                    }
                  }}
                />
                <div className="qcard__custom-actions">
                  <button
                    type="button"
                    className="btn btn--secondary btn--small"
                    disabled={!customOption.trim() || optionsFull}
                    onClick={handleAddCustomOption}
                  >
                    {optionsFull
                      ? `Max ${MAX_QUESTION_OPTIONS} options reached`
                      : `Add option ${LETTERS[options.length] ?? String(options.length + 1)}`}
                  </button>
                  <button
                    type="button"
                    className="btn btn--quiet btn--small"
                    disabled={!customOption.trim()}
                    onClick={() => act('answer', customOption)}
                  >
                    Use as answer
                  </button>
                </div>
              </div>
            </div>
            {answering ? (
              <form className="qcard__answer" onSubmit={(e) => { e.preventDefault(); act('answer'); }}>
                <label htmlFor="qcard-answer" className="qcard__optlabel">Your answer</label>
                <textarea
                  id="qcard-answer"
                  className="field-textarea field-textarea--compact"
                  rows={2}
                  value={answer}
                  autoFocus
                  onChange={(e) => setAnswer(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') { e.preventDefault(); setAnswering(false); }
                    else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && answer.trim()) { e.preventDefault(); act('answer'); }
                  }}
                />
                <span className="qcard__answer-actions">
                  <button type="submit" className="btn btn--primary" disabled={!answer.trim()}>Save answer</button>
                  <button type="button" className="btn btn--quiet" onClick={() => setAnswering(false)}>Cancel</button>
                </span>
              </form>
            ) : (
              <div className="qcard__actions">
                <button type="button" className="btn btn--primary" onClick={() => act('keep')}>Ask the client <kbd>K</kbd></button>
                <button type="button" className="btn btn--secondary" onClick={() => setAnswering(true)}>I know this <kbd>A</kbd></button>
                <button type="button" className="btn btn--quiet" onClick={() => act('drop')}>Drop it <kbd>D</kbd></button>
              </div>
            )}
          </article>
          <form className="ask__add-question" onSubmit={handleAddCustomQuestion}>
            <label htmlFor="ask-add-question" className="visually-hidden">Add a custom question for the client</label>
            <input
              id="ask-add-question"
              type="text"
              className="field-input"
              placeholder="Add a custom question…"
              value={newQuestionText}
              onChange={(e) => setNewQuestionText(e.target.value)}
            />
            <button type="submit" className="btn btn--secondary" disabled={!newQuestionText.trim()}>
              Add question
            </button>
          </form>
          <p className="ask__foot">
            {log.length ? <button type="button" className="btn btn--link" disabled={Boolean(leaving)} onClick={undo}>Undo last</button> : null}
            <span className="guided__muted">Tapping a reply saves it as your answer. Questions you keep go to the client.</span>
          </p>
        </>
      ) : null}

      <section className="outgoing-preview" aria-label="Outgoing questions">
        <div className="outgoing-preview__head">
          <span>{toSend} {toSend === 1 ? 'question' : 'questions'} queued for your client message and link</span>
          {draft.questions.length > 0 ? (
            <button
              type="button"
              className="btn btn--secondary btn--small"
              aria-expanded={previewAllOpen}
              onClick={() => setPreviewAllOpen((prev) => !prev)}
            >
              {previewAllOpen ? `Hide Preview all (${draft.questions.length})` : `Preview all (${draft.questions.length})`}
            </button>
          ) : null}
        </div>
        {previewAllOpen ? (
          <ul className="outgoing-preview__list">
            {draft.questions.map((q, qIdx) => (
              <li key={q.id} className="outgoing-preview__row">
                <input
                  id={`outgoing-check-${q.id}`}
                  type="checkbox"
                  checked={q.included}
                  aria-label={`Include question ${qIdx + 1}`}
                  onChange={() => dispatch({ type: 'TOGGLE_QUESTION', id: q.id })}
                />
                <textarea
                  id={`outgoing-text-${q.id}`}
                  rows={2}
                  className="field-textarea field-textarea--compact"
                  aria-label={`Question ${qIdx + 1} wording`}
                  value={q.text}
                  onChange={(e) => dispatch({ type: 'EDIT_QUESTION', id: q.id, text: e.target.value })}
                />
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <div className="send">
        <p className="send__label" id={previewLabelId}>The message, ready for WhatsApp or email</p>
        {/* The preview scrolls, so keyboard users must be able to reach it (axe scrollable-region-focusable). */}
        <pre className="send__preview" tabIndex={0} role="region" aria-labelledby={previewLabelId}>{message}</pre>
        <ShareDesk
          live={live}
          draft={sharePayload}
          copied={copied}
          copyLink={handleCopyClientLink}
          copyText={handleCopyForClient}
          sendLink={handleShareLinkVia}
          sendText={handleSendVia}
          onPasteReply={card ? () => dispatch({ type: 'OPEN_REPLY_PANEL' }) : undefined}
          hasOffline={!!staticUrl}
          open={clientPreviewOpen}
          toggle={() => setClientPreviewOpen((v) => !v)}
          finished={finished}
          onFinishReview={onFinishReview}
          onFinishWithAI={onFinishReview && (() => {
            setChooseAI(true);
            onFinishReview();
          })}
          preview={
            <ClientCheckView
              mode="preview"
              payload={sharePayload}
              onUseReplyInApp={(replyText) => {
                setClientPreviewOpen(false);
                onPreviewClientReply?.(replyText);
              }}
            />
          }
        >
          {handoffNote && <p role="status">{handoffNote}</p>}
          <ManualCopyBackup manual={manual} manualRef={manualRef} onClose={clearManual} />
          {finished ? (
            <div id="ask-final-outputs" tabIndex={-1} className="live-actions final-outputs ask-exports">
              <AiHandoffMenu
                finished={finished}
                initiallyOpen={chooseAI}
                draft={draft}
                review={review}
                onStatus={setHandoffNote}
                onManualCopy={(text) => showManual('AI prompt', text)}
              />
              <button
                type="button"
                className="btn btn--secondary btn--with-icons ask-exports__prompt"
                data-done={copied === 'prompt' ? 'true' : undefined}
                onClick={() => copy('prompt', 'AI prompt', briefPrompt(draft, review))}
              >
                <span>{copied === 'prompt' ? 'Copied' : 'Copy as AI prompt'}</span>
                <ExportIconCluster kind="prompt" />
              </button>
              <button
                type="button"
                className="btn btn--secondary btn--with-icons"
                data-done={copied === 'brief' ? 'true' : undefined}
                onClick={() => copy('brief', 'brief', briefPlainText(draft, review))}
              >
                <span>{copied === 'brief' ? 'Copied' : 'Copy brief'}</span>
                <ExportIconCluster kind="brief" />
              </button>
              <button
                type="button"
                className="btn btn--secondary btn--with-icons"
                onClick={() => {
                  if (onPrintScope) onPrintScope();
                  else if (typeof window !== 'undefined' && typeof window.print === 'function') window.print();
                }}
              >
                <PrintGlyph /> Print / Save PDF
              </button>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => {
                  if (downloadTextFile(fileName(draft), reviewPackMarkdown(draft, review))) setMdDownloaded(true);
                }}
              >
                <DownloadGlyph />
                {mdDownloaded ? '✓ Saved .md' : 'Download .md'}
              </button>
            </div>
          ) : null}
        </ShareDesk>
        {!card ? (
          <>
            {draft.confirmedScope ? (
              draft.confirmedScope.scopeId === sharePayload.scopeId ? (
                <div className="ask-complete-banner" role="status">
                  <div className="ask-complete-banner__body">
                    <strong>Client confirmed scope {draft.confirmedScope.scopeId} (Reply {draft.confirmedScope.replyIndex})</strong>
                    <p className="ask-complete-banner__sub">
                      The client acknowledged this exact scope snapshot.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="ask-complete-banner" role="status">
                  <div className="ask-complete-banner__body">
                    <strong>Scope updated since {draft.confirmedScope.scopeId} — awaiting confirmation</strong>
                    <p className="ask-complete-banner__sub">
                      You changed scope after Reply {draft.confirmedScope.replyIndex}. Publish the revised brief for updated confirmation.
                    </p>
                  </div>
                </div>
              )
            ) : null}
            {hasAppliedReplies && sentStatusRows.length > 0 && sentStatusRows.every((q) => q.answered) && toSend === 0 ? (
              <div className="ask-complete-banner" role="status">
                <div className="ask-complete-banner__body">
                  <strong>All client questions answered &amp; reviewed ({sharePayload.scopeId})</strong>
                  <p className="ask-complete-banner__sub">
                    Scope is applied and ready to copy or share. Check the Launch vs Phase 2 summary in What changed.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn--primary btn--small"
                  onClick={() => dispatch({ type: 'GO_STEP', step: 'changes' })}
                >
                  Review What changed →
                </button>
              </div>
            ) : null}
            {showReplyPromptCard ? (
              <div className="reply-entry-card" role="region" aria-label="Paste client reply">
                <div className="reply-entry-card__body">
                  <strong>Client replied? Paste it here</strong>
                  <p className="reply-entry-card__sub">
                    Paste their WhatsApp or email reply to see every proposed update backed by exact quotes.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={() => dispatch({ type: 'OPEN_REPLY_PANEL' })}
                >
                  Paste client reply
                </button>
              </div>
            ) : null}
            {hasAppliedReplies && sentStatusRows.length > 0 ? (
              <div className="reply-sent-status" role="region" aria-label="Sent question status">
                <div className="reply-sent-status__head">
                  <p className="send__label">Sent questions status</p>
                  {toSend > 0 ? (
                    <button
                      type="button"
                      className="btn btn--secondary btn--small"
                      onClick={handleReviewRemaining}
                    >
                      Review {toSend} remaining {toSend === 1 ? 'question' : 'questions'}
                    </button>
                  ) : null}
                </div>
                <ul className="reply-sent-status__list">
                  {sentStatusRows.map((q) => (
                    <li key={q.id} className="reply-sent-status__row">
                      <span className="reply-sent-status__text">{q.text}</span>
                      <span className={`tag ${q.answered ? 'tag--you' : 'tag--open'}`}>
                        {q.answered ? 'Answered' : 'Still open'}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <form className="ask__add-question" onSubmit={handleAddCustomQuestion}>
              <label htmlFor="ask-add-question" className="visually-hidden">Add a custom question for the client</label>
              <input
                id="ask-add-question"
                type="text"
                className="field-input"
                placeholder="Add a custom question…"
                value={newQuestionText}
                onChange={(e) => setNewQuestionText(e.target.value)}
              />
              <button type="submit" className="btn btn--secondary" disabled={!newQuestionText.trim()}>
                Add question
              </button>
            </form>
            <p className="ask__foot">
              {log.length ? <button type="button" className="btn btn--link" disabled={Boolean(leaving)} onClick={undo}>Undo last</button> : null}
              {!showReplyPromptCard ? (
                <button type="button" className="btn btn--link" onClick={() => dispatch({ type: 'OPEN_REPLY_PANEL' })}>
                  Paste client reply
                </button>
              ) : null}
              {!hasAppliedReplies && toSend > 0 ? (
                <button type="button" className="btn btn--link" onClick={handleReviewRemaining}>
                  Review remaining questions
                </button>
              ) : null}
              <button type="button" className="btn btn--link" onClick={() => dispatch({ type: 'OPEN_EDITOR' })}>Open full editor</button>
            </p>
          </>
        ) : null}
      </div>

    </section>
  );
}
