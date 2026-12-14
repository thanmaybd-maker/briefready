import { useEffect, useRef, useState } from 'react';
import { token } from '../../worker/src/share';
import { ClientAnswerInput, ScopeBuckets } from './ClientCheckView';
import type { ClientShareQuestion } from './clientLink';
import {
  LiveError, parseLiveLink, readPublished, submitAnswers,
  type ClientLink, type LiveAnswer, type Published, type Receipt, type Submission,
} from './liveApi';
import './liveClient.css';

const FOLLOW_UP_MS = 5_000;

interface Previous { question: ClientShareQuestion; answer?: LiveAnswer }
interface Progress {
  view: Published;
  answers: Record<string, LiveAnswer>;
  changes: Record<string, Previous>;
  removed: Previous[];
  note: string;
  approved: boolean;
  pending?: Submission;
  receipt?: Receipt;
}

function sameOptions(a: ClientShareQuestion, b: ClientShareQuestion) {
  return a.options.length === b.options.length && a.options.every(option => b.options.includes(option));
}

/** A choice's identity is its unique published label, never its display index or a matching text entry. */
export function revise(work: Progress | null, view: Published): Progress {
  if (!work) {
    return { view, answers: {}, changes: {}, removed: [], note: '', approved: false };
  }
  if (work.view.version >= view.version || work.pending) return work;
  // A receipt closes the previous submission. Never silently send those answers
  // again, but let the client reconfirm an answer when its question changed.
  const answers: Progress['answers'] = work.receipt ? {} : { ...work.answers };
  const changes: Progress['changes'] = {};
  const removed = work.receipt ? [] : [...work.removed];
  for (const old of work.view.payload.questions) {
    const next = view.payload.questions.find(q => q.id === old.id);
    const answer = work.answers[old.id];
    const prior = work.changes[old.id] ?? { question: old, answer };
    if (!next) {
      if (prior.answer && !work.receipt) removed.push(prior);
      delete answers[old.id];
      continue;
    }
    const before = prior.question;
    if (before.text !== next.text || before.decision !== next.decision ||
        before.context !== next.context || !sameOptions(before, next)) changes[next.id] = prior;
  }
  return { view, changes, answers, removed, note: work.receipt ? '' : work.note, approved: false };
}

function FollowUpCheck({ nextCheck, checked, onCheck }: {
  nextCheck: number;
  checked: boolean;
  onCheck: () => void;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!nextCheck || checked) return;
    setNow(Date.now());
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [nextCheck, checked]);
  const seconds = Math.max(0, Math.ceil(Math.min(FOLLOW_UP_MS, nextCheck - now) / 1000));
  return (
    <div className="live-client__check">
      <strong role="status">{checked ? 'No new questions yet' : 'Please stay for a moment'}</strong>
      <p>{checked
        ? 'We’ll keep checking every 5 seconds while this page is open. You can also return using the same link.'
        : 'We’re checking for more questions. They’ll appear here automatically.'}</p>
      <div className="live-client__check-actions">
        {!checked && <span aria-hidden="true">{seconds ? `Next check in ${seconds}s` : 'Checking…'}</span>}
        <button type="button" className="btn btn--secondary" disabled={!nextCheck} onClick={onCheck}>Check now</button>
      </div>
    </div>
  );
}

function restore(id: string): Progress | null {
  try {
    const work = JSON.parse(sessionStorage.getItem('briefready.client.' + id) || 'null') as Progress | null;
    return work?.view?.expiresAt && work.view.expiresAt > Date.now() ? work : null;
  } catch { return null; }
}

function cache(id: string, work: Progress | null) {
  try {
    if (work) sessionStorage.setItem('briefready.client.' + id, JSON.stringify(work));
    else sessionStorage.removeItem('briefready.client.' + id);
  } catch { /* Private windows can still keep answers and the pending ID in memory. */ }
}

function LiveForm({ client }: { client: ClientLink }) {
  const [work, setWork] = useState<Progress | null>(null);
  const [closed, setClosed] = useState('');
  const [notice, setNotice] = useState('');
  const [problem, setProblem] = useState('');
  const [sending, setSending] = useState(false);
  const [nextCheck, setNextCheck] = useState(0);
  const [checkedReply, setCheckedReply] = useState('');
  const checkNow = useRef<() => void>(() => {});
  const updateRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFieldSetElement>(null);
  const showUpdate = useRef(false);
  const locked = useRef(false);
  const workRef = useRef<Progress | null>(null);
  workRef.current = work;
  const version = work?.view.version;
  const waiting = !!work?.pending;
  const receiptId = work?.receipt?.id;

  useEffect(() => {
    if (!showUpdate.current || !updateRef.current) return;
    showUpdate.current = false;
    updateRef.current.focus({ preventScroll: true });
    updateRef.current.scrollIntoView?.({ block: 'start' });
  }, [version, receiptId]);

  useEffect(() => {
    if (!closed && work) cache(client.id, work);
  }, [client.id, closed, work]);

  useEffect(() => {
    if (closed || waiting) return;
    let active = true;
    let loading = false;
    let timer: number;
    const schedule = () => {
      const delay = receiptId ? FOLLOW_UP_MS : 4000;
      if (receiptId) setNextCheck(Date.now() + delay);
      timer = window.setTimeout(poll, delay);
    };
    const poll = async () => {
      if (loading || !active || locked.current || document.hidden) return;
      window.clearTimeout(timer);
      if (receiptId) setNextCheck(0);
      loading = true;
      try {
        const update = await readPublished(client, version);
        if (!active || locked.current) return;
        setProblem('');
        if (receiptId && !update) setCheckedReply(receiptId);
        if (update) {
          // Wait for a verified read before restoring this tab's saved answers.
          const saved = version ? null : restore(client.id);
          const prior = workRef.current ?? saved;
          setWork(prev => revise(prev ?? saved, update));
          if (prior && prior.view.version < update.version) {
            const count = update.payload.questions.length;
            if (prior.receipt) showUpdate.current = true;
            if (!count) {
              setNotice(`Version ${update.version} · No more questions`);
            } else if (prior.receipt) {
              setNotice(`Version ${update.version} · ${count} ${count === 1 ? 'question' : 'questions'} to answer`);
            } else {
              setNotice(`Updated to Version ${update.version} based on new requirements. Check any highlighted changes below.`);
            }
          }
        }
      } catch (error) {
        if (!active || locked.current) return;
        if (error instanceof LiveError && [403, 410].includes(error.status)) {
          cache(client.id, null);
          setClosed(error.message);
          return;
        }
        setProblem('Unable to check for changes. Check your connection and try again.');
      } finally {
        loading = false;
        if (active) schedule();
      }
    };
    // The first read already returned this version. Resume immediately on focus or reconnect.
    checkNow.current = poll;
    if (version) schedule();
    else void poll();
    document.addEventListener('visibilitychange', poll);
    window.addEventListener('online', poll);
    return () => {
      active = false;
      checkNow.current = () => {};
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', poll);
      window.removeEventListener('online', poll);
    };
  }, [client.id, client.clientKey, closed, version, waiting, receiptId]);

  const retry = problem && !waiting ? (
    <div role="alert" className="live-client__notice">
      {problem} <button className="btn btn--quiet" type="button" onClick={() => checkNow.current()}>Retry</button>
    </div>
  ) : null;
  if (closed) return <p className="live-client__notice" role="alert">{closed} Ask the owner for a new link.</p>;
  if (!work) return retry || <p role="status">Loading the shared questions…</p>;
  const { view, receipt, answers, changes, removed, note, approved, pending } = work;
  const { payload } = view;
  const entered = Object.values(answers).filter(a => a.text.trim());
  const outstanding = Object.values(changes).filter(c => !!c.answer).length;
  const ready = !outstanding && (entered.length || approved || note.trim());
  const setAnswer = (questionId: string, text: string, typed = false) => {
    setWork(previous => {
      if (!previous || previous.pending || previous.receipt) return previous;
      const next = { ...previous.answers };
      const checked = { ...previous.changes };
      if (text) next[questionId] = { questionId, text, kind: typed ? 'text' : 'choice' };
      else delete next[questionId];
      delete checked[questionId];
      return { ...previous, answers: next, changes: checked };
    });
  };

  const send = async () => {
    if (locked.current || (!pending && !ready) || receipt) return;
    locked.current = true;
    setSending(true);
    setProblem('');
    const reply = pending ?? {
      id: token(), version: view.version, answers: entered,
      ...(note.trim() ? { note } : {}), ...(approved ? { approved } : {}),
    };
    const queued = { ...work, pending: reply };
    setWork(queued);
    // Persist before starting the request, including across a reload after a lost response.
    cache(client.id, queued);
    try {
      const received = await submitAnswers(client, reply);
      showUpdate.current = true;
      setWork({ ...revise(null, view), answers, approved, receipt: received });
      setNotice('');
    } catch (error) {
      if (error instanceof LiveError && error.status === 409 && error.published) {
        setWork(revise({ ...work, pending: undefined }, error.published));
        setNotice(`The owner updated this link to Version ${error.published.version} based on new requirements before your answers arrived. Check the changes and submit again.`);
      } else if (error instanceof LiveError && [403, 410].includes(error.status)) {
        cache(client.id, null);
        setClosed(error.message);
      } else if (error instanceof LiveError && [400, 413, 422].includes(error.status)) {
        setWork({ ...work, pending: undefined });
        setProblem(error.message);
      } else {
        setProblem('No receipt yet. Retry the same submission when connected.');
      }
    } finally {
      locked.current = false;
      setSending(false);
    }
  };

  return (
    <section className="client-check client-check--standalone pane-sheet" aria-label="Client scope confirmation view">
      <header className="client-check__head">
        <div>
          <span className="tag tag--you">Version {view.version} · No login needed</span>
          <h2 className="client-check__title">{payload.title}</h2>
          {!receipt && <p className="client-check__sub">
            {payload.questions.length ? 'Review the scope and send your answers directly to the project owner.'
              : 'Review the scope below and confirm it if everything looks right.'}
          </p>}
        </div>
      </header>
      {retry}
      {receipt ? (
        <div ref={updateRef} tabIndex={-1} className="live-client__result">
          <div role="status" className="live-client__receipt">
            <strong>{approved ? 'Scope confirmed' : 'Answers received'}</strong>
            <p>Reply {receipt.seq} for version {receipt.version} reached this project.</p>
            {approved && <p>You’re all done. You can close this page.</p>}
          </div>
          {!approved && !problem && <FollowUpCheck nextCheck={nextCheck}
            checked={checkedReply === receipt.id} onCheck={() => checkNow.current()} />}
        </div>
      ) : (
        <>
          {notice && <div ref={updateRef} tabIndex={-1} className="live-client__notice">
            <strong role="status">{notice}</strong>
            {payload.questions.length > 0 && <button className="btn btn--secondary" type="button" onClick={() => {
              formRef.current?.focus({ preventScroll: true });
              formRef.current?.scrollIntoView({ block: 'start' });
            }}>Go to questions</button>}
          </div>}
          <ScopeBuckets payload={payload} />
          <fieldset ref={formRef} tabIndex={-1} className="live-client__fields" disabled={!!pending}>
            <legend className="visually-hidden">Your answers</legend>
            {payload.questions.length ? (
              <ol className="client-check__questions">
                {payload.questions.map((q, idx) => {
                  const answer = answers[q.id];
                  const prior = changes[q.id];
                  const unavailable = prior?.answer?.kind === 'choice' && !q.options.includes(prior.answer.text);
                  return (
                    <li key={q.id} className={'client-check__q' + (prior ? ' live-client__changed' : '')}>
                      <p className="client-check__q-text"><strong>{idx + 1}.</strong> {q.text}</p>
                      {q.context && <p>Current detail · {q.context}</p>}
                      {prior && (
                        <div className="live-client__before">
                          <strong>Question changed</strong>
                          <p>Previously asked · {prior.question.text}</p>
                          {prior.question.context && <p>Previous detail · {prior.question.context}</p>}
                          {prior.question.decision !== q.decision && <p>The question now refers to a different part of the brief.</p>}
                          {!sameOptions(prior.question, q) && <p>Previous choices · {prior.question.options.join(' / ') || 'None'}</p>}
                          {prior.answer && <>
                            <p>Your previous answer · {prior.answer.text}</p>
                            {unavailable ? <p>This choice is no longer available. Choose again or type your answer.</p> :
                              <button className="btn btn--secondary" type="button"
                                onClick={() => setAnswer(q.id, prior.answer!.text, prior.answer!.kind === 'text')}>
                                Confirm answer
                              </button>}
                            <button className="btn btn--quiet" type="button" onClick={() => setAnswer(q.id, '')}>Skip this question</button>
                          </>}
                        </div>
                      )}
                      <ClientAnswerInput q={q} idx={idx} current={answer?.text ?? ''} typed={answer?.kind === 'text'}
                        setAnswer={(value, typed) => setAnswer(q.id, value, typed)} />
                    </li>
                  );
                })}
              </ol>
            ) : (
              <label className="live-client__confirm">
                <input type="checkbox" checked={approved} onChange={e => setWork({ ...work, approved: e.target.checked })} />
                I confirm this scope for version {view.version}
              </label>
            )}
            <label htmlFor="client-note">Note for the owner (optional)</label>
            <textarea className="field-textarea" id="client-note" rows={2} maxLength={8000} value={note}
              onChange={e => setWork({ ...work, note: e.target.value })} />
          </fieldset>
          {removed.length > 0 && (
            <section className="live-client__notice">
              <strong>Removed questions</strong>
              <p>You can copy these answers. They will stay out of your submission.</p>
              {removed.map(({ question, answer }, i) => (
                <label key={i}>{question.text}
                  <textarea readOnly className="field-textarea" rows={2} value={answer?.text} onFocus={e => e.target.select()} />
                </label>
              ))}
            </section>
          )}
          {waiting && !sending && <p role="alert">{problem || 'A submission is awaiting a receipt. Retry to check delivery.'}</p>}
          <div className="client-check__footer">
            <p className="client-check__count" role="status">
              {outstanding ? 'Confirm or revise ' + outstanding + (outstanding === 1 ? ' changed answer' : ' changed answers')
                : payload.questions.length ? entered.length + ' of ' + payload.questions.length + ' answered' : 'Scope confirmation'}
            </p>
            <button className="btn btn--primary" type="button" disabled={sending || (!pending && !ready)} onClick={() => void send()}>
              {sending ? 'Submitting…' : waiting ? 'Retry submission' : 'Submit answers'}
            </button>
          </div>
          <p className="client-check__sub">
            The shared scope and replies are kept for 14 days after the last update, until {new Date(view.expiresAt).toLocaleDateString()}.
            The owner can stop sharing sooner.
          </p>
        </>
      )}
    </section>
  );
}

export function LiveClientView() {
  const client = parseLiveLink(window.location.hash);
  return (
    <div className="app-shell live-client">
      <header className="masthead">
        <div className="container masthead__inner">
          <div className="masthead__brand">
            <h1 className="masthead__wordmark">BriefReady</h1>
            <span className="masthead__subtitle">Client scope confirmation</span>
          </div>
        </div>
      </header>
      <main id="main-workspace" className="container desk">
        {client ? <LiveForm key={client.id + client.clientKey} client={client} /> :
          <p role="alert">This link is incomplete. Ask the owner to send the full link again.</p>}
      </main>
    </div>
  );
}
