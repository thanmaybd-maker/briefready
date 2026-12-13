// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyzeReply, type Finding } from '../engine';
import { loadSession, saveSession, type StoredSession } from '../utils/storage';
import { BriefPanel } from './BriefPanel';
import { GuidedReview } from './GuidedReview';
import { appReducer, deriveReview, INITIAL_STATE, type AppState } from './state';
import type { LocalAiState } from './useLocalAi';

const DONE_LOCAL_AI: LocalAiState = { phase: 'done', progress: null, settledFor: null };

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

describe('Phase 11B RED regression tests: BriefPage, BriefPanel, CLEAR_AI_REVIEW & RESTORE_SESSION', () => {
  afterEach(() => {
    cleanup();
    window.sessionStorage.clear();
  });

  it('P11-07a: BriefPage renders confirmed client items, layered ADD_CLOUD_ITEM, AND manual answers together without dropping any', () => {
    let state = appReducer(INITIAL_STATE, {
      type: 'LOAD_SAMPLE',
      text: 'Build a bakery website with a contact form. Budget is ₹35,000.',
    });
    state = appReducer(state, {
      type: 'ADD_CLOUD_ITEM',
      key: 'features',
      item: 'SMS receipts',
      source: 'Gemini',
    });
    // Now layer an edit/manual answer on top of features containing confirmed + AI + manual
    const currentFeatures = state.draft!.fields.find((f) => f.key === 'features')!.value!;
    state = appReducer(state, {
      type: 'EDIT_FIELD',
      key: 'features',
      value: `${currentFeatures}; Newsletter`,
    });

    const review = deriveReview(state.reviewed, state.aiEnhanced)!;
    render(
      <GuidedReview
        view="review"
        review={review}
        draft={state.draft!}
        guide={null}
        reviewSeq={state.reviewSeq}
        replyChangedDecisions={state.replyChangedDecisions}
        appliedReplies={state.appliedReplies}
        dispatch={vi.fn()}
        localAi={DONE_LOCAL_AI}
        settled={true}
        onEditRequest={vi.fn()}
      />,
    );

    const featuresRow = [...document.querySelectorAll('.bp-row')].find(
      (el) => el.querySelector('.bp-row__label')?.textContent === 'Core features',
    )!;
    const text = featuresRow.textContent!;
    expect(text).toContain('Contact form');
    expect(text).toContain('SMS receipts');
    expect(text).toContain('Newsletter');
  });

  it('P11-07b: removing an exclusion checklist item stops BriefPage excludedItemsNorm from hiding features and enables Reset in BriefPanel', () => {
    let state = appReducer(INITIAL_STATE, {
      type: 'LOAD_SAMPLE',
      text: 'Build a website with a contact form. No user login.',
    });
    const exclRow = state.draft!.checklist.find((c) => !c.open && c.kind === 'exclusion')!;
    expect(exclRow).toBeDefined();
    state = appReducer(state, { type: 'REMOVE_CHECKLIST', id: exclRow.id });
    state = appReducer(state, { type: 'ADD_CHECKLIST', text: 'User login' });

    const review = deriveReview(state.reviewed, state.aiEnhanced)!;
    render(
      <div>
        <GuidedReview
          view="review"
          review={review}
          draft={state.draft!}
          guide={null}
          reviewSeq={state.reviewSeq}
          replyChangedDecisions={state.replyChangedDecisions}
          appliedReplies={state.appliedReplies}
          dispatch={vi.fn()}
          localAi={DONE_LOCAL_AI}
          settled={true}
          onEditRequest={vi.fn()}
        />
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
      </div>,
    );

    // Exclusions row no longer hides matching checklist items or leaves Reset unavailable on BriefPanel
    expect(document.body.textContent).toContain('User login');
    expect(screen.getByRole('button', { name: /Reset\s+Out of scope/i })).toBeTruthy();
  });

  it('P11-07c: 12/12 settled with an open custom question keeps header <= 12 AND keeps Answer one by one accessible', () => {
    const fullReq = [
      'Deliverable: Shopify ecommerce store for our craft pickle brand.',
      'Pages: Home, Shop, Product detail, About, Contact.',
      'Core features: Online ordering, order notifications, coupons.',
      'Integrations: Razorpay UPI checkout and Shiprocket.',
      'Exclusions: No blog.',
      'Words and languages: We will write all copy in English and Hindi.',
      'Photos and brand files: Client will share product photos and logo on Drive.',
      'Platform: Shopify.',
      'Domain and hosting: Client owns domain on Cloudflare and pays billing.',
      'Deadline: Launch by 25 January 2027.',
      'Budget: ₹65,000 fixed.',
      'How we check it works: Loads under 2s on mobile phone and desktop.',
    ].join('\n');
    let state = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text: fullReq });
    // Ensure all 12 fields are settled for launch
    for (const f of state.draft!.fields) {
      if (!f.value) state = appReducer(state, { type: 'EDIT_FIELD', key: f.key, value: 'Confirmed by client' });
    }
    state = appReducer(state, { type: 'ADD_QUESTION', text: 'Should GST invoice PDFs auto-email?' });

    const review = deriveReview(state.reviewed, state.aiEnhanced)!;
    const view = render(
      <GuidedReview
        view="review"
        review={review}
        draft={state.draft!}
        guide={null}
        reviewSeq={state.reviewSeq}
        replyChangedDecisions={state.replyChangedDecisions}
        appliedReplies={state.appliedReplies}
        dispatch={vi.fn()}
        localAi={DONE_LOCAL_AI}
        settled={true}
        onEditRequest={vi.fn()}
      />,
    );

    expect(document.querySelector('.brief-page__sub')?.textContent).toContain('12 decided');
    expect(document.querySelector('.brief-page__sub')?.textContent).toContain('1 still open');
    expect(screen.getByRole('button', { name: 'Answer one by one' })).toBeTruthy();

    const customQ = state.draft!.questions.find((q) => q.added)!;
    state = appReducer(state, { type: 'ANSWER_QUESTION', id: customQ.id, key: 'features', answer: 'Yes, auto-email PDFs' });
    view.rerender(
      <GuidedReview
        view="review"
        review={review}
        draft={state.draft!}
        guide={null}
        reviewSeq={state.reviewSeq}
        replyChangedDecisions={state.replyChangedDecisions}
        appliedReplies={state.appliedReplies}
        dispatch={vi.fn()}
        localAi={DONE_LOCAL_AI}
        settled={true}
        onEditRequest={vi.fn()}
      />,
    );
    expect(document.querySelector('.brief-page__sub')?.textContent).toContain('12 decided');
    expect(document.querySelector('.brief-page__sub')?.textContent).toContain('nothing left open');
  });

  it('P11-07d: editing an engine checklist item reflects in BriefPage launch rows', () => {
    let state = appReducer(INITIAL_STATE, {
      type: 'LOAD_SAMPLE',
      text: 'Build a bakery website with a contact form and online booking.',
    });
    const contact = state.draft!.checklist.find((c) => c.id.startsWith('check-') && /contact form/i.test(c.text))!;
    state = appReducer(state, { type: 'EDIT_CHECKLIST', id: contact.id, text: 'Enquiry form' });

    const review = deriveReview(state.reviewed, state.aiEnhanced)!;
    render(
      <GuidedReview
        view="review"
        review={review}
        draft={state.draft!}
        guide={null}
        reviewSeq={state.reviewSeq}
        replyChangedDecisions={state.replyChangedDecisions}
        appliedReplies={state.appliedReplies}
        dispatch={vi.fn()}
        localAi={DONE_LOCAL_AI}
        settled={true}
        onEditRequest={vi.fn()}
      />,
    );

    const featuresRow = [...document.querySelectorAll('.bp-row')].find(
      (el) => el.querySelector('.bp-row__label')?.textContent === 'Core features',
    )!;
    expect(featuresRow.textContent).toContain('Enquiry form');
  });

  it('P11-08a: CLEAR_AI_REVIEW removes source:ai findings even after APPLY_REPLY while keeping applied reply findings', () => {
    const req = 'Build a bakery website with a contact form.';
    let state = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text: req });
    const rulesRev = deriveReview(state.reviewed, state.aiEnhanced)!;
    const aiFinding: Finding = {
      id: 'ai-test-pages-1',
      decision: 'pages',
      kind: 'hedge',
      label: 'unclear',
      source: 'ai',
      value: 'FAQ page maybe',
      reason: 'On-device check',
      spans: [{ doc: 'request', start: 0, end: 5, text: 'Build' }],
    };
    const enhancedRev = { ...rulesRev, findings: [...rulesRev.findings, aiFinding] };
    state = appReducer(state, {
      type: 'APPLY_AI_REVIEW',
      record: { text: req, projectId: state.projectId, review: enhancedRev, totalMs: 120, memoryProfile: 'compact', addedCount: 1 },
    });

    state = appReducer(state, { type: 'RECORD_SENT_QUESTIONS' });
    const revWithAi = deriveReview(state.reviewed, state.aiEnhanced)!;
    const a1 = analyzeReply(state.conversation!, revWithAi, state.draft!, 'Budget is ₹50,000.');
    const ch = a1.changes.find((c) => c.decision === 'budget')!;
    state = appReducer(state, { type: 'APPLY_REPLY', analysis: a1, acceptedIds: [ch.id] });
    expect(deriveReview(state.reviewed, state.aiEnhanced)!.findings.some((f) => f.source === 'ai')).toBe(true);

    state = appReducer(state, { type: 'CLEAR_AI_REVIEW' });
    const afterClear = deriveReview(state.reviewed, state.aiEnhanced)!;
    expect(afterClear.findings.some((f) => f.source === 'ai')).toBe(false);
    expect(afterClear.findings.some((f) => f.decision === 'budget' && /50,000/.test(f.value))).toBe(true);
    expect(state.draft!.fields.find((f) => f.key === 'budget')?.value).toContain('₹50,000');
  });

  it('P11-08b: RESTORE_SESSION replays multi-reply chains with rotated Scope IDs and mixed choices', () => {
    const req = 'Build a bakery website with Menu and Contact form. Budget is ₹40,000.';
    let state = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text: req });
    state = appReducer(state, { type: 'RECORD_SENT_QUESTIONS' });
    const scope1 = state.draft!.sentScopeId!;

    // Reply 1: anchored by [Scope #1], touches manually edited budget with keep-mine AND adds Gallery
    state = appReducer(state, { type: 'EDIT_FIELD', key: 'budget', value: '₹42,000' });
    const rev0 = deriveReview(state.reviewed, state.aiEnhanced)!;
    const a1 = analyzeReply(
      state.conversation!,
      rev0,
      state.draft!,
      `[Scope ${scope1}]\nBudget is ₹45,000. Also add a Gallery page.`,
    );
    const a1Budget = a1.changes.find((c) => c.decision === 'budget')!;
    const a1Gallery = a1.changes.find((c) => c.decision === 'pages')!;
    state = appReducer(state, {
      type: 'APPLY_REPLY',
      analysis: a1,
      acceptedIds: [a1Budget.id, a1Gallery.id],
      choices: { [a1Budget.id]: 'keep-mine' },
    });

    // Now edit a question & re-record sent questions (rotating sentScopeId to a new value!)
    state = appReducer(state, { type: 'ADD_QUESTION', text: 'Need cake flavours list?' });
    state = appReducer(state, { type: 'RECORD_SENT_QUESTIONS' });

    // Reply 2: updates budget with use-client
    const rev1 = deriveReview(state.reviewed, state.aiEnhanced)!;
    const a2 = analyzeReply(state.conversation!, rev1, state.draft!, 'Actually make the budget ₹55,000.');
    const a2Budget = a2.changes.find((c) => c.decision === 'budget')!;
    state = appReducer(state, {
      type: 'APPLY_REPLY',
      analysis: a2,
      acceptedIds: [a2Budget.id],
      choices: { [a2Budget.id]: 'use-client' },
    });

    expect(saveSession(toStoredSession(state))).toBe(true);
    const restored = appReducer(INITIAL_STATE, { type: 'RESTORE_SESSION', session: loadSession().data! });
    const restoredRev = deriveReview(restored.reviewed, restored.aiEnhanced)!;

    expect(restoredRev.replies).toHaveLength(2);
    expect(restoredRev.findings.some((f) => f.spans.some((sp) => sp.doc === 'reply-1'))).toBe(true);
    expect(restoredRev.findings.some((f) => f.spans.some((sp) => sp.doc === 'reply-2'))).toBe(true);

    // Also test 0-question scopeConfirmation followed by Reply 2 -> RESTORE_SESSION
    let s2 = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text: 'Build a bakery website.' });
    for (const q of s2.draft!.questions) {
      if (q.included) s2 = appReducer(s2, { type: 'TOGGLE_QUESTION', id: q.id });
    }
    s2 = appReducer(s2, { type: 'RECORD_SENT_QUESTIONS' });
    const scRev = deriveReview(s2.reviewed, s2.aiEnhanced)!;
    const scId = s2.draft!.sentScopeId!;
    const scA1 = analyzeReply(s2.conversation!, scRev, s2.draft!, `[Scope ${scId}]\nScope confirmed.`);
    s2 = appReducer(s2, { type: 'APPLY_REPLY', analysis: scA1, acceptedIds: [] });
    const scA2 = analyzeReply(
      s2.conversation!,
      deriveReview(s2.reviewed, s2.aiEnhanced)!,
      s2.draft!,
      'Budget is ₹60,000.',
    );
    const scCh = scA2.changes.find((c) => c.decision === 'budget')!;
    s2 = appReducer(s2, { type: 'APPLY_REPLY', analysis: scA2, acceptedIds: [scCh.id] });
    expect(saveSession(toStoredSession(s2))).toBe(true);
    const restored2 = appReducer(INITIAL_STATE, { type: 'RESTORE_SESSION', session: loadSession().data! });
    const revRestored2 = deriveReview(restored2.reviewed, restored2.aiEnhanced)!;
    expect(revRestored2.replies).toHaveLength(2);
    expect(restored2.draft!.confirmedScope?.scopeId).toBe(scId);
    expect(restored2.draft!.fields.find((f) => f.key === 'budget')?.value).toContain('₹60,000');
  });
});
