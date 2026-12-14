import { LiveClientView } from './LiveClientView';
import { LiveInbox } from './LiveInbox';
import { useLiveOwner } from './useLiveOwner';
import { CloudControl, IntelligentEdits, useRefinement } from './IntelligentEdits';
import { useReviewHistory } from './useReviewHistory';
import { readCloudPreference, saveCloudPreference } from './aiEdits';
import { agreementKey, agreementChanges, canConfirmWording, IssueSummary } from './reviewCompletion';
import './reviewUpdates.css';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { projectScope, sampleReply, SAMPLES, scopeOf, settledLaunchCount, recordSentQuestions, type DecisionKey, type Draft, type EditChoice, type ReplyAnalysis } from '../engine';
import { formatFindingReason, hasManualChanges } from '../utils/formatters';
import { prefersReducedMotion } from '../utils/motion';
import {
  clearDraftRecovery,
  clearSession,
  loadDraftRecovery,
  loadSession,
  saveChunkRecovery,
  saveDraftRecovery,
  saveSession,
  shouldPersistSession,
  type DraftRecovery,
  type StoredSession,
} from '../utils/storage';
import { BriefPanel } from './BriefPanel';
import { copyText } from '../utils/clipboard';
import { Composer } from './Composer';
import { ExportBar } from './ExportBar';
import { GuidedReview, type PendingEditControl, type PendingInlineEdit } from './GuidedReview';
import { clientOptions, decisionChanges } from './changes';
import { ClientCheckView } from './ClientCheckView';
import { CLIENT_HASH_PREFIX, readClientShareFromLocation, type ClientSharePayload } from './clientLink';
import { Findings } from './Findings';
import { PrintScopeSheet } from './PrintScopeSheet';
import { ProofLedger } from './ProofLedger';
import { Questions } from './Questions';
import { ReadinessStrip } from './ReadinessStrip';
import { ChecklistPanel } from './ChecklistPanel';
import { ReplyPanel } from './ReplyPanel';
import { getReplyEngine } from './replyRunner';
import { ResultsTabs, TAB_ORDER } from './ResultsTabs';
import { appReducer, deriveReview, INITIAL_STATE, isResultStale, type AppState, type ResultsTab } from './state';
import { StatusBanners } from './StatusBanners';
import { useLocalAi, useLocalAiSettled } from './useLocalAi';
import { useReadiness } from './useReadiness';
import { AiStatus } from './AiStatus';
import { markIntroSeen, REPLAY_INTRO_EVENT } from '../intro/show';
import { SavedBriefsDrawer, type SavedDrawerPendingEditPrompt } from './SavedBriefsDrawer';
import { ReplyReview } from './ReplyReview';
import { beforeChunkReload, reloadOnceForChunkError } from './chunkReload';
import {
  deleteSavedBrief,
  loadSavedBriefs,
  MAX_SAVED_BRIEFS,
  mergeSavedBriefs,
  SAVED_BRIEFS_KEY,
  savedEntryIdentity,
  upsertSavedBrief,
  type SavedBriefEntry,
  type UpsertSavedBriefOptions,
  type UpsertSavedBriefResult,
} from './savedBriefs';

const DeviceCheckPanel = lazy(() =>
  import('./DeviceCheckPanel')
    .then((m) => ({ default: m.DeviceCheckPanel }))
    .catch(() => {
      reloadOnceForChunkError();
      // If offline or storage is blocked, keep the editor mounted so draft text survives.
      return { default: DeviceCheckUnavailable };
    }),
);

function DeviceCheckUnavailable({ onClose }: { onClose: () => void }) {
  return (
    <div className="notice-well notice-well--warn" role="alert">
      <span>Could not load the device check. Save your work before refreshing the page.</span>
      <button type="button" className="btn btn--quiet" onClick={onClose}>Close</button>
    </div>
  );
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




/** Where the ledger's return button leads: the finding, a checklist row or the brief it was traced from. */
function ledgerReturnLabel(returnId: string | null): string {
  if (!returnId || returnId.startsWith('finding-source-')) return 'Back to finding';
  if (/^source-(chk|excl)-/.test(returnId)) return 'Back to checklist';
  return returnId.startsWith('source-review-') ? 'Back to review' : 'Back to brief';
}

export function App() {
  const [fromClient, setFromClient] = useState(false);
  const [clientShare, setClientShare] = useState<{
    payload: ClientSharePayload | null;
    invalid: boolean;
  }>(() =>
    typeof window !== 'undefined'
      ? readClientShareFromLocation(window.location)
      : { payload: null, invalid: false },
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncFromLocation = () => setClientShare(readClientShareFromLocation(window.location));
    window.addEventListener('hashchange', syncFromLocation);
    window.addEventListener('popstate', syncFromLocation);
    return () => {
      window.removeEventListener('hashchange', syncFromLocation);
      window.removeEventListener('popstate', syncFromLocation);
    };
  }, []);

  const clearClientShareFromUrl = () => {
    if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href);
        if (url.hash.startsWith(CLIENT_HASH_PREFIX)) url.hash = '';
        url.searchParams.delete('client');
        window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
      } catch {
        window.location.hash = '';
      }
    }
    setClientShare({ payload: null, invalid: false });
  };

  if (typeof window !== 'undefined' && window.location.hash.startsWith('#live=')) {
    return <LiveClientView key={window.location.hash}/>;
  }
  if (clientShare.payload) {
    return (
      <div className="app-shell">
        <a className="skip-link" href="#main-workspace" onClick={(event) => {
          event.preventDefault();
          document.getElementById('main-workspace')?.focus();
        }}>Skip to scope confirmation</a>
        <header className="masthead">
          <div className="container masthead__inner">
            <div className="masthead__brand">
              <h1 className="masthead__wordmark">BriefReady</h1>
              <span className="masthead__subtitle">Client scope confirmation · No login needed</span>
            </div>
          </div>
        </header>
        <main id="main-workspace" className="container desk" tabIndex={-1}>
          <ClientCheckView
            mode="standalone"
            payload={clientShare.payload}
            onExitStandalone={() => { setFromClient(true); clearClientShareFromUrl(); }}
          />
        </main>
      </div>
    );
  }

  return (
    <BriefReadyWorkspace
      fromClient={fromClient}
      invalidClientHash={clientShare.invalid}
      onDismissInvalidClientHash={clearClientShareFromUrl}
    />
  );
}

function initialWorkspace(): AppState {
  const loaded = loadSession();
  const { data, recoveryText } = loaded;
  const restore = data && (recoveryText !== undefined || shouldPersistSession(data.conversation, data.draft));
  const state = restore
    ? appReducer(INITIAL_STATE, { type: 'RESTORE_SESSION', session: data })
    : { ...INITIAL_STATE, cloudAllowed: readCloudPreference() };
  const restored = recoveryText !== undefined && recoveryText !== state.composerText
    ? appReducer(state, { type: 'SET_COMPOSER', text: recoveryText })
    : state;
  return { ...restored, storageOk: loaded.ok };
}

function currentSession(state: AppState): StoredSession | null {
  if (!state.reviewed || !state.draft) return null;
  return {
    v: 1,
    projectId: state.projectId,
    savedAt: new Date().toISOString(),
    request: state.reviewed.text,
    draft: state.draft,
    findingChanges: state.reviewed.findingChanges,
    view: state.view === 'guide' ? 'review' : state.view,
    conversation: state.conversation ?? { request: state.reviewed.text, replies: [] },
    appliedReplies: state.appliedReplies,
    replyChangedDecisions: state.replyChangedDecisions,
    activeLedgerDoc: state.activeLedgerDoc,
    reviewChecklistIds: state.reviewChecklistIds,
  };
}

function BriefReadyWorkspace({
  fromClient,
  invalidClientHash,
  onDismissInvalidClientHash,
}: {
  fromClient: boolean;
  invalidClientHash: boolean;
  onDismissInvalidClientHash: () => void;
}) {
  // Leaving a standalone link opens a blank workspace. Keep any previous draft private until resumed.
  const [resume, setResume] = useState(() => fromClient ? loadSession().data : null);
  const [state, dispatch] = useReducer(appReducer, INITIAL_STATE, () => (fromClient ? INITIAL_STATE : initialWorkspace()));
  const [draftRecovery, setDraftRecovery] = useState<DraftRecovery | null>(() => {
    if (resume) return null;
    if (fromClient) return loadDraftRecovery();
    if (state.reviewed || state.composerText) return null;
    return loadDraftRecovery();
  });
  const [pendingSharedText, setPendingSharedText] = useState<string | null>(null);
  const [confirmingHomeClear, setConfirmingHomeClear] = useState(false);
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
  const returnBriefFocusIdRef = useRef<string | null>(null);
  const setReturnFocusTarget = (id: string | null) => {
    returnBriefFocusIdRef.current = id;
    setReturnBriefFocusId(id);
  };
  // "Needs your review" stays one line until opened, so it does not crowd every step of the editor.
  const [reviewBoxOpen, setReviewBoxOpen] = useState(false);
  const [pointingDecision, setPointingDecision] = useState<DecisionKey | null>(null);
  const [reviewClarifications, setReviewClarifications] = useState<Record<string, string>>({});
  const [showAllReviewItems, setShowAllReviewItems] = useState(false);

  const [finishOpenSeq, setFinishOpenSeq] = useState(0);
  const [printSheetActive, setPrintSheetActive] = useState(false);
  const [printOverrideDraft, setPrintOverrideDraft] = useState<Draft | null>(null);
  const [pendingReplyIsExample, setPendingReplyIsExample] = useState(false);
  const [savedBriefs, setSavedBriefs] = useState<SavedBriefEntry[]>(() => loadSavedBriefs());
  const [savedDrawerOpen, setSavedDrawerOpen] = useState(false);
  const [savedCapacityNotice, setSavedCapacityNotice] = useState(false);
  const [drawerSaveEvent, setDrawerSaveEvent] = useState<{ seq: number; result: UpsertSavedBriefResult } | null>(null);
  const [pendingInlineEdit, setPendingInlineEdit] = useState<PendingInlineEdit | null>(null);
  const [deferredAction, setDeferredAction] = useState<{
    label: string;
    run: (nextState: AppState) => void;
    inDrawer?: boolean;
  } | null>(null);
  const pendingEditControlRef = useRef<PendingEditControl | null>(null);
  const savedBaseRef = useRef<{ identity: string; revision: number; session: StoredSession } | null>(null);
  useEffect(() => {
    const initial = currentSession(state);
    if (!initial || savedBaseRef.current) return;
    const id = savedEntryIdentity(initial);
    const match = savedBriefs.find((e) => savedEntryIdentity(e.session) === id);
    if (match) {
      savedBaseRef.current = {
        identity: id,
        revision: match.revision ?? 1,
        session: match.session,
      };
    }
    // Initialize baseline once for an already-loaded saved project on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!pendingInlineEdit && deferredAction) {
      setDeferredAction(null);
    }
  }, [pendingInlineEdit, deferredAction]);
  // Local models are part of every review: they preload while typing and refine each result.
  const localAi = useLocalAi({
    projectId: state.projectId,
    reviewSeq: state.reviewSeq,
    composerText: state.composerText,
    reviewed: state.reviewed,
    aiEnhanced: state.aiEnhanced,
    dispatch,
  });
  const readiness = useReadiness();
  const localSettled = useLocalAiSettled(localAi, state.reviewed?.text ?? null, `${state.projectId}:${state.reviewSeq}`);
  const draftHeadingRef = useRef<HTMLHeadingElement>(null);
  const savedBriefsBtnRef = useRef<HTMLButtonElement>(null);
  const deviceCheckReturnRef = useRef<HTMLElement | null>(null);
  const revealLedgerFrameRef = useRef<number | null>(null);
  const pointingFocusFrameRef = useRef<number | null>(null);
  const cancelPointingFocusFrame = useCallback(() => {
    if (pointingFocusFrameRef.current !== null) {
      window.cancelAnimationFrame(pointingFocusFrameRef.current);
      pointingFocusFrameRef.current = null;
    }
  }, []);
  useEffect(() => cancelPointingFocusFrame, [cancelPointingFocusFrame]);
  const prevViewRef = useRef(state.view);
  const updating = useRef(false);
  useEffect(() => {
    if (state.view === 'editor' && prevViewRef.current !== 'editor') draftHeadingRef.current?.focus();
    prevViewRef.current = state.view;
  }, [state.view]);

  // Handle Android PWA share targets after reading the session, before stripping the URL parameters.
  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href);
        const sharedText = url.searchParams.get('text')?.trim() ?? '';
        const sharedTitle = url.searchParams.get('title')?.trim() ?? '';
        const combined = [sharedTitle, sharedText].filter(Boolean).join('\n\n').trim();
        if (combined) {
          if (!state.composerText && !state.reviewed) {
            dispatch({ type: 'SET_COMPOSER', text: combined });
          } else {
            setPendingSharedText(combined);
          }
        }
        if (url.searchParams.has('text') || url.searchParams.has('title')) {
          url.searchParams.delete('text');
          url.searchParams.delete('title');
          window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
        }
      } catch {
        // Ignore URL parsing issues in constrained hosts.
      }
    }
  }, []);

  useLayoutEffect(() => beforeChunkReload(() => {
    if (!state.reviewed && !state.composerText) return true;
    updating.current = saveChunkRecovery(state.composerText, currentSession(state));
    if (!updating.current) dispatch({ type: 'SET_STORAGE_OK', ok: false });
    return updating.current;
  }), [state]);

  const review = useMemo(
    () => deriveReview(state.reviewed, state.aiEnhanced),
    [state.reviewed, state.aiEnhanced],
  );
  const stale = isResultStale(state);
  const refinement = useRefinement(review,state.draft,state.reviewSeq,state.cloudAllowed && !stale,localSettled);
  const changeCloud=(enabled:boolean)=>{
    saveCloudPreference(enabled);
    dispatch({type:'SET_CLOUD_CONSENT',enabled});
  };
  const currentAgreement=useMemo(()=>review && state.draft ? agreementKey(state.draft,review) : '',[review,state.draft]);
  const previous=state.draft?.finishedAgreement;
  const changedAfterFinish=Boolean(previous && previous !== currentAgreement);
  const finishedReview=Boolean(previous && previous===currentAgreement && !stale);
  const editsExist = useMemo(
    () => hasManualChanges(state.draft, state.reviewed?.findingChanges ?? [], review, state.appliedReplies.length),
    [state.draft, state.reviewed, review, state.appliedReplies.length],
  );

  useEffect(() => {
    if (updating.current || (resume && !state.reviewed)) return;
    if (draftRecovery && !state.reviewed && !state.composerText) return;
    if (resume) setResume(null);
    if (draftRecovery) setDraftRecovery(null);
    const session = currentSession(state);
    // Write the replacement first. A quota error must leave the last good copy intact.
    let ok: boolean;
    if (session && shouldPersistSession(state.conversation, state.draft)) {
      const saved = stale ? saveChunkRecovery(state.composerText, session) : saveSession(session);
      ok = saved && clearDraftRecovery();
    } else if (state.composerText.trim() || (session && (stale || editsExist))) {
      ok = saveDraftRecovery({
        composerText: state.composerText,
        ...(session ? { session } : {}),
      }) && clearSession();
    } else {
      ok = clearDraftRecovery() && clearSession();
    }
    if (ok !== state.storageOk) dispatch({ type: 'SET_STORAGE_OK', ok });
  }, [
    draftRecovery,
    editsExist,
    stale,
    resume,
    state.activeLedgerDoc,
    state.appliedReplies,
    state.composerText,
    state.conversation,
    state.draft,
    state.projectId,
    state.replyChangedDecisions,
    state.reviewChecklistIds,
    state.reviewed,
    state.storageOk,
    state.view,
  ]);

  // Ask the browser to confirm before reloading or leaving whenever the user has active work.
  const hasWorkToLose = Boolean(state.reviewed) || state.composerText.trim().length > 0;
  useEffect(() => {
    if (!hasWorkToLose || typeof window === 'undefined') return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (updating.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasWorkToLose]);

  const canPrintSheet = Boolean(!stale && review && state.draft);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onBeforePrint = () => flushSync(() => setPrintSheetActive(canPrintSheet));
    const onAfterPrint = () => {
      setPrintSheetActive(false);
      setPrintOverrideDraft(null);
    };
    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('afterprint', onAfterPrint);
    return () => {
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', onAfterPrint);
    };
  }, [canPrintSheet]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === SAVED_BRIEFS_KEY) {
        setSavedBriefs(loadSavedBriefs());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const handlePrintScope = (overrideDraft?: Draft) => {
    if (!canPrintSheet || !finishedReview) return;
    flushSync(() => {
      if (overrideDraft) setPrintOverrideDraft(overrideDraft);
      setPrintSheetActive(true);
    });
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
    }
  };

  const guardPendingEdit = (
    actionLabel: string,
    run: (nextState: AppState) => void,
    inDrawer = false,
  ): boolean => {
    if (!pendingInlineEdit || !pendingEditControlRef.current) {
      run(state);
      return true;
    }
    setDeferredAction({ label: actionLabel, run, inDrawer });
    return false;
  };

  useReviewHistory(state.draft && !stale ? state.projectId : null, state.view, step =>
    guardPendingEdit('change review steps', () => dispatch({ type: 'GO_STEP', step })),
  );

  const handleSavePendingEditAndContinue = () => {
    const deferred = deferredAction;
    const control = pendingEditControlRef.current;
    const act = control?.commitAction() ?? null;
    const nextState = act ? appReducer(state, act) : state;
    if (act) dispatch(act);
    control?.discard();
    setDeferredAction(null);
    setPendingInlineEdit(null);
    deferred?.run(nextState);
  };

  const handleDiscardPendingEditAndContinue = () => {
    const deferred = deferredAction;
    pendingEditControlRef.current?.discard();
    setDeferredAction(null);
    setPendingInlineEdit(null);
    deferred?.run(state);
  };

  const handleReturnToPendingEdit = () => {
    setDeferredAction(null);
    if (savedDrawerOpen) setSavedDrawerOpen(false);
    window.requestAnimationFrame(() => pendingEditControlRef.current?.focus());
  };

  const commitSaveCurrentBrief = (
    options?: UpsertSavedBriefOptions & { auto?: boolean },
    stateOverride?: AppState,
  ): UpsertSavedBriefResult => {
    const target = stateOverride ?? state;
    const session = currentSession(target);
    if (!session || isResultStale(target)) {
      return {
        entries: savedBriefs,
        saved: savedBriefs[0] ?? {
          id: 'empty',
          title: 'Project brief',
          savedAt: new Date().toISOString(),
          confirmedCount: 0,
          openCount: 0,
          replyCount: 0,
          session: session ?? {
            v: 1,
            savedAt: new Date().toISOString(),
            request: target.composerText,
            draft: target.draft!,
            findingChanges: [],
          },
        },
        ok: false,
        reason: 'storage',
      };
    }
    const targetReview = stateOverride
      ? deriveReview(stateOverride.reviewed, stateOverride.aiEnhanced)
      : review;
    const identity = savedEntryIdentity(session);
    const matchingBase = savedBaseRef.current?.identity === identity ? savedBaseRef.current : null;
    const saved = upsertSavedBrief(session, undefined, targetReview ?? undefined, {
      ...options,
      ...(matchingBase ? { baseSession: matchingBase.session, baseRevision: matchingBase.revision } : {}),
    });
    if (saved.ok) {
      setSavedBriefs(saved.entries);
      setSavedCapacityNotice(false);
      savedBaseRef.current = {
        identity: savedEntryIdentity(saved.saved.session),
        revision: saved.saved.revision ?? 1,
        session: saved.saved.session,
      };
      if (saved.mergedSession) {
        dispatch({ type: 'SYNC_MERGED_DRAFT', session: saved.mergedSession });
      }
    } else if (saved.reason === 'capacity' && options?.auto) {
      setSavedCapacityNotice(true);
    }
    return saved;
  };

  const handleSaveCurrentBriefFromDrawer = (options?: UpsertSavedBriefOptions): UpsertSavedBriefResult => {
    if (pendingInlineEdit && pendingEditControlRef.current) {
      let blockedResult: UpsertSavedBriefResult | null = null;
      guardPendingEdit(
        'save this brief',
        (nextState) => {
          const res = commitSaveCurrentBrief(options, nextState);
          setDrawerSaveEvent((prev) => ({ seq: (prev?.seq ?? 0) + 1, result: res }));
          blockedResult = res;
        },
        true,
      );
      if (blockedResult) return blockedResult;
      return {
        entries: savedBriefs,
        saved: savedBriefs[0]!,
        ok: false,
      };
    }
    return commitSaveCurrentBrief(options);
  };

  const handleAutoSaveCurrentBrief = (): boolean => {
    const res = commitSaveCurrentBrief({ auto: true });
    return res.ok || res.reason === 'capacity';
  };

  const live=useLiveOwner(state.projectId,state.draft,review,Boolean(!stale&&review&&state.draft&&!state.replyPanelOpen&&!state.pendingReplyAnalysis),dispatch,handleAutoSaveCurrentBrief);
  const savedCursor = useRef('');
  useEffect(()=>{
    if (!state.draft || !live.url || stale) return;
    const key=state.projectId+':'+live.version+':'+state.draft.liveCursor+':'+JSON.stringify(state.draft.liveHistory?.map(h=>h.status));
    if(key===savedCursor.current)return;
    savedCursor.current=key;
    if(!handleAutoSaveCurrentBrief()) dispatch({type:'SET_STORAGE_OK',ok:false});
  },[state.projectId,live.version,live.url,state.draft?.liveCursor,state.draft?.liveHistory,stale]);

  const jumpToLiveReplies = useCallback(() => {
    window.requestAnimationFrame(() => {
      const section = document.getElementById('live-reply-review');
      if (section && typeof section.scrollIntoView === 'function') {
        section.scrollIntoView({ behavior: prefersReducedMotion() ? 'instant' : 'smooth', block: 'start' });
      }
      document.getElementById('live-inbox-heading')?.focus({ preventScroll: true });
    });
  }, []);

  const prevLiveReplySeqRef = useRef(state.liveReplySeq);
  useEffect(() => {
    const prev = prevLiveReplySeqRef.current;
    prevLiveReplySeqRef.current = state.liveReplySeq;
    if (state.liveReplySeq > prev && state.liveReplySeq > 0) {
      jumpToLiveReplies();
    }
  }, [state.liveReplySeq, jumpToLiveReplies]);

  const handleLoadSavedBrief = (entry: SavedBriefEntry) => {
    pendingEditControlRef.current?.discard();
    setDeferredAction(null);
    setPendingInlineEdit(null);
    savedBaseRef.current = {
      identity: savedEntryIdentity(entry.session),
      revision: entry.revision ?? 1,
      session: entry.session,
    };
    setSavedDrawerOpen(false);
    setPendingReplyIsExample(false);
    dispatch({ type: 'RESTORE_SESSION', session: entry.session });
  };

  const handleDeleteSavedBrief = (id: string) => {
    const next = deleteSavedBrief(id);
    if (!next) return false;
    setSavedBriefs(next);
    return true;
  };

  const handleImportSavedBriefs = (entries: SavedBriefEntry[]) => {
    const merged = mergeSavedBriefs(entries);
    if (merged.ok) setSavedBriefs(merged.entries);
    return { ok: merged.ok, addedCount: merged.addedCount, updatedCount: merged.updatedCount, skippedCount: merged.skippedCount };
  };

  const handleCloseSavedDrawer = useCallback(() => {
    setSavedDrawerOpen(false);
    window.requestAnimationFrame(() => savedBriefsBtnRef.current?.focus());
  }, []);

  const hasReviewed = Boolean(state.reviewed);
  useEffect(() => {
    if (state.reviewSeq <= 0) return;
    markIntroSeen();
    setComposerOpen(isResultStale(state));
    setMobileOriginalOpen(false);
    setReturnFocusTarget(null);
    cancelPointingFocusFrame();
    setPointingDecision(null);
    setReviewClarifications({});
    setShowAllReviewItems(false);
    setReviewBoxOpen(false);
    draftHeadingRef.current?.focus();
  }, [state.reviewSeq]);

  useEffect(() => {
    if (hasReviewed) return;
    setComposerOpen(false);
    setMobileOriginalOpen(false);
    setReturnFocusTarget(null);
    cancelPointingFocusFrame();
    setPointingDecision(null);
    setReviewClarifications({});
    setShowAllReviewItems(false);
    setReviewBoxOpen(false);
  }, [hasReviewed]);

  useEffect(() => {
    if (state.replyPanelOpen) setSavedDrawerOpen(false);
  }, [state.replyPanelOpen]);

  useEffect(() => {
    if (state.view !== 'editor') {
      cancelPointingFocusFrame();
      setPointingDecision(null);
      setReturnFocusTarget(null);
      setMobileOriginalOpen(false);
    }
  }, [state.view]);

  useEffect(() => {
    setConfirmingHomeClear(false);
  }, [state.reviewSeq]);

  const reviewReady = review;
  void reviewReady;

  const hasCitedFindings = useMemo(
    () => Boolean(review && review.findings.some((f) => !f.dismissed && f.kind !== 'missing')),
    [review],
  );
  const activeFindingsCount = useMemo(
    () => (review ? review.findings.filter((f) => !f.dismissed).length : 0),
    [review],
  );
  const includedQuestionsCount = useMemo(
    () => (state.draft ? state.draft.questions.filter((q) => q.included && q.text.trim()).length : 0),
    [state.draft],
  );
  const nextQuestion = useMemo(
    () => (state.draft ? state.draft.questions.find((q) => q.included && q.text.trim()) ?? null : null),
    [state.draft],
  );
  // The Brief step counts settled launch decisions; the Checklist step counts shared projection + side items.
  const settledDecisionsCount = useMemo(
    () => (state.draft ? settledLaunchCount(state.draft, review ?? undefined) : 0),
    [state.draft, review],
  );
  const checklistCount = useMemo(() => {
    if (!state.draft) return 0;
    const scope = projectScope(state.draft, review ?? undefined);
    const laterAndSides = state.draft.checklist.filter(
      (c) => !c.open && c.kind !== 'exclusion' && (scopeOf(c) === 'later' || c.kind === 'responsibility' || c.kind === 'constraint'),
    ).length;
    return scope.launch.length + scope.exclusions.length + laterAndSides;
  }, [state.draft, review]);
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
    setReturnFocusTarget(originId);
    setMobileOriginalOpen(true);
    const finding = review?.findings.find((f) => f.id === findingId);
    const matchingSpan = finding?.spans.find((s) => s.start === offset) ?? finding?.spans[0];
    if (matchingSpan && matchingSpan.doc !== state.activeLedgerDoc) {
      dispatch({ type: 'SET_ACTIVE_LEDGER_DOC', doc: matchingSpan.doc });
    }
    dispatch({ type: 'SELECT_FINDING', id: findingId, fromLedger: false });
    if (revealLedgerFrameRef.current !== null) window.cancelAnimationFrame(revealLedgerFrameRef.current);
    revealLedgerFrameRef.current = window.requestAnimationFrame(() => {
      revealLedgerFrameRef.current = null;
      revealLedgerSpan(offset);
    });
  };

  const handleTraceFromBrief = (findingId: string, returnElId: string) => {
    setReturnFocusTarget(returnElId);
    setMobileOriginalOpen(true);
    const finding = review?.findings.find((f) => f.id === findingId);
    const firstDoc = finding?.spans[0]?.doc;
    if (firstDoc && firstDoc !== state.activeLedgerDoc) {
      dispatch({ type: 'SET_ACTIVE_LEDGER_DOC', doc: firstDoc });
    }
    dispatch({ type: 'SELECT_FINDING', id: findingId, fromLedger: false });
    if (revealLedgerFrameRef.current !== null) window.cancelAnimationFrame(revealLedgerFrameRef.current);
    revealLedgerFrameRef.current = window.requestAnimationFrame(() => {
      revealLedgerFrameRef.current = null;
      revealLedgerSpan();
    });
  };

  const exampleReply = useMemo(() => {
    if (!state.replyPanelOpen || !review || !state.draft) return null;
    return sampleReply(state.conversation ?? { request: review.request, replies: [] }, review, state.draft);
  }, [state.replyPanelOpen, review, state.draft, state.conversation]);

  const handleCheckReply = (replyText: string, meta?: { isExample?: boolean; scopeId?: string }) => {
    if (!review || !state.draft) return;
    setPendingReplyIsExample(Boolean(meta?.isExample));
    const conv = state.conversation ?? { request: review.request, replies: [] };
    const analysis: ReplyAnalysis = getReplyEngine().analyzeReply(
      conv,
      review,
      state.draft,
      replyText,
      meta?.scopeId ? { scopeId: meta.scopeId } : undefined,
    );
    dispatch({ type: 'SET_REPLY_ANALYSIS', analysis });
  };

  const handlePreviewClientReply = (replyText: string) => {
    if (!review || !state.draft) return;
    setPendingReplyIsExample(false);
    const recordedDraft = recordSentQuestions(state.draft, (q) => clientOptions(q, state.draft!));
    dispatch({ type: 'RECORD_SENT_QUESTIONS' });
    const conv = state.conversation ?? { request: review.request, replies: [] };
    const analysis: ReplyAnalysis = getReplyEngine().analyzeReply(conv, review, recordedDraft, replyText);
    dispatch({ type: 'SET_REPLY_ANALYSIS', analysis });
  };

  const handleApplyReply = (acceptedIds: string[], choices: Record<string, EditChoice>) => {
    if (!state.pendingReplyAnalysis) return;
    setPendingReplyIsExample(false);
    dispatch({ type: 'APPLY_REPLY', analysis: state.pendingReplyAnalysis, acceptedIds, choices });
  };

  const handleBackFromLedger = (findingId: string) => {
    if (revealLedgerFrameRef.current !== null) {
      window.cancelAnimationFrame(revealLedgerFrameRef.current);
      revealLedgerFrameRef.current = null;
    }
    const targetId = returnBriefFocusIdRef.current ?? returnBriefFocusId;
    if (targetId) {
      setReturnFocusTarget(null);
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
    setReturnFocusTarget('mobile-view-original-btn');
    setMobileOriginalOpen(true);
    window.requestAnimationFrame(() => {
      const heading = document.getElementById('ledger-heading');
      if (heading) {
        if (typeof heading.scrollIntoView === 'function') {
          heading.scrollIntoView({ behavior: prefersReducedMotion() ? 'instant' : 'smooth', block: 'start' });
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
          input.scrollIntoView({ behavior: prefersReducedMotion() ? 'instant' : 'smooth', block: 'center' });
        }
        input.focus();
      }
    });
  };

  // "Try this request" runs the real sample path. It asks first when it would replace
  // draft edits or a request the user has typed.
  const handleTrySampleById = (sampleId: string) => {
    const sample = SAMPLES.find((s) => s.id === sampleId);
    if (!sample) return;
    const typed = state.composerText.trim();
    if (editsExist || (typed.length > 0 && typed !== sample.text)) {
      dispatch({ type: 'REQUEST_LOAD_SAMPLE', text: sample.text });
      return;
    }
    dispatch({ type: 'LOAD_SAMPLE', text: sample.text });
  };
  const handleTryExample = () => handleTrySampleById('canonical');

  const handleEditInBrief = (key: DecisionKey) => {
    dispatch({ type: 'SET_TAB', tab: 'brief' });
    setFocusFieldDecision((prev) => ({ key, seq: (prev?.seq ?? 0) + 1 }));
  };

  const handleEditorStep = (tab: ResultsTab) => {
    dispatch({ type: 'SET_TAB', tab });
    window.requestAnimationFrame(() => {
      const targetId = { brief: 'brief-heading', checklist: 'checklist-heading', questions: 'questions-heading', findings: 'findings-heading' }[tab];
      const el = document.getElementById(targetId);
      if (el) {
        if (typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ behavior: prefersReducedMotion() ? 'instant' : 'smooth', block: 'start' });
        }
        el.focus({ preventScroll: true });
      }
    });
  };

  const handleFinishReview = () => {
    guardPendingEdit('finish the review', (nextState) => {
      const nextReview = nextState === state ? review : deriveReview(nextState.reviewed, nextState.aiEnhanced);
      const nextAgreement = nextReview && nextState.draft ? agreementKey(nextState.draft, nextReview) : currentAgreement;
      if (!nextAgreement || isResultStale(nextState)) return;
      const stayingInAsk = nextState.view === 'ask';
      dispatch({ type: 'FINISH_REVIEW', key: nextAgreement });
      setFinishOpenSeq((seq) => seq + 1);
      if (nextState.view === 'editor') {
        dispatch({ type: 'SHOW_SUMMARY' });
      }
      window.requestAnimationFrame(() => {
        const target = stayingInAsk
          ? (document.getElementById('ask-final-outputs') ?? document.getElementById('ask-heading'))
          : (document.getElementById('editor-finish-heading') ?? document.getElementById('guided-heading'));
        if (target) {
          if (typeof target.scrollIntoView === 'function') {
            target.scrollIntoView({ behavior: prefersReducedMotion() ? 'instant' : 'smooth', block: 'start' });
          }
          target.focus({ preventScroll: true });
        }
      });
    });
  };

  const handleGoHome = (triggerEl: HTMLElement) => {
    if (editsExist) {
      setConfirmingHomeClear(true);
      return;
    }
    if (review || state.composerText.trim().length > 0) {
      clearDraftRecovery();
      dispatch({ type: 'CONFIRM_CLEAR' });
      window.requestAnimationFrame(() => {
        const input = document.getElementById('client-request-input');
        input?.focus({ preventScroll: false });
      });
      return;
    }
    window.dispatchEvent(new CustomEvent(REPLAY_INTRO_EVENT, { detail: triggerEl }));
  };

  const handleApplyPointedText = (key: DecisionKey, text: string) => {
    const trimmed = text.replace(/\s+/g, ' ').trim().slice(0, 400);
    if (!trimmed) return;
    cancelPointingFocusFrame();
    dispatch({ type: 'EDIT_FIELD', key, value: trimmed });
    setPointingDecision(null);
    dispatch({ type: 'SET_TAB', tab: 'brief' });
    setFocusFieldDecision((prev) => ({ key, seq: (prev?.seq ?? 0) + 1 }));
  };

  const handlePointToIt = (key: DecisionKey) => {
    cancelPointingFocusFrame();
    window.getSelection()?.removeAllRanges();
    setPointingDecision(key);
    setMobileOriginalOpen(true);
    pointingFocusFrameRef.current = window.requestAnimationFrame(() => {
      pointingFocusFrameRef.current = null;
      const ledger = document.getElementById('proof-ledger');
      const sel = window.getSelection();
      const hasLedgerSelection = Boolean(
        ledger &&
          sel &&
          !sel.isCollapsed &&
          ((sel.anchorNode && ledger.contains(sel.anchorNode)) ||
            (sel.focusNode && ledger.contains(sel.focusNode))),
      );
      const activeInBanner = Boolean(
        document.activeElement instanceof Element &&
          document.activeElement.closest('.pointing-banner'),
      );
      if (hasLedgerSelection || activeInBanner) return;
      const heading = document.getElementById('ledger-heading');
      if (heading) {
        if (typeof heading.scrollIntoView === 'function') {
          heading.scrollIntoView({ behavior: prefersReducedMotion() ? 'instant' : 'smooth', block: 'start' });
        }
        heading.focus();
      }
    });
  };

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
      onConfirmClear={() => {
        clearDraftRecovery();
        dispatch({ type: 'CONFIRM_CLEAR' });
      }}
      onManualCopyText={(text) =>
        dispatch({
          type: 'SET_COPY_FEEDBACK',
          feedback: { kind: 'manual', targetLabel: 'Typed request', manualText: text },
        })
      }
      onCopiedSourceText={() =>
        dispatch({
          type: 'SET_COPY_FEEDBACK',
          feedback: { kind: 'copied', targetLabel: 'Typed request copied', manualText: '' },
        })
      }
    />
  );

  // Phones: View original and Edit request, under the main list of whichever step is open (one copy in the
  // page at a time, so the button id stays unique). Wider screens keep the original beside the sheet.
  const mobileUtilityBar = (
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
      <button type="button" className="btn btn--quiet" onClick={handleOpenEditRequest}>
        Edit request
      </button>
    </div>
  );

  return (
    <div className={`app-shell${printSheetActive && canPrintSheet ? ' app-shell--printing-sheet' : ''}`}>
      <a className="skip-link" href="#main-workspace">Skip to workspace</a>
      <header className="masthead">
        <div className="container masthead__inner">
          <div className="masthead__brand">
            <h1 className="masthead__wordmark">
              <button
                type="button"
                className="masthead__home"
                title={review || state.composerText.trim() ? 'Back to paste a new request' : 'Play the intro again'}
                onClick={(e) => handleGoHome(e.currentTarget)}
              >
                BriefReady
              </button>
            </h1>
            <span className="masthead__subtitle">Evidence-first project brief review</span>
          </div>
          <div className="masthead__actions">
            <AiStatus
              readiness={readiness}
              onOpenDeviceCheck={() => {
                deviceCheckReturnRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
                setSavedDrawerOpen(false);
                dispatch({ type: 'OPEN_DEVICE_CHECK' });
              }}
            />
          </div>
        </div>
      </header>

      <main id="main-workspace" className="container desk">
        {confirmingHomeClear ? (
          <div className="notice-well notice-well--warn" role="region" aria-label="Confirm starting a new brief">
            <span>Discard your current draft edits and start a new brief?</span>
            <div className="notice-well__actions">
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => {
                  setConfirmingHomeClear(false);
                  clearDraftRecovery();
                  dispatch({ type: 'CONFIRM_CLEAR' });
                }}
              >
                Confirm new brief
              </button>
              <button type="button" className="btn btn--quiet" onClick={() => setConfirmingHomeClear(false)}>
                Cancel
              </button>
            </div>
          </div>
        ) : null}
        {pendingSharedText ? (
          <div className="notice-well" role="region" aria-label="Incoming shared request">
            <span>New text was shared into BriefReady while a draft is open.</span>
            <div className="notice-well__actions">
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => {
                  const text = pendingSharedText;
                  setPendingSharedText(null);
                  dispatch({ type: 'SET_COMPOSER', text });
                }}
              >
                Use shared text
              </button>
              <button type="button" className="btn btn--quiet" onClick={() => setPendingSharedText(null)}>
                Dismiss
              </button>
            </div>
          </div>
        ) : null}
        {invalidClientHash ? (
          <div className="notice-well notice-well--warn" role="alert">
            <span>
              This client confirmation link looks incomplete or corrupted. Ask the freelancer to resend the full link, or use BriefReady below.
            </span>
            <div className="notice-well__actions">
              <button
                type="button"
                className="btn btn--quiet"
                onClick={onDismissInvalidClientHash}
              >
                Dismiss
              </button>
            </div>
          </div>
        ) : null}
        {state.deviceCheckOpen ? (
          <Suspense fallback={<div className="pane-sheet" role="status">Loading device check…</div>}>
            <DeviceCheckPanel
              onClose={() => {
                dispatch({ type: 'CLOSE_DEVICE_CHECK' });
                window.requestAnimationFrame(() => deviceCheckReturnRef.current?.focus());
              }}
            />
          </Suspense>
        ) : null}
        <SavedBriefsDrawer
          open={savedDrawerOpen}
          entries={savedBriefs}
          canSaveCurrent={Boolean(state.reviewed && state.draft && !stale)}
          pendingEditPrompt={
            deferredAction && deferredAction.inDrawer && pendingInlineEdit
              ? ({
                  label: pendingInlineEdit.label,
                  actionLabel: deferredAction.label,
                  onSaveAndContinue: handleSavePendingEditAndContinue,
                  onDiscardAndContinue: handleDiscardPendingEditAndContinue,
                  onReturnToEditing: handleReturnToPendingEdit,
                } satisfies SavedDrawerPendingEditPrompt)
              : null
          }
          externalSaveEvent={drawerSaveEvent}
          onSaveCurrent={handleSaveCurrentBriefFromDrawer}
          onLoadEntry={handleLoadSavedBrief}
          onDeleteEntry={handleDeleteSavedBrief}
          onImportEntries={handleImportSavedBriefs}
          onClose={handleCloseSavedDrawer}
        />
        {savedCapacityNotice ? (
          <div className="notice-well notice-well--warn" role="status">
            <span>
              All {MAX_SAVED_BRIEFS} saved brief slots are full, so this project was not auto-saved to the library. Existing saved briefs are safe.
            </span>
            <div className="notice-well__actions">
              <button
                type="button"
                className="btn btn--secondary btn--small"
                onClick={() => {
                  setSavedBriefs(loadSavedBriefs());
                  setSavedDrawerOpen(true);
                }}
              >
                Manage saved briefs
              </button>
              <button type="button" className="btn btn--quiet btn--small" onClick={() => setSavedCapacityNotice(false)}>
                Dismiss
              </button>
            </div>
          </div>
        ) : null}
        {deferredAction && !deferredAction.inDrawer && pendingInlineEdit ? (
          <div className="unsaved-edit-guard" role="alertdialog" aria-labelledby="unsaved-edit-heading">
            <p id="unsaved-edit-heading" className="unsaved-edit-guard__text">
              You have an unsaved edit in <strong>{pendingInlineEdit.label}</strong> ({pendingInlineEdit.detail}) before you {deferredAction.label}.
            </p>
            <div className="unsaved-edit-guard__actions">
              <button type="button" className="btn btn--primary btn--small" onClick={handleSavePendingEditAndContinue}>
                Save changes &amp; continue
              </button>
              <button type="button" className="btn btn--secondary btn--small" onClick={handleDiscardPendingEditAndContinue}>
                Discard edit &amp; continue
              </button>
              <button type="button" className="btn btn--quiet btn--small" onClick={handleReturnToPendingEdit}>
                Return to editing
              </button>
            </div>
          </div>
        ) : null}
        {state.replyToast ? (
          <div className={`reply-toast${state.replyToast.isLive ? ' reply-toast--live' : ''}`} role="status" aria-live="polite">
            <span className="reply-toast__msg">{state.replyToast.message}</span>
            <div className="reply-toast__actions">
              {state.replyToast.isLive ? (
                <button
                  type="button"
                  className="btn btn--primary btn--small"
                  onClick={jumpToLiveReplies}
                >
                  Review answers
                </button>
              ) : null}
              {state.replyToast.canUndo ? (
                <button
                  type="button"
                  className="btn btn--secondary btn--small"
                  onClick={() => dispatch({ type: 'UNDO_REPLY' })}
                >
                  Undo
                </button>
              ) : null}
              <button
                type="button"
                className="btn btn--quiet btn--small"
                aria-label="Dismiss update notice"
                onClick={() => dispatch({ type: 'DISMISS_REPLY_TOAST' })}
              >
                Dismiss
              </button>
            </div>
          </div>
        ) : null}
        <StatusBanners
          storageOk={state.storageOk}
          engineError={state.engineError}
          onRetryReview={() => dispatch({ type: 'REVIEW_REQUEST' })}
          onCopyRawText={async () => {
            const res = await copyText(state.composerText);
            dispatch({
              type: 'SET_COPY_FEEDBACK',
              feedback: res === 'copied'
                ? { kind: 'copied', targetLabel: 'Typed request copied', manualText: '' }
                : { kind: 'manual', targetLabel: 'Your pasted request', manualText: state.composerText },
            });
          }}
          onDismissError={() => dispatch({ type: 'DISMISS_ENGINE_ERROR' })}
        />
        {state.copyFeedback.kind !== 'idle' && (!review || !state.draft || state.view !== 'editor') ? (
          <div className="global-copy-feedback">
            <p className="export-status" aria-live="polite" role="status">
              {state.copyFeedback.kind === 'copied' ? state.copyFeedback.targetLabel : ''}
            </p>
            {state.copyFeedback.kind === 'manual' ? (
              <div className="manual-copy-box" role="region" aria-label="Manual copy fallback">
                <div className="manual-copy-box__head">
                  <label htmlFor="manual-copy-textarea" className="composer__label">
                    Clipboard access was blocked. Press Ctrl+C (or long-press and choose Copy):
                  </label>
                  <button type="button" className="btn btn--quiet" onClick={() => dispatch({ type: 'DISMISS_COPY_FEEDBACK' })}>
                    Close
                  </button>
                </div>
                <textarea id="manual-copy-textarea" readOnly className="field-textarea" value={state.copyFeedback.manualText} />
              </div>
            ) : null}
          </div>
        ) : null}

        {review && state.draft && !stale && !state.replyPanelOpen && !state.pendingReplyAnalysis && <>
          <LiveInbox
            draft={state.draft}
            live={live}
            liveReplySeq={state.liveReplySeq}
            dispatch={dispatch}
            onGoToQuestions={() => dispatch({ type: 'GO_STEP', step: 'ask' })}
          />
          {changedAfterFinish && previous && <section className="agreement-update" role="status">
            <strong>The brief changed after review</strong>
            <ul>{agreementChanges(previous,state.draft,review).map(line=><li key={line}>{line}</li>)}</ul>
            <p>Finish review again to export the updated agreement.</p>
            {canConfirmWording(previous,state.draft,review) && <button type="button" className="btn btn--secondary" onClick={handleFinishReview}>Only the wording changed</button>}
          </section>}
        </>}
        {!review || !state.draft ? (
          <div className="workspace-grid workspace-grid--empty">
            <div className="opening">
              <h2 className="opening__title">Turn a client request into a brief</h2>
              <p className="opening__lead">
                Paste the client’s message below. BriefReady separates confirmed scope from open questions and links
                every line back to the original wording.
              </p>
              {resume && !state.composerText ? (
                <button type="button" className="btn btn--secondary" onClick={() => dispatch({ type: 'RESTORE_SESSION', session: resume })}>
                  Resume previous brief
                </button>
              ) : null}
              {!resume && draftRecovery && !state.composerText ? (
                <div className="notice-well" role="region" aria-label="Recover previous tab draft">
                  <span>A draft from earlier in this tab can be restored.</span>
                  <div className="notice-well__actions">
                    <button
                      type="button"
                      className="btn btn--secondary"
                      onClick={() => {
                        const saved = draftRecovery;
                        setDraftRecovery(null);
                        if (saved.session) {
                          dispatch({ type: 'RESTORE_SESSION', session: saved.session });
                        }
                        if (saved.composerText !== undefined && saved.composerText !== saved.session?.request) {
                          dispatch({ type: 'SET_COMPOSER', text: saved.composerText });
                        }
                      }}
                    >
                      Resume draft
                    </button>
                    <button
                      type="button"
                      className="btn btn--quiet"
                      onClick={() => {
                        if (clearDraftRecovery()) setDraftRecovery(null);
                        else dispatch({ type: 'SET_STORAGE_OK', ok: false });
                      }}
                    >
                      Discard draft
                    </button>
                  </div>
                </div>
              ) : null}
              <div className="opening__composer"><CloudControl enabled={state.cloudAllowed} onChange={changeCloud} readiness={readiness}/>{composerNode}</div>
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
                <div className="opening-example__actions">
                  <button type="button" className="btn btn--link opening-example__try" onClick={handleTryExample}>
                    Try this request
                  </button>
                  <button
                    type="button"
                    className="btn btn--link opening-example__try"
                    onClick={() => handleTrySampleById('chat')}
                  >
                    Try messy WhatsApp chat
                  </button>
                </div>
              </div>
            </aside>
          </div>
        ) : state.pendingReplyAnalysis ? (
          <Suspense fallback={<div className="pane-sheet" role="status">Loading reply review…</div>}>
            <ReplyReview
              requestText={review.request}
              draft={state.draft}
              analysis={state.pendingReplyAnalysis}
              appliedReplies={state.appliedReplies}
              isExampleReply={pendingReplyIsExample}
              onApply={handleApplyReply}
              onCancel={() => {
                setPendingReplyIsExample(false);
                dispatch({ type: 'CLOSE_REPLY_PANEL' });
              }}
            />
          </Suspense>
        ) : state.replyPanelOpen ? (
          <ReplyPanel
            draft={state.draft}
            conversation={state.conversation}
            exampleReply={exampleReply}
            onCheckReply={handleCheckReply}
            onCancel={() => {
              setPendingReplyIsExample(false);
              dispatch({ type: 'CLOSE_REPLY_PANEL' });
            }}
          />
        ) : state.view !== 'editor' ? (
          <div className="guided-wrap">
            <GuidedReview
              key={state.reviewSeq}
              view={state.view}
              review={review}
              draft={state.draft}
              guide={state.guide}
              reviewSeq={state.reviewSeq}
              projectId={state.projectId}
              isStale={stale}
              finishedReview={finishedReview}
              replyChangedDecisions={state.replyChangedDecisions}
              answeredQuestionIds={state.answeredQuestionIds}
              answeredQuestions={state.answeredQuestions}
              hasAppliedReplies={state.appliedReplies.length > 0}
              appliedReplies={state.appliedReplies}
              onPrintScope={handlePrintScope}
              onPreviewClientReply={handlePreviewClientReply}
              onFinishReview={handleFinishReview}
              onPendingEditChange={setPendingInlineEdit}
              pendingEditControlRef={pendingEditControlRef}
              onRequestGoStep={(step) =>
                guardPendingEdit(
                  `switch to ${step === 'ask' ? 'Ask client' : 'What changed'}`,
                  () => dispatch({ type: 'GO_STEP', step }),
                )
              }
              onGuardExport={(run, actionLabel) =>
                guardPendingEdit(actionLabel, (nextState) => run(nextState.draft ?? undefined))
              }
              live={live}
              issueSummary={finishedReview ? (
                <IssueSummary
                  draft={state.draft}
                  review={review}
                  onJump={(decision) => {
                    if (decision) { dispatch({ type: 'OPEN_EDITOR' }); dispatch({ type: 'JUMP_TO_DECISION', key: decision }); }
                    else dispatch({ type: 'GO_STEP', step: 'ask' });
                  }}
                />
              ) : null}
              edits={state.aiEdits}
              refinement={refinement}
              dispatch={dispatch}
              localAi={localAi}
              readiness={readiness}
              settled={localSettled}
              cloudAllowed={state.cloudAllowed}
              onSetCloudConsent={changeCloud}
              onEditRequest={() => {
                dispatch({ type: 'OPEN_EDITOR' });
                handleOpenEditRequest();
              }}
            />
          </div>
        ) : (
          <div key={state.reviewSeq} className="workspace-grid workspace-grid--reviewed">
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
                  {!finishedReview && state.activeTab!=='findings' && <button type="button" disabled={stale} className="btn btn--primary" onClick={handleFinishReview}>Finish review</button>}
                  <button type="button" className="btn btn--secondary" disabled={stale} onClick={()=>dispatch({type:'GO_STEP',step:'ask'})}>Ask client</button>
                  <ExportBar finished={finishedReview}
                    mode="primary"
                    draft={state.draft}
                    review={review}
                    isStale={stale}
                    copyFeedback={state.copyFeedback}
                    onCopyFeedback={(feedback) => dispatch({ type: 'SET_COPY_FEEDBACK', feedback })}
                    onDismissFeedback={() => dispatch({ type: 'DISMISS_COPY_FEEDBACK' })}
                  />
                  <button
                    type="button"
                    className="btn btn--quiet"
                    disabled={stale}
                    title={stale ? 'Select Review request before switching view' : undefined}
                    onClick={() => dispatch({ type: 'SHOW_SUMMARY' })}
                  >
                    Simple view
                  </button>
                </div>
              </div>

              <ExportBar finished={finishedReview}
                mode="feedback"
                draft={state.draft}
                review={review}
                isStale={stale}
                copyFeedback={state.copyFeedback}
                onCopyFeedback={(feedback) => dispatch({ type: 'SET_COPY_FEEDBACK', feedback })}
                onDismissFeedback={() => dispatch({ type: 'DISMISS_COPY_FEEDBACK' })}
              />
              {finishedReview ? (
                <IssueSummary
                  draft={state.draft}
                  review={review}
                  onJump={(decision) => {
                    if (decision) { dispatch({ type: 'OPEN_EDITOR' }); dispatch({ type: 'JUMP_TO_DECISION', key: decision }); }
                    else dispatch({ type: 'GO_STEP', step: 'ask' });
                  }}
                />
              ) : null}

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
                <section
                  id="needs-review-section"
                  className={`needs-review-box${reviewBoxOpen ? ' needs-review-box--open' : ''}`}
                  aria-labelledby="needs-review-heading"
                >
                  <div className="needs-review-box__bar">
                    <div className="needs-review-box__titles">
                      <h3 id="needs-review-heading">Needs your review ({reviewItems.length})</h3>
                      <span className="pane-head__meta">
                        {reviewItems.length === 1 ? 'A detail the rules could not place' : 'Details the rules could not place'}
                        {reviewItems[0]?.spans[0]?.text ? <>: &ldquo;{reviewItems[0].spans[0].text}&rdquo;</> : null}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn--quiet btn--small"
                      aria-expanded={reviewBoxOpen}
                      aria-controls="needs-review-list"
                      onClick={() => setReviewBoxOpen((open) => !open)}
                    >
                      {reviewBoxOpen ? 'Hide' : 'Review'}
                    </button>
                  </div>
                  {reviewBoxOpen ? (
                  <>
                  <p className="needs-review-box__hint">Check whether each adds a deliverable or feature.</p>
                  <ul id="needs-review-list" className="needs-review-list">
                    {(showAllReviewItems ? reviewItems : reviewItems.slice(0, 1)).map((item) => {
                      const linkedId = state.reviewChecklistIds[item.id];
                      const linkedChecklist = linkedId
                        ? state.draft!.checklist.find((c) => c.id === linkedId)
                        : undefined;
                      const rawLocal = reviewClarifications[item.id] ?? '';
                      const clarified = linkedChecklist
                        ? linkedChecklist.text
                        : !rawLocal.trim()
                          ? rawLocal
                          : '';
                      const isAdded = Boolean(linkedChecklist);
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
                            {isAdded ? <span className="tag-inline tag-inline--edited">Your answer · Added to checklist</span> : null}
                            <button
                              type="button"
                              className="btn btn--quiet"
                              onClick={() => dispatch({ type: 'SET_TAB', tab: 'questions' })}
                            >
                              Ask client
                            </button>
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
                  </>
                  ) : null}
                </section>
              ) : null}

              <ResultsTabs
                activeTab={state.activeTab}
                settledDecisionsCount={settledDecisionsCount}
                checklistCount={checklistCount}
                includedQuestionsCount={includedQuestionsCount}
                activeFindingsCount={activeFindingsCount}
                onSelectTab={(tab) => dispatch({ type: 'SET_TAB', tab })}
              />

              <div id="panel-brief" className="results-panel" data-enter={tabMotion.dir} role="tabpanel" aria-labelledby="tab-brief" hidden={state.activeTab !== 'brief'}>
                <IntelligentEdits area="brief" review={review} draft={state.draft} dispatch={dispatch} edits={state.aiEdits} refinement={refinement}/>
                <BriefPanel
                  draft={state.draft}
                  review={review}
                  focusFieldDecision={focusFieldDecision}
                  nextQuestion={nextQuestion}
                  includedQuestionsCount={includedQuestionsCount}
                  finishedReview={finishedReview}
                  replyChangedDecisions={state.replyChangedDecisions}
                  appliedReplies={state.appliedReplies}
                  onOpenQuestionsTab={() => handleEditorStep('questions')}
                  onOpenChecklistTab={() => handleEditorStep('checklist')}
                  checklistCount={checklistCount}
                  onTraceFinding={handleTraceFromBrief}
                  mobileUtilitySlot={state.activeTab === 'brief' ? mobileUtilityBar : null}
                  moreExportsSlot={(
                    <ExportBar finished={finishedReview}
                      mode="secondary"
                      draft={state.draft}
                      review={review}
                      isStale={stale}
                      copyFeedback={state.copyFeedback}
                      forceOpenSeq={finishOpenSeq}
                      onCopyFeedback={(feedback) => dispatch({ type: 'SET_COPY_FEEDBACK', feedback })}
                      onDismissFeedback={() => dispatch({ type: 'DISMISS_COPY_FEEDBACK' })}
                      onRecordSentQuestions={(sourceDraft) =>
                        dispatch({ type: 'RECORD_SENT_QUESTIONS', sourceDraft, projectId: state.projectId })
                      }
                    />
                  )}
                  reviewDetailsSlot={(
                    <ReadinessStrip
                      review={review}
                      draft={state.draft}
                      reviewSeq={state.reviewSeq}
                      forceOpenSeq={finishOpenSeq}
                      onJumpToDecision={(key) => dispatch({ type: 'JUMP_TO_DECISION', key })}
                    />
                  )}
                  onEditField={(key, value) => dispatch({ type: 'EDIT_FIELD', key, value })}
                  onAddCustomWording={(key, text) => dispatch({ type: 'ADD_CUSTOM_WORDING', key, text })}
                  onResetField={(key) => dispatch({ type: 'RESET_FIELD', key })}
                  onMoveChecklistPhase={(id, to) => dispatch({ type: 'MOVE_CHECKLIST_PHASE', id, to })}
                  onEditQuestionAnswer={(id, answer) => dispatch({ type: 'EDIT_QUESTION_ANSWER', id, answer })}
                  onUndoDecision={(key, id) => dispatch({ type: 'UNDO_DECISION', key, id })}
                  onAddQuestion={(text) => dispatch({ type: 'ADD_QUESTION', text })}
                />
              </div>

              <div id="panel-checklist" className="results-panel" data-enter={tabMotion.dir} role="tabpanel" aria-labelledby="tab-checklist" hidden={state.activeTab !== 'checklist'}>
                <IntelligentEdits area="checklist" review={review} draft={state.draft} dispatch={dispatch} edits={state.aiEdits} refinement={refinement}/>
                <ChecklistPanel
                  draft={state.draft}
                  review={review}
                  onTraceFinding={handleTraceFromBrief}
                  onToggleChecklist={(id) => dispatch({ type: 'TOGGLE_CHECKLIST', id })}
                  onEditChecklist={(id, text) => dispatch({ type: 'EDIT_CHECKLIST', id, text })}
                  onAddChecklist={(text) => dispatch({ type: 'ADD_CHECKLIST', text })}
                  onMoveChecklistPhase={(id, to) => dispatch({ type: 'MOVE_CHECKLIST_PHASE', id, to })}
                  onRemoveChecklist={(id) => dispatch({ type: 'REMOVE_CHECKLIST', id })}
                  onBackToBrief={() => handleEditorStep('brief')}
                  onNextToQuestions={() => handleEditorStep('questions')}
                  includedQuestionsCount={includedQuestionsCount}
                  mobileUtilitySlot={state.activeTab === 'checklist' ? mobileUtilityBar : null}
                />
              </div>

              <div id="panel-questions" className="results-panel" data-enter={tabMotion.dir} role="tabpanel" aria-labelledby="tab-questions" hidden={state.activeTab !== 'questions'}>
                <Questions
                  draft={state.draft}
                  review={review}
                  isStale={stale}
                  answeredQuestionIds={state.answeredQuestionIds}
                  answeredQuestions={state.answeredQuestions}
                  hasAppliedReplies={state.appliedReplies.length > 0}
                  onEditQuestion={(id, text) => dispatch({ type: 'EDIT_QUESTION', id, text })}
                  onToggleQuestion={(id) => dispatch({ type: 'TOGGLE_QUESTION', id })}
                  onAddQuestion={(text) => dispatch({ type: 'ADD_QUESTION', text })}
                  onRemoveQuestion={(id) => dispatch({ type: 'REMOVE_QUESTION', id })}
                  onMoveQuestion={(id, delta) => dispatch({ type: 'MOVE_QUESTION', id, delta })}
                  onCopyFeedback={(feedback) => dispatch({ type: 'SET_COPY_FEEDBACK', feedback })}
                  onRecordSentQuestions={(sourceDraft) =>
                    dispatch({ type: 'RECORD_SENT_QUESTIONS', sourceDraft, projectId: state.projectId })
                  }
                  onOpenReplyPanel={() => dispatch({ type: 'OPEN_REPLY_PANEL' })}
                  onBackToBrief={() => handleEditorStep('checklist')}
                  onNextToFindings={() => handleEditorStep('findings')}
                />
              </div>

              <div id="panel-findings" className="results-panel" data-enter={tabMotion.dir} role="tabpanel" aria-labelledby="tab-findings" hidden={state.activeTab !== 'findings'}>
                <Findings
                  review={review}
                  draft={state.draft}
                  reviewChecklistIds={state.reviewChecklistIds}
                  resolutions={Object.fromEntries(
                    decisionChanges(state.draft, review)
                      .filter((c) => c.now.status === 'ai' || c.now.status === 'you')
                      .map((c) => [c.key, { text: c.now.text, by: c.now.by, status: c.now.status as 'ai' | 'you' }]),
                  )}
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
                  onSaveAnswer={(decision, answer, meta) => {
                    if (meta?.questionId) dispatch({ type: 'ANSWER_QUESTION', id: meta.questionId, key: decision, answer });
                    else dispatch({ type: 'EDIT_FIELD', key: decision, value: answer });
                  }}
                  onClarifyReview={(findingId, text) => dispatch({ type: 'CLARIFY_REVIEW_ITEM', findingId, text })}
                  onAskClient={(_decision, suggestedText) => {
                    if (suggestedText && !state.draft!.questions.some((q) => q.text.trim().toLowerCase() === suggestedText.trim().toLowerCase())) {
                      dispatch({ type: 'ADD_QUESTION', text: suggestedText });
                    }
                    dispatch({ type: 'SET_TAB', tab: 'questions' });
                  }}
                  onBackToQuestions={() => handleEditorStep('questions')}
                  onFinishReview={handleFinishReview}
                />
              </div>
            </section>

            <div className="pane-source-col">
              <ProofLedger
                review={review}
                selectedFindingId={state.selectedFindingId}
                returnToFindingId={state.returnToFindingId}
                returnLabel={ledgerReturnLabel(returnBriefFocusId)}
                onVisitSpan={revealLedgerSpan}
                mobileExpanded={mobileOriginalOpen}
                pointingDecision={pointingDecision}
                conversation={state.conversation}
                activeDoc={state.activeLedgerDoc}
                onSelectDoc={(doc) => dispatch({ type: 'SET_ACTIVE_LEDGER_DOC', doc })}
                onApplyPointedText={handleApplyPointedText}
                onCancelPointing={() => { cancelPointingFocusFrame(); setPointingDecision(null); }}
                onCloseMobile={() => setMobileOriginalOpen(false)}
                onSelectFinding={(id) => {
                  setReturnFocusTarget(null);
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
                <button
                  type="button"
                  className="btn btn--quiet"
                  disabled={stale}
                  onClick={() => {
                    setSavedDrawerOpen(false);
                    dispatch({ type: 'OPEN_REPLY_PANEL' });
                  }}
                >
                  Merge reply
                </button>
                {finishedReview && <button type="button" className="btn btn--quiet" onClick={() => handlePrintScope()}>Print / Save PDF</button>}
              </div>

              {showComposer ? (
                <>
                  <CloudControl enabled={state.cloudAllowed} onChange={changeCloud} readiness={readiness} />
                  {composerNode}
                </>
              ) : null}
            </div>
          </div>
        )}
      </main>

      {printSheetActive && !stale && review && state.draft ? (
        <PrintScopeSheet finished={finishedReview}
          draft={printOverrideDraft ?? state.draft}
          review={review}
          appliedReplies={state.appliedReplies}
          answeredQuestions={state.answeredQuestions}
        />
      ) : null}

      <footer className="colophon">
        <div className="container colophon__inner">
          <span>Confirmed details carry verbatim quotes; open items remain To be confirmed.</span>
          <div className="colophon__actions">
            <button
              ref={savedBriefsBtnRef}
              type="button"
              className="btn btn--link colophon__replay"
              aria-expanded={savedDrawerOpen}
              onClick={() => {
                setSavedDrawerOpen((prev) => {
                  const next = !prev;
                  if (next) {
                    setSavedBriefs(loadSavedBriefs());
                    dispatch({ type: 'CLOSE_DEVICE_CHECK' });
                  }
                  return next;
                });
              }}
            >
              {savedBriefs.length > 0 ? `Saved briefs (${savedBriefs.length})` : 'Saved briefs'}
            </button>
            <button
              type="button"
              className="btn btn--link colophon__replay"
              onClick={(e) => window.dispatchEvent(new CustomEvent(REPLAY_INTRO_EVENT, { detail: e.currentTarget }))}
            >
              Replay intro
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
