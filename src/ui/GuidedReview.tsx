import { useEffect, useMemo, useRef, useState, type Dispatch } from 'react';
import { DECISIONS, type DecisionKey, type Draft, type Review } from '../engine';
import { cloudAvailable, fetchAdditions, fetchSuggestions, type CloudAddition } from '../ai/cloud';
import { betterHomeFor, localSuggestions, PLACEHOLDER_RE } from './guide';
import type { AppAction, GuideState } from './state';
import { prefersReducedMotion } from '../utils/motion';

const TITLE: Record<string, string> = Object.fromEntries(DECISIONS.map((d) => [d.key, d.title]));

interface Props {
  view: 'review' | 'guide';
  review: Review;
  draft: Draft;
  guide: GuideState | null;
  reviewSeq: number;
  dispatch: Dispatch<AppAction>;
}

type CloudState =
  | { status: 'off' }
  | { status: 'loading' }
  | { status: 'ready'; items: string[] }
  | { status: 'error'; message: string };

/** One line telling people plainly where their text goes when Gemini is used. */
function GeminiNotice() {
  return (
    <p className="guided__notice">
      Suggestions come from Google Gemini: the request and the current question are sent to Google. On Gemini’s free
      tier Google may keep and review that text to improve its products, so leave out anything confidential. The rules
      review itself runs in your browser.
    </p>
  );
}

function useCloudEnabled(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let live = true;
    void cloudAvailable().then((ok) => { if (live) setEnabled(ok); });
    return () => { live = false; };
  }, []);
  return enabled;
}

export function GuidedReview(props: Props) {
  return props.view === 'guide' && props.guide ? <GuideStep {...props} guide={props.guide} /> : <Summary {...props} />;
}

/* ---------- Stage 2: what BriefReady understood ---------- */

function Summary({ review, draft, reviewSeq, dispatch }: Props) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const cloud = useCloudEnabled();
  const [additions, setAdditions] = useState<{ seq: number; items: CloudAddition[] } | null>(null);
  const [added, setAdded] = useState<Record<string, boolean>>({});
  const [additionsError, setAdditionsError] = useState<string | null>(null);

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: false });
  }, [reviewSeq]);

  const confirmed = useMemo(
    () => review.findings.filter((f) => f.label === 'confirmed' && f.kind === 'item' && !f.dismissed && f.spans.length).slice(0, 5),
    [review],
  );
  const counts = useMemo(() => {
    const live = review.findings.filter((f) => !f.dismissed);
    return {
      confirmed: live.filter((f) => f.label === 'confirmed').length,
      unclear: live.filter((f) => f.label === 'unclear').length,
      questions: draft.questions.filter((q) => q.included && q.text.trim()).length,
    };
  }, [review, draft]);

  // Second layer: Gemini looks for requirements the rules missed. Runs once per review, automatically;
  // later edits to the draft do not send the request again.
  const reviewRef = useRef(review);
  reviewRef.current = review;
  useEffect(() => {
    if (!cloud) return;
    const review = reviewRef.current;
    const controller = new AbortController();
    const found = review.findings.filter((f) => !f.dismissed && f.kind !== 'missing').map((f) => `${f.decision}: ${f.value}`).join('\n').slice(0, 4_000);
    setAdditionsError(null);
    fetchAdditions(review.request, found, controller.signal)
      .then((items) => {
        const known = new Set(review.findings.flatMap((f) => f.spans.map((s) => s.text)));
        setAdditions({ seq: reviewSeq, items: items.filter((a) => !known.has(a.quote)) });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setAdditionsError(err instanceof Error ? err.message : 'Gemini is unavailable right now.');
      });
    return () => controller.abort();
  }, [cloud, reviewSeq]);

  const addItem = (a: CloudAddition) => {
    const field = draft.fields.find((f) => f.key === a.decision);
    const current = field?.value?.trim();
    dispatch({ type: 'EDIT_FIELD', key: a.decision, value: current ? `${current}; ${a.item}` : a.item });
    setAdded((m) => ({ ...m, [a.quote]: true }));
  };

  const visibleAdditions = additions && additions.seq === reviewSeq ? additions.items : [];

  return (
    <section className="guided pane-sheet" aria-labelledby="guided-heading">
      <h2 id="guided-heading" ref={headingRef} tabIndex={-1} className="guided__title">What BriefReady understood</h2>
      <p className="guided__counts">
        {counts.confirmed} confirmed · {counts.unclear} unclear · {counts.questions} {counts.questions === 1 ? 'question' : 'questions'} to settle
      </p>

      {confirmed.length ? (
        <ul className="guided__understood">
          {confirmed.map((f) => (
            <li key={f.id}>
              <span className="guided__field">{TITLE[f.decision] ?? f.decision}</span>
              <span className="guided__value">{f.value}</span>
              <q className="guided__quote">{f.spans[0]!.text}</q>
            </li>
          ))}
        </ul>
      ) : (
        <p className="guided__empty">Nothing in this request is settled yet. The questions below will build the brief with you.</p>
      )}

      {cloud ? (
        <div className="guided__cloud" aria-live="polite">
          <h3 className="guided__subtitle">Gemini also noticed</h3>
          {additionsError ? <p className="guided__muted">{additionsError} The rules review above is complete without it.</p> : null}
          {!additions && !additionsError ? <p className="guided__muted">Checking the request for anything the rules missed…</p> : null}
          {additions && visibleAdditions.length === 0 ? <p className="guided__muted">Nothing extra. The rules covered what the request says.</p> : null}
          {visibleAdditions.length ? (
            <ul className="guided__additions">
              {visibleAdditions.map((a) => (
                <li key={a.quote}>
                  <span className="guided__value">{a.item}</span>
                  <q className="guided__quote">{a.quote}</q>
                  <span className="guided__tag">Suggested by Gemini · {TITLE[a.decision]}</span>
                  {added[a.quote] ? (
                    <span className="guided__added" role="status">Added to {TITLE[a.decision]}</span>
                  ) : (
                    <button type="button" className="btn btn--quiet" onClick={() => addItem(a)}>
                      Add to {TITLE[a.decision]}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
          <GeminiNotice />
        </div>
      ) : null}

      <div className="guided__actions">
        {counts.questions ? (
          <button type="button" className="btn btn--primary" onClick={() => dispatch({ type: 'OPEN_GUIDE' })}>
            Review open questions
          </button>
        ) : null}
        <button type="button" className={`btn ${counts.questions ? 'btn--secondary' : 'btn--primary'}`} onClick={() => dispatch({ type: 'OPEN_EDITOR' })}>
          Open full editor
        </button>
      </div>

      <details className="guided__source">
        <summary>Original request</summary>
        <p className="guided__request">{review.request}</p>
      </details>
    </section>
  );
}

/* ---------- Stage 3: one question at a time ---------- */

function GuideStep({ review, draft, guide, reviewSeq, dispatch }: Props & { guide: GuideState }) {
  const id = guide.order[guide.index]!;
  const question = draft.questions.find((q) => q.id === id);
  const answer = guide.answers[id] ?? '';
  const target: DecisionKey = guide.targets[id] ?? question?.decision ?? 'features';
  const headingRef = useRef<HTMLHeadingElement>(null);
  const cloud = useCloudEnabled();
  const [cloudState, setCloudState] = useState<{ key: string; state: CloudState }>({ key: '', state: { status: 'off' } });
  const [keepHere, setKeepHere] = useState<Record<string, boolean>>({});
  const [askSeq, setAskSeq] = useState(0);
  const askKey = `${reviewSeq}:${id}`;
  const answerRef = useRef(answer);
  answerRef.current = answer;

  // Move focus to each new question so keyboard and screen-reader users land on it.
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: prefersReducedMotion() });
  }, [id]);

  // Gemini suggestions arrive on their own for every question (Thanmay's always-on choice). A reply that
  // belongs to an earlier question or review is dropped, so it can never appear under the wrong question.
  useEffect(() => {
    if (!cloud || !question) return;
    const controller = new AbortController();
    const key = askKey;
    setCloudState({ key, state: { status: 'loading' } });
    fetchSuggestions(
      { request: review.request, question: question.text, decision: question.decision ?? target, currentValue: answerRef.current },
      controller.signal,
    )
      .then((items) => setCloudState((s) => (s.key === key ? { key, state: { status: 'ready', items } } : s)))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setCloudState((s) => (s.key === key ? { key, state: { status: 'error', message: err instanceof Error ? err.message : 'Gemini is unavailable right now.' } } : s));
      });
    return () => controller.abort();
    // askSeq re-runs the request when the person asks again with their own draft answer.
  }, [cloud, askKey, askSeq]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!question) return null;

  // Feature examples follow the question being asked (a price list is not an animation); the other fields
  // read the whole request, where facts such as "photos but no 3D model" live.
  const examples = localSuggestions(target, target === 'features' ? question.text : review.request);
  const quote = review.findings.find((f) => f.decision === (question.decision ?? target) && !f.dismissed && f.label !== 'confirmed' && f.spans.length)?.spans[0]?.text;
  const home = keepHere[id] ? null : betterHomeFor(answer, target);
  const placeholder = PLACEHOLDER_RE.test(answer);
  const canSave = answer.trim().length > 0 && !home && !placeholder;
  const current = cloudState.key === askKey ? cloudState.state : { status: 'off' as const };

  return (
    <section className="guided pane-sheet guided--step" aria-labelledby="guide-question">
      <div className="guided__progress">
        <span>Question {guide.index + 1} of {guide.order.length}</span>
        <progress max={guide.order.length} value={guide.index + 1} aria-label="Questions answered or skipped" />
      </div>
      <p className="guided__field">{TITLE[question.decision ?? target] ?? 'Your question'}</p>
      <h2 id="guide-question" ref={headingRef} tabIndex={-1} className="guided__question">{question.text}</h2>
      {quote && question.text.includes(quote) ? null : quote ? (
        <p className="guided__why">
          The request says <q className="guided__quote">{quote}</q>
        </p>
      ) : (
        <p className="guided__why">The request doesn’t say this yet.</p>
      )}

      <label className="guided__label" htmlFor="guide-answer">Your answer</label>
      <textarea
        id="guide-answer"
        name="guide-answer"
        className="field-textarea field-textarea--compact guided__answer"
        rows={3}
        value={answer}
        onChange={(e) => dispatch({ type: 'GUIDE_ANSWER', id, text: e.target.value })}
        placeholder="Type what you know, or pick a suggestion below"
      />

      <div className="guided__row">
        <label className="guided__label" htmlFor="guide-target">Save this answer under</label>
        <select
          id="guide-target"
          name="guide-target"
          className="field-select"
          value={target}
          onChange={(e) => dispatch({ type: 'GUIDE_TARGET', id, key: e.target.value as DecisionKey })}
        >
          {DECISIONS.map((d) => <option key={d.key} value={d.key}>{d.title}</option>)}
        </select>
      </div>

      {home ? (
        <div className="guided__hint" role="status">
          <span>This answer reads like {TITLE[home]}.</span>
          <button type="button" className="btn btn--quiet" onClick={() => dispatch({ type: 'GUIDE_TARGET', id, key: home })}>
            Save under {TITLE[home]}
          </button>
          <button type="button" className="btn btn--link" onClick={() => setKeepHere((m) => ({ ...m, [id]: true }))}>
            Keep it under {TITLE[target]}
          </button>
        </div>
      ) : null}
      {placeholder ? <p className="guided__hint" role="status">Replace the part in [brackets] before saving.</p> : null}

      <div className="guided__help">
        <h3 className="guided__subtitle">Example answers</h3>
        <div className="guided__chips">
          {examples.map((s) => (
            <button key={s} type="button" className="chip-btn" onClick={() => dispatch({ type: 'GUIDE_ANSWER', id, text: s })}>{s}</button>
          ))}
        </div>
        {cloud ? (
          <div className="guided__cloud" aria-live="polite">
            <h3 className="guided__subtitle">Gemini suggestions</h3>
            {current.status === 'loading' ? <p className="guided__muted">Asking Gemini…</p> : null}
            {current.status === 'error' ? <p className="guided__muted">{current.message} The example answers above still work.</p> : null}
            {current.status === 'ready' ? (
              <div className="guided__chips">
                {current.items.map((s) => (
                  <button key={s} type="button" className="chip-btn chip-btn--cloud" onClick={() => dispatch({ type: 'GUIDE_ANSWER', id, text: s })}>{s}</button>
                ))}
              </div>
            ) : null}
            <button type="button" className="btn btn--link" disabled={current.status === 'loading'} onClick={() => setAskSeq((n) => n + 1)}>
              {answer.trim() ? 'Ask Gemini to improve my answer' : 'Ask Gemini again'}
            </button>
            <GeminiNotice />
          </div>
        ) : null}
      </div>

      <div className="guided__actions">
        <button type="button" className="btn btn--primary" disabled={!canSave} onClick={() => dispatch({ type: 'GUIDE_SAVE', id })}>
          Save and continue
        </button>
        <button type="button" className="btn btn--secondary" onClick={() => dispatch({ type: 'GUIDE_SKIP', id })}>
          Not sure, skip for now
        </button>
        <button type="button" className="btn btn--quiet" onClick={() => dispatch({ type: 'GUIDE_BACK' })}>Back</button>
        <button type="button" className="btn btn--link" onClick={() => dispatch({ type: 'OPEN_EDITOR' })}>
          Open full editor
        </button>
      </div>
      <p className="guided__muted">Skipped questions stay in the list to send to your client.</p>
    </section>
  );
}
