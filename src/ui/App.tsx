import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { SAMPLES, type DecisionKey } from '../engine';
import { hasManualChanges } from '../utils/formatters';
import { clearSession, loadSession, saveSession } from '../utils/storage';
import { BriefPanel } from './BriefPanel';
import { Composer } from './Composer';
import { ExportBar } from './ExportBar';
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

function revealLedgerSpan(): void {
  if (typeof document === 'undefined') return;
  const span = document.getElementById('selected-ledger-span');
  if (!span) return;
  const ledger = document.getElementById('proof-ledger');
  const isDesktop = typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 64rem)').matches;
  if (isDesktop && ledger && ledger.scrollHeight > ledger.clientHeight) {
    const lRect = ledger.getBoundingClientRect();
    const sRect = span.getBoundingClientRect();
    const nextTop = ledger.scrollTop + (sRect.top - lRect.top) - ledger.clientHeight / 3;
    ledger.scrollTo({ top: Math.max(0, nextTop), behavior: 'smooth' });
    return;
  }
  if (!isDesktop && typeof span.scrollIntoView === 'function') {
    span.scrollIntoView({ behavior: 'smooth', block: 'center' });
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
  const didRestore = useRef(false);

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

  const review = useMemo(() => deriveReview(state.reviewed), [state.reviewed]);
  const stale = isResultStale(state);
  const editsExist = useMemo(
    () => hasManualChanges(state.draft, state.reviewed?.findingChanges ?? []),
    [state.draft, state.reviewed],
  );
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

  const handleSelectQuoteFromFindings = (findingId: string) => {
    dispatch({ type: 'SELECT_FINDING', id: findingId, fromLedger: false });
    window.requestAnimationFrame(revealLedgerSpan);
  };

  const handleEditInBrief = (key: DecisionKey) => {
    dispatch({ type: 'SET_TAB', tab: 'brief' });
    setFocusFieldDecision((prev) => ({ key, seq: (prev?.seq ?? 0) + 1 }));
  };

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
            <span className="masthead__subtitle">Browser-local only</span>
          </div>
        </div>
        <hr className="rule-double" aria-hidden="true" />
      </header>

      <main id="main-workspace" className="container desk">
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

        <div className="workspace-grid">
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

          <section className="pane-results" aria-label="Review results">
            {!review || !state.draft ? (
              <div className="empty-well">
                <h2>Turn one client message into an honest brief</h2>
                <p className="section-intro">
                  Paste a request and select Review request to separate confirmed commitments from vague words and open decisions.
                </p>
                <div className="empty-well__samples">
                  {SAMPLES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className="btn btn--secondary"
                      onClick={() => dispatch({ type: 'LOAD_SAMPLE', text: s.text })}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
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

                <ReadinessStrip
                  review={review}
                  reviewSeq={state.reviewSeq}
                  onJumpToDecision={(key) => dispatch({ type: 'JUMP_TO_DECISION', key })}
                  exportSlot={(
                    <ExportBar
                      draft={state.draft}
                      review={review}
                      isStale={stale}
                      copyFeedback={state.copyFeedback}
                      onCopyFeedback={(feedback) => dispatch({ type: 'SET_COPY_FEEDBACK', feedback })}
                      onDismissFeedback={() => dispatch({ type: 'DISMISS_COPY_FEEDBACK' })}
                    />
                  )}
                />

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
                  />
                </div>
              </>
            )}
          </section>

          {review ? (
            <ProofLedger
              review={review}
              selectedFindingId={state.selectedFindingId}
              returnToFindingId={state.returnToFindingId}
              onSelectFinding={(id) => dispatch({ type: 'SELECT_FINDING', id, fromLedger: true })}
              onBackToFinding={(id) => dispatch({ type: 'BACK_TO_FINDING', id })}
            />
          ) : null}
        </div>
      </main>

      <footer className="colophon">
        <div className="container colophon__inner">
          <span>BriefReady runs entirely in this browser tab.</span>
          <span>Confirmed details carry verbatim quotes; open items remain To be confirmed.</span>
        </div>
      </footer>
    </div>
  );
}
