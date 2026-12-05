import { useEffect, useMemo, useReducer, useRef, type KeyboardEvent } from 'react';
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
import {
  appReducer,
  deriveReview,
  INITIAL_STATE,
  isResultStale,
  type ResultsTab,
} from './state';

const TAB_ORDER: ResultsTab[] = ['brief', 'questions', 'findings'];

function readTabFromUrl(): ResultsTab | null {
  if (typeof window === 'undefined') return null;
  const param = new URLSearchParams(window.location.search).get('tab');
  if (param === 'brief' || param === 'questions' || param === 'findings') {
    return param;
  }
  return null;
}

function scrollElementIntoView(id: string): void {
  if (typeof document === 'undefined') return;
  const el = document.getElementById(id);
  if (el && typeof el.scrollIntoView === 'function') {
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

export function App() {
  const [state, dispatch] = useReducer(appReducer, INITIAL_STATE);
  const didRestore = useRef(false);
  const tabRefs = useRef<Record<ResultsTab, HTMLButtonElement | null>>({
    brief: null,
    questions: null,
    findings: null,
  });

  // Restore session and ?tab= parameter once on initial mount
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

  // Sync active tab only (never request text) to URL query param
  useEffect(() => {
    if (typeof window === 'undefined' || !state.reviewed) return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', state.activeTab);
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      // Ignore history restrictions in constrained contexts
    }
  }, [state.activeTab, state.reviewed]);

  // Persist current draft and findingOverrides to sessionStorage (never Review)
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
    if (!ok && state.storageOk) {
      dispatch({ type: 'SET_STORAGE_OK', ok: false });
    }
  }, [state.reviewed, state.draft, state.storageOk]);

  const review = useMemo(() => deriveReview(state.reviewed), [state.reviewed]);
  const stale = isResultStale(state);
  const editsExist = useMemo(
    () => hasManualChanges(state.draft, state.reviewed?.findingChanges ?? []),
    [state.draft, state.reviewed],
  );

  const hasCitedFindings = useMemo(
    () =>
      Boolean(
        review &&
          review.findings.some((f) => !f.dismissed && f.kind !== 'missing'),
      ),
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
    window.requestAnimationFrame(() => {
      scrollElementIntoView('selected-ledger-span');
    });
  };

  const handleSelectSpanFromLedger = (findingId: string) => {
    dispatch({ type: 'SELECT_FINDING', id: findingId, fromLedger: true });
  };

  const handleJumpToDecision = (key: DecisionKey) => {
    dispatch({ type: 'JUMP_TO_DECISION', key });
  };

  const handleBackToFinding = (findingId: string) => {
    dispatch({ type: 'BACK_TO_FINDING', id: findingId });
  };

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, current: ResultsTab) => {
    const idx = TAB_ORDER.indexOf(current);
    let nextTab: ResultsTab | null = null;
    if (e.key === 'ArrowRight') nextTab = TAB_ORDER[(idx + 1) % TAB_ORDER.length]!;
    else if (e.key === 'ArrowLeft') nextTab = TAB_ORDER[(idx - 1 + TAB_ORDER.length) % TAB_ORDER.length]!;
    else if (e.key === 'Home') nextTab = TAB_ORDER[0]!;
    else if (e.key === 'End') nextTab = TAB_ORDER[TAB_ORDER.length - 1]!;

    if (nextTab) {
      e.preventDefault();
      dispatch({ type: 'SET_TAB', tab: nextTab });
      tabRefs.current[nextTab]?.focus();
    }
  };

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-workspace">
        Skip to workspace
      </a>

      <header className="masthead">
        <div className="container masthead__inner">
          <div className="masthead__brand">
            <h1 className="masthead__wordmark">BriefReady</h1>
            <span className="masthead__subtitle">
              Evidence-first project brief review
            </span>
          </div>
          <div className="masthead__actions">
            <span className="masthead__subtitle">
              Browser-local only
            </span>
          </div>
        </div>
        <hr className="rule-double" aria-hidden="true" />
      </header>

      <main id="main-workspace" className="container desk">
        {!state.storageOk ? (
          <div className="notice-well notice-well--warn" role="status">
            <span>
              Browser session storage is unavailable here. Your edits still work in memory until you close this tab.
            </span>
          </div>
        ) : null}

        {state.engineError ? (
          <div className="notice-well notice-well--error" role="alert">
            <span>{state.engineError}</span>
            <div className="notice-well__actions">
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => dispatch({ type: 'REVIEW_REQUEST' })}
              >
                Try again
              </button>
              <button
                type="button"
                className="btn btn--quiet"
                onClick={() =>
                  dispatch({
                    type: 'SET_COPY_FEEDBACK',
                    feedback: {
                      kind: 'manual',
                      targetLabel: 'Your pasted request',
                      manualText: state.composerText,
                    },
                  })
                }
              >
                Copy my text
              </button>
              <button
                type="button"
                className="btn btn--quiet"
                onClick={() => dispatch({ type: 'DISMISS_ENGINE_ERROR' })}
              >
                Dismiss
              </button>
            </div>
          </div>
        ) : null}

        <div className="workspace-grid">
          <Composer
            composerText={state.composerText}
            hasReview={Boolean(review)}
            isStale={stale}
            hasEdits={editsExist}
            blankError={state.blankError}
            confirmingClear={state.confirmingClear}
            onChangeText={(text) => dispatch({ type: 'SET_COMPOSER', text })}
            onReview={(keepEdits) => dispatch({ type: 'REVIEW_REQUEST', keepEdits })}
            onLoadSample={(text) => dispatch({ type: 'LOAD_SAMPLE', text })}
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
                    <span>
                      The request changed since this review. Select Review request to update before copying.
                    </span>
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
                  onJumpToDecision={handleJumpToDecision}
                />

                <ExportBar
                  draft={state.draft}
                  review={review}
                  isStale={stale}
                  copyFeedback={state.copyFeedback}
                  onCopyFeedback={(feedback) =>
                    dispatch({ type: 'SET_COPY_FEEDBACK', feedback })
                  }
                  onDismissFeedback={() => dispatch({ type: 'DISMISS_COPY_FEEDBACK' })}
                />

                <div
                  className="results-tablist"
                  role="tablist"
                  aria-label="Review sections"
                >
                  <button
                    ref={(el) => {
                      tabRefs.current.brief = el;
                    }}
                    id="tab-brief"
                    type="button"
                    role="tab"
                    className="results-tab"
                    aria-selected={state.activeTab === 'brief'}
                    aria-controls="panel-brief"
                    tabIndex={state.activeTab === 'brief' ? 0 : -1}
                    onClick={() => dispatch({ type: 'SET_TAB', tab: 'brief' })}
                    onKeyDown={(e) => handleTabKeyDown(e, 'brief')}
                  >
                    Brief and checklist
                  </button>

                  <button
                    ref={(el) => {
                      tabRefs.current.questions = el;
                    }}
                    id="tab-questions"
                    type="button"
                    role="tab"
                    className="results-tab"
                    aria-selected={state.activeTab === 'questions'}
                    aria-controls="panel-questions"
                    tabIndex={state.activeTab === 'questions' ? 0 : -1}
                    onClick={() => dispatch({ type: 'SET_TAB', tab: 'questions' })}
                    onKeyDown={(e) => handleTabKeyDown(e, 'questions')}
                  >
                    <span>Client questions</span>
                    <span className="agate">{includedQuestionsCount}</span>
                  </button>

                  <button
                    ref={(el) => {
                      tabRefs.current.findings = el;
                    }}
                    id="tab-findings"
                    type="button"
                    role="tab"
                    className="results-tab"
                    aria-selected={state.activeTab === 'findings'}
                    aria-controls="panel-findings"
                    tabIndex={state.activeTab === 'findings' ? 0 : -1}
                    onClick={() => dispatch({ type: 'SET_TAB', tab: 'findings' })}
                    onKeyDown={(e) => handleTabKeyDown(e, 'findings')}
                  >
                    <span>Findings</span>
                    <span className="agate">{activeFindingsCount}</span>
                  </button>
                </div>

                <div
                  id="panel-brief"
                  role="tabpanel"
                  aria-labelledby="tab-brief"
                  hidden={state.activeTab !== 'brief'}
                >
                  <BriefPanel
                    draft={state.draft}
                    review={review}
                    onEditField={(key, value) =>
                      dispatch({ type: 'EDIT_FIELD', key, value })
                    }
                    onResetField={(key) => dispatch({ type: 'RESET_FIELD', key })}
                    onToggleChecklist={(id) =>
                      dispatch({ type: 'TOGGLE_CHECKLIST', id })
                    }
                    onEditChecklist={(id, text) =>
                      dispatch({ type: 'EDIT_CHECKLIST', id, text })
                    }
                    onAddChecklist={(text) =>
                      dispatch({ type: 'ADD_CHECKLIST', text })
                    }
                    onRemoveChecklist={(id) =>
                      dispatch({ type: 'REMOVE_CHECKLIST', id })
                    }
                  />
                </div>

                <div
                  id="panel-questions"
                  role="tabpanel"
                  aria-labelledby="tab-questions"
                  hidden={state.activeTab !== 'questions'}
                >
                  <Questions
                    draft={state.draft}
                    review={review}
                    isStale={stale}
                    onEditQuestion={(id, text) =>
                      dispatch({ type: 'EDIT_QUESTION', id, text })
                    }
                    onToggleQuestion={(id) =>
                      dispatch({ type: 'TOGGLE_QUESTION', id })
                    }
                    onAddQuestion={(text) =>
                      dispatch({ type: 'ADD_QUESTION', text })
                    }
                    onMoveQuestion={(id, delta) =>
                      dispatch({ type: 'MOVE_QUESTION', id, delta })
                    }
                    onCopyFeedback={(feedback) =>
                      dispatch({ type: 'SET_COPY_FEEDBACK', feedback })
                    }
                  />
                </div>

                <div
                  id="panel-findings"
                  role="tabpanel"
                  aria-labelledby="tab-findings"
                  hidden={state.activeTab !== 'findings'}
                >
                  <Findings
                    review={review}
                    activeFilter={state.activeFilter}
                    selectedFindingId={state.selectedFindingId}
                    focusFindingSeq={state.focusFindingSeq}
                    focusDecision={state.focusDecision}
                    isActiveTab={state.activeTab === 'findings'}
                    onSetFilter={(filter) =>
                      dispatch({ type: 'SET_FILTER', filter })
                    }
                    onSelectQuote={handleSelectQuoteFromFindings}
                    onConfirmFinding={(id) =>
                      dispatch({ type: 'CONFIRM_FINDING', id })
                    }
                    onDismissFinding={(id) =>
                      dispatch({ type: 'DISMISS_FINDING', id })
                    }
                    onUndoFinding={(id) => dispatch({ type: 'UNDO_FINDING', id })}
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
              onSelectFinding={handleSelectSpanFromLedger}
              onBackToFinding={handleBackToFinding}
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
