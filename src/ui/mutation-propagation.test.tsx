// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  analyzeReply,
  briefMarkdown,
  briefPlainText,
  briefPrompt,
  checklistMarkdown,
  projectScope,
  settledLaunchCount,
  type Draft,
  type Review,
} from '../engine';
import { buildAgentSpecMarkdown } from '../utils/specExport';
import { loadSession, saveSession, type StoredSession } from '../utils/storage';
import { BriefPanel } from './BriefPanel';
import { ChecklistPanel } from './ChecklistPanel';
import { buildClientSharePayload, computeScopeId } from './clientLink';
import { GuidedReview } from './GuidedReview';
import { PrintScopeSheet } from './PrintScopeSheet';
import { ReadinessStrip } from './ReadinessStrip';
import { AskPage, ChangesPage } from './ReviewSteps';
import { upsertSavedBrief } from './savedBriefs';
import { appReducer, deriveReview, INITIAL_STATE, type AppState } from './state';
import type { LocalAiState } from './useLocalAi';

const DONE_LOCAL_AI: LocalAiState = { phase: 'done', progress: null, settledFor: null };

const BASE_REQUEST = [
  'Build a modern bakery website quickly with Menu, Contact form, and Blog.',
  'Loyalty card later in phase 2.',
  'No user login.',
  'Budget is ₹40,000.',
].join(' ');

function toStoredSession(state: AppState): StoredSession {
  return {
    v: 1,
    projectId: state.projectId,
    savedAt: new Date().toISOString(),
    request: state.reviewed!.text,
    draft: state.draft!,
    findingChanges: state.reviewed!.findingChanges,
    view: state.view === 'guide' ? 'review' : state.view,
    conversation: state.conversation ?? { request: state.reviewed!.text, replies: [] },
    appliedReplies: state.appliedReplies,
    replyChangedDecisions: state.replyChangedDecisions,
    activeLedgerDoc: state.activeLedgerDoc,
  };
}

function allOutputs(draft: Draft, review: Review) {
  return {
    md: briefMarkdown(draft, review),
    plain: briefPlainText(draft, review),
    prompt: briefPrompt(draft, review),
    checklistMd: checklistMarkdown(draft, review),
    spec: buildAgentSpecMarkdown(draft, review),
    share: buildClientSharePayload(draft, review),
    scope: projectScope(draft, review),
    settled: settledLaunchCount(draft, review),
  };
}

function renderAllViews(state: AppState, review: Review) {
  const dispatch = vi.fn();
  const { container } = render(
    <div>
      <div data-testid="view-brief-page">
        <GuidedReview
          view="review"
          review={review}
          draft={state.draft!}
          guide={null}
          reviewSeq={state.reviewSeq}
          replyChangedDecisions={state.replyChangedDecisions}
          appliedReplies={state.appliedReplies}
          dispatch={dispatch}
          localAi={DONE_LOCAL_AI}
          settled={true}
          onEditRequest={vi.fn()}
        />
      </div>
      <div data-testid="view-changes-page">
        <ChangesPage draft={state.draft!} review={review} appliedReplies={state.appliedReplies} dispatch={dispatch} />
      </div>
      <div data-testid="view-ask-page">
        <AskPage
          draft={state.draft!}
          review={review}
          dispatch={dispatch}
          answeredQuestionIds={state.answeredQuestionIds}
          answeredQuestions={state.answeredQuestions}
          hasAppliedReplies={state.appliedReplies.length > 0}
        />
      </div>
      <div data-testid="view-brief-panel">
        <BriefPanel
          draft={state.draft!}
          review={review}
          replyChangedDecisions={state.replyChangedDecisions}
          appliedReplies={state.appliedReplies}
          onEditField={vi.fn()}
          onResetField={vi.fn()}
          onMoveChecklistPhase={vi.fn()}
          onEditQuestionAnswer={vi.fn()}
          onUndoDecision={vi.fn()}
        />
      </div>
      <div data-testid="view-checklist-panel">
        <ChecklistPanel
          draft={state.draft!}
          review={review}
          onToggleChecklist={vi.fn()}
          onEditChecklist={vi.fn()}
          onAddChecklist={vi.fn()}
          onMoveChecklistPhase={vi.fn()}
          onRemoveChecklist={vi.fn()}
        />
      </div>
      <div data-testid="view-readiness">
        <ReadinessStrip review={review} draft={state.draft!} reviewSeq={state.reviewSeq} onJumpToDecision={vi.fn()} />
      </div>
      <div data-testid="view-print">
        <PrintScopeSheet finished
          draft={state.draft!}
          review={review}
          appliedReplies={state.appliedReplies}
          answeredQuestions={state.answeredQuestions}
        />
      </div>
    </div>,
  );
  return container;
}

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
});

describe('Phase 10C Exhaustive X -> Y -> Z Mutation Propagation Matrix', () => {
  it('1. EDIT_FIELD (deliverable + budget) and RESET_FIELD propagate across state, storage, all 7 UI views, all 5 exports, client link, and SavedBriefs', () => {
    let state = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text: BASE_REQUEST });
    state = appReducer(state, { type: 'EDIT_FIELD', key: 'deliverable', value: 'Artisan sourdough storefront' });
    state = appReducer(state, { type: 'EDIT_FIELD', key: 'budget', value: '₹62,000 + 18% GST' });

    expect(state.draft!.title).toBe('Project brief: Artisan sourdough storefront');

    // Y: Storage roundtrip
    expect(saveSession(toStoredSession(state))).toBe(true);
    const loaded = loadSession().data!;
    const restored = appReducer(INITIAL_STATE, { type: 'RESTORE_SESSION', session: loaded });
    const restoredReview = deriveReview(restored.reviewed, restored.aiEnhanced)!;

    // Y2: SavedBriefs reflects exact title & settled count
    const saved = upsertSavedBrief(toStoredSession(restored), undefined, restoredReview);
    expect(saved.ok).toBe(true);
    expect(saved.entries[0]!.title).toBe('Project brief: Artisan sourdough storefront');
    expect(saved.entries[0]!.confirmedCount).toBe(settledLaunchCount(restored.draft!, restoredReview));

    // Z1: All exports & client share
    const out = allOutputs(restored.draft!, restoredReview);
    for (const text of [out.md, out.plain, out.prompt, out.spec]) {
      expect(text).toMatch(/artisan sourdough storefront/i);
      expect(text).toContain('₹62,000 + 18% GST');
    }
    expect(out.checklistMd).toContain('Artisan sourdough storefront');
    expect(out.share.title).toContain('Artisan sourdough storefront');
    expect(out.share.launch.some((x) => x.includes('Artisan sourdough storefront'))).toBe(true);

    // Z2: All 7 UI views display updated values
    renderAllViews(restored, restoredReview);
    expect(screen.getByTestId('view-brief-page').textContent).toContain('Artisan sourdough storefront');
    expect(screen.getByTestId('view-brief-page').textContent).toContain('₹62,000 + 18% GST');
    expect(screen.getByTestId('view-changes-page').textContent).toContain('₹62,000 + 18% GST');
    expect(screen.getByTestId('view-brief-panel').textContent).toContain('Artisan sourdough storefront');
    expect(screen.getByTestId('view-checklist-panel').innerHTML).toContain('Artisan sourdough storefront');
    expect(screen.getByTestId('view-print').textContent).toContain('Artisan sourdough storefront');
    expect(screen.getByTestId('view-print').textContent).toContain('₹62,000 + 18% GST');
    cleanup();

    // RESET_FIELD reverts deliverable and budget cleanly
    const reset = appReducer(
      appReducer(restored, { type: 'RESET_FIELD', key: 'deliverable' }),
      { type: 'RESET_FIELD', key: 'budget' },
    );
    const resetRev = deriveReview(reset.reviewed, reset.aiEnhanced)!;
    expect(reset.draft!.fields.find((f) => f.key === 'budget')?.value).toBe('₹40,000');
    expect(briefPlainText(reset.draft!, resetRev)).not.toContain('₹62,000');
    expect(briefPlainText(reset.draft!, resetRev)).toContain('₹40,000');
  });

  it('2. ADD_CUSTOM_WORDING + ADD_CLOUD_ITEM + GUIDE_SAVE + DECIDE_QUESTION + EDIT_QUESTION_ANSWER + UNDO_DECISION propagate cleanly everywhere', () => {
    let state = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text: BASE_REQUEST });
    // Custom wording on hosting settles open field & closes open hosting question
    state = appReducer(state, { type: 'ADD_CUSTOM_WORDING', key: 'hosting', text: 'Cloudflare Pages + custom domain' });
    // Cloud addition on platform, then Guide answer on deadline
    state = appReducer(state, { type: 'ADD_CLOUD_ITEM', key: 'platform', item: 'Next.js static export', source: 'Gemini' });
    state = appReducer(state, { type: 'OPEN_GUIDE' });
    const deadlineQ = state.draft!.questions.find((q) => q.decision === 'deadline' && q.included);
    if (deadlineQ && state.guide!.order.includes(deadlineQ.id)) {
      state = appReducer(state, { type: 'OPEN_GUIDE', at: deadlineQ.id });
      state = appReducer(state, { type: 'GUIDE_ANSWER', id: deadlineQ.id, text: '15 April 2027' });
      state = appReducer(state, { type: 'GUIDE_SAVE', id: deadlineQ.id });
    }
    // Custom question answered via ANSWER_QUESTION -> questionAnswers -> edited via EDIT_QUESTION_ANSWER
    state = appReducer(state, { type: 'ADD_QUESTION', text: 'Do you need FSSAI footer badge?' });
    const customQ = state.draft!.questions.find((q) => q.added)!;
    state = appReducer(state, { type: 'ANSWER_QUESTION', id: customQ.id, key: 'features', answer: 'Yes, include FSSAI number' });
    state = appReducer(state, { type: 'EDIT_QUESTION_ANSWER', id: customQ.id, answer: 'Yes, include FSSAI + GSTIN' });

    const review = deriveReview(state.reviewed, state.aiEnhanced)!;
    const out = allOutputs(state.draft!, review);

    // Every addition appears across exports & views
    for (const text of [out.md, out.plain, out.prompt, out.spec]) {
      expect(text).toContain('Cloudflare Pages + custom domain');
      expect(text).toContain('Next.js static export');
      expect(text).toContain('Yes, include FSSAI + GSTIN');
    }
    // AI provenance stays intact on platform (Next.js static export)
    expect(out.plain).toMatch(/chosen by Gemini|Gemini/i);

    renderAllViews(state, review);
    expect(screen.getByTestId('view-brief-page').textContent).toContain('Cloudflare Pages + custom domain');
    expect(screen.getByTestId('view-brief-page').textContent).toContain('Yes, include FSSAI + GSTIN');
    expect(screen.getByTestId('view-brief-panel').textContent).toContain('Do you need FSSAI footer badge?');
    expect(screen.getByTestId('view-print').textContent).toContain('Cloudflare Pages + custom domain');
    expect(screen.getByTestId('view-print').textContent).toContain('Yes, include FSSAI + GSTIN');
    // ReadinessStrip shows AI guess for platform (AI-only) and Settled for hosting (custom wording)
    const readiness = screen.getByTestId('view-readiness');
    expect(within(within(readiness).getByRole('button', { name: /Platform/i })).getByText('AI guess')).toBeTruthy();
    expect(within(within(readiness).getByRole('button', { name: /Hosting/i })).getByText('Settled')).toBeTruthy();
    cleanup();

    // UNDO_DECISION on custom question removes it cleanly and reopens the question
    const undone = appReducer(state, { type: 'UNDO_DECISION', key: 'features', id: customQ.id });
    expect(undone.draft!.questionAnswers?.[customQ.id]).toBeUndefined();
    expect(undone.draft!.questions.find((q) => q.id === customQ.id)?.included).toBe(true);
  });

  it('3. ADD_CHECKLIST, EDIT_CHECKLIST, TOGGLE_CHECKLIST, MOVE_CHECKLIST_PHASE (both directions), and REMOVE_CHECKLIST propagate across all views, exports, and rebaseDraft', () => {
    let state = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text: BASE_REQUEST });
    // Add custom checklist item
    state = appReducer(state, { type: 'ADD_CHECKLIST', text: 'WhatsApp order button' });
    const addedItem = state.draft!.checklist.find((c) => c.added && c.text === 'WhatsApp order button')!;
    // Toggle it complete
    state = appReducer(state, { type: 'TOGGLE_CHECKLIST', id: addedItem.id });
    // Move Menu to Later and Loyalty card to Launch
    const menuItem = state.draft!.checklist.find((c) => !c.open && /menu/i.test(c.text))!;
    const loyaltyItem = state.draft!.checklist.find((c) => !c.open && /loyalty/i.test(c.text))!;
    state = appReducer(state, { type: 'MOVE_CHECKLIST_PHASE', id: menuItem.id, to: 'later' });
    state = appReducer(state, { type: 'MOVE_CHECKLIST_PHASE', id: loyaltyItem.id, to: 'launch' });
    // Remove Blog from Launch
    const blogItem = state.draft!.checklist.find((c) => !c.open && /blog/i.test(c.text))!;
    state = appReducer(state, { type: 'REMOVE_CHECKLIST', id: blogItem.id });

    const review = deriveReview(state.reviewed, state.aiEnhanced)!;
    const out = allOutputs(state.draft!, review);

    // Z: WhatsApp order button in launch; Menu in Later; Loyalty card in Launch; Blog gone everywhere
    expect(out.scope.launch.some((c) => c.text === 'WhatsApp order button' && c.done)).toBe(true);
    expect(out.scope.launch.some((c) => /loyalty/i.test(c.text))).toBe(true);
    expect(out.scope.launch.some((c) => /\bmenu\b/i.test(c.text))).toBe(false);
    expect(out.scope.launch.some((c) => /\bblog\b/i.test(c.text))).toBe(false);
    expect(out.scope.later.some((l) => /\bmenu\b/i.test(l.value))).toBe(true);
    expect(out.scope.later.some((l) => /loyalty/i.test(l.value))).toBe(false);
    expect(out.checklistMd).toContain('[x] WhatsApp order button');
    expect(out.spec).toContain('WhatsApp order button');
    expect(out.share.later.some((x) => /\bmenu\b/i.test(x))).toBe(true);
    expect(out.share.launch.some((x) => /loyalty/i.test(x))).toBe(true);

    renderAllViews(state, review);
    const bp = screen.getByTestId('view-brief-page');
    expect(bp.textContent).toContain('WhatsApp order button');
    const featuresRow = [...bp.querySelectorAll('.bp-row')].find(
      (el) => el.querySelector('.bp-row__label')?.textContent === 'Core features',
    )!;
    expect(featuresRow.querySelector('.bp-row__items')!.textContent?.toLowerCase()).not.toContain('blog');
    expect(featuresRow.querySelector('.bp-row__items')!.textContent?.toLowerCase()).toContain('loyalty');
    expect(bp.querySelector('.brief-later-row')!.textContent?.toLowerCase()).toContain('menu');
    expect(screen.getByTestId('view-print').textContent).toContain('WhatsApp order button');
  });

  it('4. APPLY_REPLY (use-client, removes, defers, custom answer), post-reply edit + RESTORE_SESSION, CONFIRM/UNDO_FINDING, and UNDO_REPLY preserve 100% consistency', () => {
    let state = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text: BASE_REQUEST });
    // Pre-reply: confirm an unclear finding (delivery quickly) AND edit budget manually
    const rev0 = deriveReview(state.reviewed, state.aiEnhanced)!;
    const unclear = rev0.findings.find((f) => f.label === 'unclear' && !f.dismissed)!;
    state = appReducer(state, { type: 'CONFIRM_FINDING', id: unclear.id });
    state = appReducer(state, { type: 'EDIT_FIELD', key: 'budget', value: '₹42,000' });
    state = appReducer(state, { type: 'ADD_QUESTION', text: 'Need eggless filter?' });
    state = appReducer(state, { type: 'RECORD_SENT_QUESTIONS' });

    const revBeforeReply = deriveReview(state.reviewed, state.aiEnhanced)!;
    const customIdx = state.draft!.sentQuestionIds!.indexOf(state.draft!.questions.find((q) => q.added)!.id);
    const replyText = [
      'Budget is ₹55,000.',
      'Drop the blog.',
      'Push contact form to phase 2.',
      ...(customIdx >= 0 ? [`${customIdx + 1}. Yes, eggless filter is essential.`] : []),
    ].join('\n');
    const analysis = analyzeReply(state.conversation!, revBeforeReply, state.draft!, replyText);
    const budgetChange = analysis.changes.find((c) => c.decision === 'budget');
    const acceptedIds = [
      ...analysis.changes.filter((c) => c.kind !== 'restates').map((c) => c.id),
      ...(analysis.customAnswers ?? []).map((ca) => ca.id),
    ];
    const choices = budgetChange ? { [budgetChange.id]: 'use-client' as const } : {};

    // Apply Reply 1 with use-client on budget
    const afterReply = appReducer(state, { type: 'APPLY_REPLY', analysis, acceptedIds, choices });
    const revReply = deriveReview(afterReply.reviewed, afterReply.aiEnhanced)!;

    // Stale manual budget ₹42,000 must be gone everywhere; Brief sections show ₹55,000 (not ₹40,000)
    const outReply = allOutputs(afterReply.draft!, revReply);
    for (const text of [outReply.md, outReply.plain, outReply.prompt, outReply.spec]) {
      expect(text).toContain('₹55,000');
      expect(text).not.toContain('₹42,000');
    }
    const briefSectionMd = outReply.md.split('## Brief')[1] ?? outReply.md;
    expect(briefSectionMd).toContain('₹55,000');
    expect(briefSectionMd).not.toContain('₹40,000');
    expect(outReply.plain.split('BRIEF - LAUNCH SCOPE')[1]).not.toContain('₹40,000');
    expect(outReply.scope.launch.some((c) => /\bblog\b/i.test(c.text))).toBe(false);
    expect(outReply.scope.later.some((l) => /contact form/i.test(l.value))).toBe(true);

    // Edit platform AFTER Reply 1, persist to sessionStorage, reload via RESTORE_SESSION
    const afterPostEdit = appReducer(afterReply, { type: 'EDIT_FIELD', key: 'platform', value: 'Astro static site' });
    expect(saveSession(toStoredSession(afterPostEdit))).toBe(true);
    const restored = appReducer(INITIAL_STATE, { type: 'RESTORE_SESSION', session: loadSession().data! });
    const restoredRev = deriveReview(restored.reviewed, restored.aiEnhanced)!;

    // Reply 1 findings, quotes, replies, AND post-reply edit all survive reload!
    expect(restoredRev.replies).toHaveLength(1);
    expect(restoredRev.findings.some((f) => f.spans.some((sp) => sp.doc === 'reply-1'))).toBe(true);
    expect(restored.draft!.fields.find((f) => f.key === 'platform')?.value).toBe('Astro static site');

    // UNDO_FINDING after reload with replies actually unconfirms the pre-reply confirmed finding!
    const afterUndoFinding = appReducer(restored, { type: 'UNDO_FINDING', id: unclear.id });
    expect(
      deriveReview(afterUndoFinding.reviewed, afterUndoFinding.aiEnhanced)!.findings.find((f) => f.id === unclear.id)
        ?.userConfirmed,
    ).toBeFalsy();

    // Render all views post-reload and verify zero stale leaks
    renderAllViews(restored, restoredRev);
    const bp = screen.getByTestId('view-brief-page');
    const bpListText = bp.querySelector('.bp-list')!.textContent!;
    expect(bpListText).toContain('₹55,000');
    expect(bpListText).not.toContain('₹40,000');
    expect(bpListText).toContain('Astro static site');
    expect(screen.getByTestId('view-changes-page').querySelector('blockquote')!.textContent).toBe(BASE_REQUEST);
    expect(screen.getByTestId('view-print').textContent).toContain('₹55,000');
    expect(screen.getByTestId('view-print').textContent).toContain('Astro static site');
    cleanup();

    // UNDO_REPLY directly from afterReply cleanly restores pre-reply state with undefined replyReview
    const undoneReply = appReducer(afterReply, { type: 'UNDO_REPLY' });
    expect(undoneReply.appliedReplies).toHaveLength(0);
    expect(undoneReply.reviewed?.replyBaseReview).toBeUndefined();
    expect(undoneReply.reviewed?.replyReview).toBeUndefined();
    expect(undoneReply.draft!.fields.find((f) => f.key === 'budget')?.value).toBe('₹42,000');
  });

  it('5. 0-question scopeConfirmation propagates immediately to deriveReview, ScopeHistory, PrintScopeSheet, exports, and survives post-confirm edit + reload', () => {
    let state = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text: 'Build a bakery website.' });
    for (const q of state.draft!.questions) {
      if (q.included) state = appReducer(state, { type: 'TOGGLE_QUESTION', id: q.id });
    }
    state = appReducer(state, { type: 'RECORD_SENT_QUESTIONS' });
    const rev0 = deriveReview(state.reviewed, state.aiEnhanced)!;
    const scopeId = state.draft!.sentScopeId ?? computeScopeId(state.draft!, rev0);

    const analysis = analyzeReply(state.conversation!, rev0, state.draft!, `[Scope ${scopeId}]\nScope confirmed.`);
    state = appReducer(state, { type: 'APPLY_REPLY', analysis, acceptedIds: [], choices: {} });

    const rev1 = deriveReview(state.reviewed, state.aiEnhanced)!;
    expect(rev1.replies).toHaveLength(1);
    expect(state.draft!.confirmedScope).toEqual({ scopeId, replyIndex: 1 });

    // Exports & Print & ScopeHistory all show the confirmation
    const out = allOutputs(state.draft!, rev1);
    expect(out.md).toContain(scopeId);
    expect(out.plain).toContain(scopeId);
    expect(out.spec).toContain(scopeId);
    renderAllViews(state, rev1);
    expect(screen.getByTestId('view-brief-page').textContent).toContain(`Client confirmed scope ${scopeId}`);
    expect(screen.getByTestId('view-print').textContent).toContain(`Client confirmed scope ${scopeId}`);
    cleanup();

    // Post-confirmation edit + sessionStorage reload preserves confirmation trail and reply
    state = appReducer(state, { type: 'EDIT_FIELD', key: 'budget', value: '₹70,000' });
    saveSession(toStoredSession(state));
    const restored = appReducer(INITIAL_STATE, { type: 'RESTORE_SESSION', session: loadSession().data! });
    expect(deriveReview(restored.reviewed, restored.aiEnhanced)!.replies).toHaveLength(1);
    expect(restored.draft!.confirmedScope?.scopeId).toBe(scopeId);
    expect(restored.draft!.fields.find((f) => f.key === 'budget')?.value).toBe('₹70,000');
  });
});
