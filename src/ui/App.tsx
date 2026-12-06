import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { NeuralAiClient } from '../ai/client';
import { refineEndpoint } from '../ai/cloud';
import type { NeuralProgressEvent } from '../ai/types';
import { analyze, SAMPLES, type DecisionKey } from '../engine';
import { formatFindingReason, hasManualChanges } from '../utils/formatters';
import { prefersReducedMotion } from '../utils/motion';
import { clearSession, loadSession, saveSession } from '../utils/storage';
import { BriefPanel } from './BriefPanel';
import { Composer } from './Composer';
import { ExportBar } from './ExportBar';
import { GuidedReview } from './GuidedReview';
import { Findings } from './Findings';
import { ProofLedger } from './ProofLedger';
import { Questions } from './Questions';
import { ReadinessStrip } from './ReadinessStrip';
import { ResultsTabs } from './ResultsTabs';
import { appReducer, deriveReview, INITIAL_STATE, isResultStale, type ResultsTab } from './state';
import { StatusBanners } from './StatusBanners';

function readTabFromUrl(): ResultsTab | null {
  if (typeof window === 'undefined') return null;
  const param = new URLSearchParams(window.location.search).get('tab');
  return param === 'brief' || param === 'questions' || param === 'findings' ? param : null;
}

function revealLedgerSpan(offset?: number): void {
  if (typeof document === 'undefined') return;
  const ledger = document.getElementById('proof-ledger');
  const span = offset === undefined
    ? document.getElementById('selected-ledger-span')
    : Array.from(ledger?.querySelectorAll<HTMLElement>('[data-quote-start][aria-pressed=true]') ?? [])
      .find((quote) => Number(quote.dataset.quoteStart) <= offset && Number(quote.dataset.quoteEnd) > offset);
  if (!span) return;
  span.focus({ preventScroll: true });
  const behavior = prefersReducedMotion() ? 'instant' : 'smooth';
  const isDesktop = typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 53.75rem)').matches;
  if (isDesktop && ledger && ledger.scrollHeight > ledger.clientHeight) {
    const lRect = ledger.getBoundingClientRect();
    const sRect = span.getBoundingClientRect();
    const stickyHead = ledger.querySelector('.proof-well__head--tracing');
    const visibleTop = Math.max(lRect.top, stickyHead?.getBoundingClientRect().bottom ?? lRect.top);
    const topDelta = sRect.top - visibleTop - 8;
    const bottomDelta = sRect.bottom - lRect.bottom + 8;
    if (topDelta < 0 || bottomDelta > 0) {
      ledger.scrollBy({ top: topDelta < 0 ? topDelta : bottomDelta, behavior });
    }
    return;
  }
  if (!isDesktop && typeof span.scrollIntoView === 'function') {
    span.scrollIntoView({ behavior, block: 'nearest' });
  }
}

const TAB_ORDER: ResultsTab[] = ['brief', 'questions', 'findings'];

export function App() {
  const [state, dispatch] = useReducer(appReducer, INITIAL_STATE);
  // Derived from the previous render (React's "storing information from previous renders" pattern).
  const [tabMotion, setTabMotion] = useState<{ tab: ResultsTab; dir: 'next' | 'prev' }>({
    tab: state.activeTab,
    dir: 'next',
  });
  if (tabMotion.tab !== state.activeTab) {
    setTabMotion({
      tab: state.activeTab,
      dir: TAB_ORDER.indexOf(state.activeTab) >= TAB_ORDER.indexOf(tabMotion.tab) ? 'next' : 'prev',
    });
  }

  const [focusFieldDecision, setFocusFieldDecision] = useState<{ key: DecisionKey; seq: number } | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [mobileOriginalOpen, setMobileOriginalOpen] = useState(false);
  const [returnBriefFocusId, setReturnBriefFocusId] = useState<string | null>(null);
  const [pointingDecision, setPointingDecision] = useState<DecisionKey | null>(null);
  const [reviewClarifications, setReviewClarifications] = useState<Record<string, string>>({});
  const [showAllReviewItems, setShowAllReviewItems] = useState(false);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [aiStatus, setAiStatus] = useState<'off' | 'loading' | 'running' | 'ready' | 'error'>('off');
  const [aiProgress, setAiProgress] = useState<NeuralProgressEvent | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const aiClientRef = useRef<NeuralAiClient | null>(null);
  const aiUnsubRef = useRef<(() => void) | null>(null);
  const aiRunSeqRef = useRef(0);
  const draftHeadingRef = useRef<HTMLHeadingElement>(null);
  const didRestore = useRef(false);
  // A deployment with a Gemini gateway sends review text to Google; one without keeps it all in this tab.
  const cloudConfigured = useMemo(() => refineEndpoint() !== null, []);
  const prevViewRef = useRef(state.view);
  useEffect(() => {
    if (state.view === 'editor' && prevViewRef.current !== 'editor') draftHeadingRef.current?.focus();
    prevViewRef.current = state.view;
  }, [state.view]);

  useEffect(() => {
    return () => {
      aiUnsubRef.current?.();
      aiUnsubRef.current = null;
      aiClientRef.current?.dispose();
      aiClientRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (didRestore.current) return;
    didRestore.current = true;
    const urlTab = readTabFromUrl();
    const { data, ok } = loadSession();
    if (!ok) {
      dispatch({ type: 'SET_STORAGE_OK', ok: false });
      return;
    }
    if (data) {
      dispatch({ type: 'RESTORE_SESSION', session: data });
      if (urlTab) dispatch({ type: 'SET_TAB', tab: urlTab });
    }
  }, []);

  useEffect(() => {
    if (state.reviewSeq > 0) {
      setComposerOpen(false);
      setMobileOriginalOpen(false);
      setReturnBriefFocusId(null);
      setPointingDecision(null);
      setReviewClarifications({});
      setShowAllReviewItems(false);
      draftHeadingRef.current?.focus();
    }
  }, [state.reviewSeq]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      if (state.reviewed) url.searchParams.set('tab', state.activeTab);
      else url.searchParams.delete('tab');
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      // Ignore history restrictions in constrained environments
    }
  }, [state.activeTab, state.reviewed]);

  useEffect(() => {
    if (!didRestore.current) return;
    if (!state.reviewed || !state.draft) {
      clearSession();
      return;
    }
    const ok = saveSession({
      request: state.reviewed.text,
      draft: state.draft,
      findingChanges: state.reviewed.findingChanges,
    });
    if (!ok && state.storageOk) dispatch({ type: 'SET_STORAGE_OK', ok: false });
  }, [state.reviewed, state.draft, state.storageOk]);

  const review = useMemo(
    () => deriveReview(state.reviewed, state.aiEnhanced),
    [state.reviewed, state.aiEnhanced],
  );
  const stale = isResultStale(state);
  const editsExist = useMemo(
    () => hasManualChanges(state.draft, state.reviewed?.findingChanges ?? []),
    [state.draft, state.reviewed],
  );

  const ensureAiClient = (): NeuralAiClient => {
    if (aiClientRef.current) return aiClientRef.current;
    const client = new NeuralAiClient();
    aiUnsubRef.current = client.onProgress((ev) => {
      setAiProgress(ev);
      if (ev.stage === 'error') {
        setAiStatus('error');
        setAiError(ev.status);
      }
    });
    aiClientRef.current = client;
    return client;
  };

  const handleTurnOffAi = () => {
    aiRunSeqRef.current += 1;
    setAiEnabled(false);
    setAiStatus('off');
    setAiProgress(null);
    setAiError(null);
    aiUnsubRef.current?.();
    aiUnsubRef.current = null;
    aiClientRef.current?.dispose();
    aiClientRef.current = null;
    dispatch({ type: 'CLEAR_AI_REVIEW' });
  };

  const handleToggleAi = () => {
    if (aiEnabled) {
      handleTurnOffAi();
      return;
    }
    setAiEnabled(true);
    setAiError(null);
    setAiStatus('loading');
    const client = ensureAiClient();
    if (!state.reviewed) {
      const seq = ++aiRunSeqRef.current;
      void client
        .warmup()
        .then(() => {
          if (aiRunSeqRef.current !== seq) return;
          setAiStatus('ready');
          setAiProgress({ stage: 'done', status: 'On-device AI ready. Paste a request to review.' });
        })
        .catch((err: unknown) => {
          if (aiRunSeqRef.current !== seq) return;
          setAiStatus('error');
          setAiError(err instanceof Error ? err.message : 'Could not download on-device AI models.');
        });
    }
  };

  useEffect(() => {
    if (!aiEnabled || !state.reviewed) return;
    if (state.aiEnhanced && state.aiEnhanced.text === state.reviewed.text) return;

    const targetText = state.reviewed.text;
    const seq = ++aiRunSeqRef.current;
    const client = ensureAiClient();
    setAiError(null);
    setAiStatus((prev) => (prev === 'ready' ? 'running' : 'loading'));

    // Safety invariant #7: ALWAYS feed a fresh Stage 0 rules review to the AI worker.
    const freshStage0 = analyze(targetText);
    void client
      .enhance(freshStage0)
      .then((res) => {
        if (aiRunSeqRef.current !== seq) return;
        const addedCount = res.review.findings.filter((f) => f.source === 'ai').length;
        dispatch({
          type: 'APPLY_AI_REVIEW',
          record: {
            text: targetText,
            review: res.review,
            totalMs: res.bundle.timingsMs.total,
            memoryProfile: res.bundle.memoryProfile,
            addedCount,
          },
        });
        setAiStatus('ready');
      })
      .catch((err: unknown) => {
        if (aiRunSeqRef.current !== seq) return;
        setAiStatus('error');
        setAiError(err instanceof Error ? err.message : 'On-device AI check failed.');
      });
  }, [aiEnabled, state.reviewed, state.aiEnhanced]);
  const hasCitedFindings = useMemo(
    () => Boolean(review && review.findings.some((f) => !f.dismissed && f.kind !== 'missing')),
    [review],
  );
  const activeFindingsCount = useMemo(
    () => (review ? review.findings.filter((f) => !f.dismissed).length : 0),
    [review],
  );
  const includedQuestionsCount = useMemo(
    () => (state.draft ? state.draft.questions.filter((q) => q.included).length : 0),
    [state.draft],
  );
  const nextQuestion = useMemo(
    () => (state.draft ? state.draft.questions.find((q) => q.included) ?? null : null),
    [state.draft],
  );
  const reviewItems = useMemo(
    () => (review ? review.findings.filter((f) => f.kind === 'review' && !f.dismissed && !f.userConfirmed) : []),
    [review],
  );

  const showComposer =
    !review ||
    composerOpen ||
    stale ||
    Boolean(state.blankError) ||
    Boolean(state.tooLongError) ||
    state.confirmingClear ||
    Boolean(state.pendingSampleText);

  const handleSelectQuoteFromFindings = (findingId: string, offset: number, originId: string) => {
    setReturnBriefFocusId(originId);
    setMobileOriginalOpen(true);
    dispatch({ type: 'SELECT_FINDING', id: findingId, fromLedger: false });
    window.requestAnimationFrame(() => revealLedgerSpan(offset));
  };

  const handleTraceFromBrief = (findingId: string, returnElId: string) => {
    setReturnBriefFocusId(returnElId);
    setMobileOriginalOpen(true);
    dispatch({ type: 'SELECT_FINDING', id: findingId, fromLedger: false });
    window.requestAnimationFrame(() => revealLedgerSpan());
  };

  const handleBackFromLedger = (findingId: string) => {
    if (returnBriefFocusId) {
      const targetId = returnBriefFocusId;
      setReturnBriefFocusId(null);
      setMobileOriginalOpen(false);
      window.requestAnimationFrame(() => {
        const el = document.getElementById(targetId);
        if (el) {
          if (typeof el.scrollIntoView === 'function') {
            el.scrollIntoView({ behavior: prefersReducedMotion() ? 'instant' : 'smooth', block: 'nearest' });
          }
          el.focus({ preventScroll: true });
        }
      });
      return;
    }
    dispatch({ type: 'BACK_TO_FINDING', id: findingId });
  };

  const handleOpenOriginalMobile = () => {
    setReturnBriefFocusId('mobile-view-original-btn');
    setMobileOriginalOpen(true);
    window.requestAnimationFrame(() => {
      const heading = document.getElementById('ledger-heading');
      if (heading) {
        if (typeof heading.scrollIntoView === 'function') {
          heading.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        heading.focus();
      }
    });
  };

  const handleOpenEditRequest = () => {
    setComposerOpen(true);
    window.requestAnimationFrame(() => {
      const input = document.getElementById('client-request-input');
      if (input) {
        if (typeof input.scrollIntoView === 'function') {
          input.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        input.focus();
      }
    });
  };

  // "Try this request" runs the real sample path. It asks first when it would replace
  // draft edits or a request the user has typed.
  const handleTryExample = () => {
    const sample = SAMPLES.find((s) => s.id === 'canonical');
    if (!sample) return;
    const typed = state.composerText.trim();
    if (editsExist || (typed.length > 0 && typed !== sample.text)) {
      dispatch({ type: 'REQUEST_LOAD_SAMPLE', text: sample.text });
      return;
    }
    dispatch({ type: 'LOAD_SAMPLE', text: sample.text });
  };

  const handleEditInBrief = (key: DecisionKey) => {
    dispatch({ type: 'SET_TAB', tab: 'brief' });
    setFocusFieldDecision((prev) => ({ key, seq: (prev?.seq ?? 0) + 1 }));
  };

  const handleApplyPointedText = (key: DecisionKey, text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    dispatch({ type: 'EDIT_FIELD', key, value: trimmed });
    setPointingDecision(null);
    dispatch({ type: 'SET_TAB', tab: 'brief' });
    setFocusFieldDecision((prev) => ({ key, seq: (prev?.seq ?? 0) + 1 }));
  };

  const handlePointToIt = (key: DecisionKey) => {
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      const ledgerText = document.querySelector('#proof-ledger .proof-text');
      const sel = window.getSelection();
      const selected = sel && !sel.isCollapsed ? sel.toString().trim() : '';
      if (
        selected &&
        ledgerText &&
        sel?.anchorNode &&
        sel?.focusNode &&
        ledgerText.contains(sel.anchorNode) &&
        ledgerText.contains(sel.focusNode)
      ) {
        handleApplyPointedText(key, selected);
        return;
      }
    }
    setPointingDecision(key);
    setMobileOriginalOpen(true);
    window.requestAnimationFrame(() => {
      const heading = document.getElementById('ledger-heading');
      if (heading) {
        if (typeof heading.scrollIntoView === 'function') {
          heading.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        heading.focus();
      }
    });
  };

  const aiProfileLabel = state.aiEnhanced?.memoryProfile === 'compact' ? 'phone profile' : 'desktop profile';
  // Stage text is announced; the per-file percentage is shown but kept out of the live region.
  const aiStageText =
    aiStatus === 'error'
      ? `On-device AI unavailable: ${aiError ?? 'model download failed'}. Rules review still works.`
      : aiStatus === 'ready' && state.aiEnhanced
        ? state.aiEnhanced.addedCount === 0
          ? `Completed · No additional suggestions (${state.aiEnhanced.totalMs} ms, ${aiProfileLabel}).`
          : `Completed · ${state.aiEnhanced.addedCount} extra suggestion${state.aiEnhanced.addedCount === 1 ? '' : 's'}, marked Unclear for you to confirm (${state.aiEnhanced.totalMs} ms, ${aiProfileLabel}).`
        : aiProgress?.status ??
          'Preparing on-device AI. The first download is about 235 MB on desktop or 110 MB on phones, then it is cached; your text stays in this tab.';
  // Each model downloads several files (config, tokenizer, weights), so the percentage is labelled with
  // the file it belongs to; otherwise a tiny config file at 100% reads as if the whole model were done.
  const aiFileName = aiProgress?.file ? aiProgress.file.split('/').pop() : undefined;
  const aiFileSize = typeof aiProgress?.totalBytes === 'number' && aiProgress.totalBytes >= 1_000_000
    ? `, ${Math.round(aiProgress.totalBytes / 1_000_000)} MB`
    : '';
  const aiPercentText =
    aiStatus !== 'error' && typeof aiProgress?.progress === 'number' && aiProgress.stage !== 'done' && !(aiStatus === 'ready' && state.aiEnhanced)
      ? `${Math.round(aiProgress.progress)}% of ${aiFileName ? `${aiFileName}${aiFileSize}` : 'this file'}`
      : '';

  const composerNode = (
    <Composer
      composerText={state.composerText}
      hasReview={Boolean(review)}
      isStale={stale}
      hasEdits={editsExist}
      blankError={state.blankError}
      tooLongError={state.tooLongError}
      confirmingClear={state.confirmingClear}
      pendingSampleText={state.pendingSampleText}
      onChangeText={(text) => dispatch({ type: 'SET_COMPOSER', text })}
      onReview={(keepEdits) => dispatch({ type: 'REVIEW_REQUEST', keepEdits })}
      onReviewTruncated={() => dispatch({ type: 'REVIEW_TRUNCATED' })}
      onLoadSample={(text) => dispatch({ type: 'LOAD_SAMPLE', text })}
      onRequestLoadSample={(text) => dispatch({ type: 'REQUEST_LOAD_SAMPLE', text })}
      onCancelLoadSample={() => dispatch({ type: 'CANCEL_LOAD_SAMPLE' })}
      onConfirmLoadSample={() => dispatch({ type: 'CONFIRM_LOAD_SAMPLE' })}
      onRequestClear={() => dispatch({ type: 'REQUEST_CLEAR' })}
      onCancelClear={() => dispatch({ type: 'CANCEL_CLEAR' })}
      onConfirmClear={() => dispatch({ type: 'CONFIRM_CLEAR' })}
      onManualCopyText={(text) =>
        dispatch({
          type: 'SET_COPY_FEEDBACK',
          feedback: { kind: 'manual', targetLabel: 'Typed request', manualText: text },
        })
      }
    />
  );

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-workspace">Skip to workspace</a>
      <header className="masthead">
        <div className="container masthead__inner">
          <div className="masthead__brand">
            <h1 className="masthead__wordmark">BriefReady</h1>
            <span className="masthead__subtitle">Evidence-first project brief review</span>
          </div>
          <div className="masthead__actions">
            <span className="masthead__subtitle masthead__privacy">
              {cloudConfigured ? 'Rules run in this tab · Gemini suggests answers' : 'Runs in this tab'}
            </span>

          </div>
        </div>
      </header>

      <main id="main-workspace" className="container desk">
        {aiEnabled ? (
          <section id="ai-status-bar" className="ai-status-bar" aria-label="On-device AI status">
            <div className="ai-status-bar__row">
              <p className="ai-status-bar__text">
                <span aria-live="polite">{aiStageText}</span>
                {aiPercentText ? <span className="ai-status-bar__pct"> {aiPercentText}</span> : null}
              </p>
              <div className="ai-status-bar__actions">
                {aiStatus === 'error' ? (
                  <button
                    type="button"
                    className="btn btn--quiet"
                    onClick={() => {
                      setAiError(null);
                      setAiStatus('loading');
                      const client = ensureAiClient();
                      const seq = ++aiRunSeqRef.current;
                      if (state.reviewed) {
                        const fresh = analyze(state.reviewed.text);
                        void client
                          .enhance(fresh)
                          .then((res) => {
                            if (aiRunSeqRef.current !== seq) return;
                            const addedCount = res.review.findings.filter((f) => f.source === 'ai').length;
                            dispatch({
                              type: 'APPLY_AI_REVIEW',
                              record: {
                                text: state.reviewed!.text,
                                review: res.review,
                                totalMs: res.bundle.timingsMs.total,
                                memoryProfile: res.bundle.memoryProfile,
                                addedCount,
                              },
                            });
                            setAiStatus('ready');
                          })
                          .catch((err: unknown) => {
                            if (aiRunSeqRef.current !== seq) return;
                            setAiStatus('error');
                            setAiError(err instanceof Error ? err.message : 'Retry failed.');
                          });
                      } else {
                        void client
                          .warmup()
                          .then(() => {
                            if (aiRunSeqRef.current === seq) {
                              setAiStatus('ready');
                              setAiProgress({ stage: 'done', status: 'On-device AI ready. Paste a request to review.' });
                            }
                          })
                          .catch((err: unknown) => {
                            if (aiRunSeqRef.current !== seq) return;
                            setAiStatus('error');
                            setAiError(err instanceof Error ? err.message : 'Could not download on-device AI models.');
                          });
                      }
                    }}
                  >
                    Retry
                  </button>
                ) : null}
                <button type="button" className="btn btn--quiet" onClick={handleTurnOffAi}>
                  Turn off
                </button>
              </div>
            </div>
            {(aiStatus === 'loading' || aiStatus === 'running') ? (
              <progress
                className="ai-progress"
                max={100}
                value={typeof aiProgress?.progress === 'number' ? aiProgress.progress : undefined}
                aria-label={typeof aiProgress?.progress === 'number' ? `Download progress for ${aiFileName ?? 'the current model file'}` : 'On-device AI working'}
              />
            ) : null}
          </section>
        ) : null}
        <StatusBanners
          storageOk={state.storageOk}
          engineError={state.engineError}
          onRetryReview={() => dispatch({ type: 'REVIEW_REQUEST' })}
          onCopyRawText={() =>
            dispatch({
              type: 'SET_COPY_FEEDBACK',
              feedback: { kind: 'manual', targetLabel: 'Your pasted request', manualText: state.composerText },
            })
          }
          onDismissError={() => dispatch({ type: 'DISMISS_ENGINE_ERROR' })}
        />

        {!review || !state.draft ? (
          <div className="workspace-grid workspace-grid--empty">
            <div className="opening">
              <h2 className="opening__title">Turn a client request into a brief</h2>
              <p className="opening__lead">
                Paste the client’s message below. BriefReady separates confirmed scope from open questions and links
                every line back to the original wording.
              </p>
              <div className="opening__composer">{composerNode}</div>
            </div>

            <aside className="opening-example" aria-labelledby="opening-example-label">
              <div className="opening-example__head">
                <h3 id="opening-example-label" className="opening-example__label">
                  Example from a client message
                </h3>
                <span className="opening-example__chip">1 uncertainty</span>
              </div>
              <div className="opening-example__card">
                <p className="opening-example__quote">
                  “Build a modern website <span className="example-mark">quickly</span>.”
                </p>
                <div className="opening-example__question">
                  <span className="opening-example__question-label">Client question</span>
                  <p className="opening-example__question-text">What date should the website go live?</p>
                </div>
                <div>
                  <button type="button" className="btn btn--link opening-example__try" onClick={handleTryExample}>
                    Try this request
                  </button>
                </div>
              </div>
            </aside>
          </div>
        ) : state.view !== 'editor' ? (
          <div className="guided-wrap">
            <GuidedReview
              view={state.view}
              review={review}
              draft={state.draft}
              guide={state.guide}
              reviewSeq={state.reviewSeq}
              dispatch={dispatch}
            />
          </div>
        ) : (
          <div className="workspace-grid workspace-grid--reviewed">
            <section className="pane-results pane-sheet" aria-label="Review results">
              <div className="draft-sheet-head">
                <div className="draft-sheet-head__titles">
                  <h2
                    id="brief-heading"
                    ref={draftHeadingRef}
                    tabIndex={-1}
                    className="draft-sheet-title"
                  >
                    Draft brief
                  </h2>
                  <p className="draft-sheet-sub">Editable working sheet</p>
                </div>
                <div className="draft-sheet-head__actions">
                  <ExportBar
                    mode="primary"
                    draft={state.draft}
                    review={review}
                    isStale={stale}
                    copyFeedback={state.copyFeedback}
                    onCopyFeedback={(feedback) => dispatch({ type: 'SET_COPY_FEEDBACK', feedback })}
                    onDismissFeedback={() => dispatch({ type: 'DISMISS_COPY_FEEDBACK' })}
                  />
                  <button type="button" className="btn btn--quiet" onClick={() => dispatch({ type: 'SHOW_SUMMARY' })}>
                    Guided review
                  </button>
                </div>
              </div>

              <ExportBar
                mode="feedback"
                draft={state.draft}
                review={review}
                isStale={stale}
                copyFeedback={state.copyFeedback}
                onCopyFeedback={(feedback) => dispatch({ type: 'SET_COPY_FEEDBACK', feedback })}
                onDismissFeedback={() => dispatch({ type: 'DISMISS_COPY_FEEDBACK' })}
              />

              {stale ? (
                <div className="notice-well notice-well--warn" role="status">
                  <span>The request changed since this review. Select Review request to update before copying.</span>
                </div>
              ) : null}

              {!hasCitedFindings ? (
                <div className="notice-well" role="status">
                  <span>
                    BriefReady did not recognise project details in this text. All 12 decisions stay open, and the questions below can help clarify scope.
                  </span>
                </div>
              ) : null}

              {reviewItems.length > 0 ? (
                <section id="needs-review-section" className="needs-review-box" aria-labelledby="needs-review-heading">
                  <div className="pane-head">
                    <h3 id="needs-review-heading">Needs your review ({reviewItems.length})</h3>
                    <span className="pane-head__meta">Unclassified scope details: check whether each adds a deliverable or feature</span>
                  </div>
                  <ul className="needs-review-list">
                    {(showAllReviewItems ? reviewItems : reviewItems.slice(0, 1)).map((item) => {
                      const clarified = reviewClarifications[item.id] ?? '';
                      const isAdded = Boolean(state.reviewChecklistIds[item.id]);
                      const srcBtnId = `source-review-${item.id}`;
                      const quoteText = item.spans[0]?.text ?? item.value;
                      return (
                        <li key={item.id} className="needs-review-item">
                          <div className="needs-review-item__head">
                            {item.spans.length > 0 ? (
                              <button
                                id={srcBtnId}
                                type="button"
                                className="quote-pill-btn"
                                onClick={() => handleTraceFromBrief(item.id, srcBtnId)}
                              >
                                &ldquo;{quoteText}&rdquo;
                              </button>
                            ) : (
                              <span className="tag-inline">&ldquo;{quoteText}&rdquo;</span>
                            )}
                            {item.source === 'ai' ? <span className="tag-inline">On-device AI</span> : null}
                            <span className="needs-review-item__reason">{formatFindingReason(item)}</span>
                          </div>
                          <label htmlFor={`review-clarify-${item.id}`} className="needs-review-label">
                            What does this mean?
                          </label>
                          <input
                            id={`review-clarify-${item.id}`}
                            type="text"
                            className="field-input"
                            placeholder="Explain what should be built or checked (adds to checklist)…"
                            value={clarified}
                            onChange={(e) => {
                              const next = e.target.value;
                              setReviewClarifications((prev) => ({ ...prev, [item.id]: next }));
                              dispatch({ type: 'CLARIFY_REVIEW_ITEM', findingId: item.id, text: next });
                            }}
                          />
                          <div className="needs-review-actions">
                            {isAdded ? <span className="tag-inline tag-inline--edited">Added to checklist</span> : null}
                            <button
                              type="button"
                              className="btn btn--quiet"
                              onClick={() => dispatch({ type: 'CONFIRM_FINDING', id: item.id })}
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              className="btn btn--quiet"
                              onClick={() => dispatch({ type: 'DISMISS_FINDING', id: item.id })}
                            >
                              Dismiss
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  {reviewItems.length > 1 ? (
                    <div className="needs-review-actions">
                      <button
                        type="button"
                        className="btn btn--quiet"
                        aria-expanded={showAllReviewItems}
                        onClick={() => setShowAllReviewItems((prev) => !prev)}
                      >
                        {showAllReviewItems
                          ? 'Show fewer'
                          : `Show ${reviewItems.length - 1} more to review`}
                      </button>
                    </div>
                  ) : null}
                </section>
              ) : null}

              <ResultsTabs
                activeTab={state.activeTab}
                includedQuestionsCount={includedQuestionsCount}
                activeFindingsCount={activeFindingsCount}
                onSelectTab={(tab) => dispatch({ type: 'SET_TAB', tab })}
              />

              <div id="panel-brief" className="results-panel" data-enter={tabMotion.dir} role="tabpanel" aria-labelledby="tab-brief" hidden={state.activeTab !== 'brief'}>
                <BriefPanel
                  draft={state.draft}
                  review={review}
                  focusFieldDecision={focusFieldDecision}
                  nextQuestion={nextQuestion}
                  includedQuestionsCount={includedQuestionsCount}
                  onOpenQuestionsTab={() => dispatch({ type: 'SET_TAB', tab: 'questions' })}
                  onTraceFinding={handleTraceFromBrief}
                  mobileUtilitySlot={(
                    <div className="mobile-only-bar">
                      <button
                        id="mobile-view-original-btn"
                        type="button"
                        className="btn btn--quiet"
                        aria-expanded={mobileOriginalOpen}
                        onClick={() => {
                          if (mobileOriginalOpen) setMobileOriginalOpen(false);
                          else handleOpenOriginalMobile();
                        }}
                      >
                        {mobileOriginalOpen ? 'Hide original' : 'View original'}
                      </button>
                      <button
                        type="button"
                        className="btn btn--quiet"
                        onClick={handleOpenEditRequest}
                      >
                        Edit request
                      </button>
                    </div>
                  )}
                  moreExportsSlot={(
                    <ExportBar
                      mode="secondary"
                      draft={state.draft}
                      review={review}
                      isStale={stale}
                      copyFeedback={state.copyFeedback}
                      onCopyFeedback={(feedback) => dispatch({ type: 'SET_COPY_FEEDBACK', feedback })}
                      onDismissFeedback={() => dispatch({ type: 'DISMISS_COPY_FEEDBACK' })}
                    />
                  )}
                  reviewDetailsSlot={(
                    <ReadinessStrip
                      review={review}
                      reviewSeq={state.reviewSeq}
                      onJumpToDecision={(key) => dispatch({ type: 'JUMP_TO_DECISION', key })}
                    />
                  )}
                  onEditField={(key, value) => dispatch({ type: 'EDIT_FIELD', key, value })}
                  onResetField={(key) => dispatch({ type: 'RESET_FIELD', key })}
                  onToggleChecklist={(id) => dispatch({ type: 'TOGGLE_CHECKLIST', id })}
                  onEditChecklist={(id, text) => dispatch({ type: 'EDIT_CHECKLIST', id, text })}
                  onAddChecklist={(text) => dispatch({ type: 'ADD_CHECKLIST', text })}
                  onRemoveChecklist={(id) => dispatch({ type: 'REMOVE_CHECKLIST', id })}
                />
              </div>

              <div id="panel-questions" className="results-panel" data-enter={tabMotion.dir} role="tabpanel" aria-labelledby="tab-questions" hidden={state.activeTab !== 'questions'}>
                <Questions
                  draft={state.draft}
                  review={review}
                  isStale={stale}
                  onEditQuestion={(id, text) => dispatch({ type: 'EDIT_QUESTION', id, text })}
                  onToggleQuestion={(id) => dispatch({ type: 'TOGGLE_QUESTION', id })}
                  onAddQuestion={(text) => dispatch({ type: 'ADD_QUESTION', text })}
                  onRemoveQuestion={(id) => dispatch({ type: 'REMOVE_QUESTION', id })}
                  onMoveQuestion={(id, delta) => dispatch({ type: 'MOVE_QUESTION', id, delta })}
                  onCopyFeedback={(feedback) => dispatch({ type: 'SET_COPY_FEEDBACK', feedback })}
                />
              </div>

              <div id="panel-findings" className="results-panel" data-enter={tabMotion.dir} role="tabpanel" aria-labelledby="tab-findings" hidden={state.activeTab !== 'findings'}>
                <Findings
                  review={review}
                  draftQuestionTexts={new Set(state.draft.questions.map((q) => q.text.trim().toLowerCase()))}
                  activeFilter={state.activeFilter}
                  selectedFindingId={state.selectedFindingId}
                  focusFindingSeq={state.focusFindingSeq}
                  focusDecision={state.focusDecision}
                  isActiveTab={state.activeTab === 'findings'}
                  onSetFilter={(filter) => dispatch({ type: 'SET_FILTER', filter })}
                  onSelectQuote={handleSelectQuoteFromFindings}
                  onConfirmFinding={(id) => dispatch({ type: 'CONFIRM_FINDING', id })}
                  onDismissFinding={(id) => dispatch({ type: 'DISMISS_FINDING', id })}
                  onUndoFinding={(id) => dispatch({ type: 'UNDO_FINDING', id })}
                  onEditInBrief={handleEditInBrief}
                  onPointToIt={handlePointToIt}
                  onAddQuestion={(text) => dispatch({ type: 'ADD_QUESTION', text })}
                />
              </div>
            </section>

            <div className="pane-source-col">
              <ProofLedger
                review={review}
                selectedFindingId={state.selectedFindingId}
                returnToFindingId={state.returnToFindingId}
                returnLabel={returnBriefFocusId && !returnBriefFocusId.startsWith('finding-source-') ? 'Back to brief' : 'Back to finding'}
                onVisitSpan={revealLedgerSpan}
                mobileExpanded={mobileOriginalOpen}
                pointingDecision={pointingDecision}
                onApplyPointedText={handleApplyPointedText}
                onCancelPointing={() => setPointingDecision(null)}
                onCloseMobile={() => setMobileOriginalOpen(false)}
                onSelectFinding={(id) => {
                  setReturnBriefFocusId(null);
                  dispatch({ type: 'SELECT_FINDING', id, fromLedger: true });
                }}
                onBackToFinding={handleBackFromLedger}
              />

              <div className="source-actions-bar">
                <button
                  type="button"
                  className="btn btn--quiet"
                  aria-expanded={showComposer}
                  onClick={() => setComposerOpen((prev) => !prev)}
                >
                  {showComposer ? 'Hide request editor' : 'Edit request'}
                </button>
              </div>

              {showComposer ? composerNode : null}
            </div>
          </div>
        )}
      </main>

      <footer className="colophon">
        <div className="container colophon__inner">
          <span>
            {cloudConfigured
              ? 'The rules review runs in this tab. Guided suggestions send the request and the current question to Google Gemini.'
              : 'BriefReady runs entirely in this browser tab.'}
          </span>
          <span>Confirmed details carry verbatim quotes; open items remain To be confirmed.</span>
          {/* The on-device model stays available, with its evidence, but out of the main path. */}
          <details className="local-options">
            <summary>Local analysis options</summary>
            <div className="local-options__body">
              <p>Downloads small models (about 235 MB on desktop, 110 MB on phones) that look for extra details without sending text anywhere.</p>
              <button
                id="on-device-ai-toggle"
                type="button"
                className="btn btn--quiet"
                aria-pressed={aiEnabled}
                onClick={handleToggleAi}
              >
                Use local models
              </button>
            </div>
          </details>
        </div>
      </footer>
    </div>
  );
}
