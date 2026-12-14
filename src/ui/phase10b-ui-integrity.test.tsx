// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addQuestion,
  addQuestionOption,
  analyze,
  analyzeReply,
  createDraft,
  editField,
  recordSentQuestions,
  saveReviewAnswer,
  type Review,
} from '../engine';
import * as clipboard from '../utils/clipboard';
import * as handoff from '../utils/handoff';
import { loadDraftRecovery, saveDraftRecovery, saveSession, type StoredSession } from '../utils/storage';
import { AiHandoffMenu } from './AiHandoffMenu';
import { BriefPanel } from './BriefPanel';
import { clientOptions } from './changes';
import { ChecklistPanel } from './ChecklistPanel';
import { computeScopeId } from './clientLink';
import { ErrorBoundary } from './ErrorBoundary';
import { Findings } from './Findings';
import { GuidedReview } from './GuidedReview';
import { PrintScopeSheet } from './PrintScopeSheet';
import { ProofLedger } from './ProofLedger';
import { ReadinessStrip } from './ReadinessStrip';
import { ReplyReview } from './ReplyReview';
import { AskPage, ChangesPage } from './ReviewSteps';
import { ScopeHistory } from './ScopeHistory';
import { appReducer, deriveReview, INITIAL_STATE } from './state';
import type { LocalAiState } from './useLocalAi';

const DONE_LOCAL_AI: LocalAiState = { phase: 'done', progress: null, settledFor: null };

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.clear();
});

describe('Phase 10B RED regression tests: UI State, Views, Print, Handoff & Integrity', () => {
  it('NEW-01: BriefPage hides Later items from Launch, hides superseded old values, and hides reply-removed items', () => {
    const req = 'Build a bakery website with Menu, Contact form, and Blog. Loyalty card later in phase 2. Budget is ₹40,000.';
    let state = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text: req });
    state = appReducer(state, { type: 'RECORD_SENT_QUESTIONS' });
    const rev1 = deriveReview(state.reviewed, state.aiEnhanced)!;
    const analysis = analyzeReply(
      state.conversation!,
      rev1,
      state.draft!,
      'Budget is ₹50,000. Drop the blog.',
    );
    const acceptedIds = analysis.changes.filter((c) => c.kind !== 'restates').map((c) => c.id);
    state = appReducer(state, { type: 'APPLY_REPLY', analysis, acceptedIds, choices: {} });
    // replyBaseReview must never bake in findingChanges (userConfirmed/dismissed)
    expect(state.reviewed?.replyBaseReview?.findings.some((f) => f.userConfirmed || f.dismissed)).toBe(false);

    const rev2 = deriveReview(state.reviewed, state.aiEnhanced)!;
    render(
      <GuidedReview
        view="review"
        review={rev2}
        draft={state.draft!}
        guide={null}
        reviewSeq={state.reviewSeq}
        dispatch={vi.fn()}
        localAi={DONE_LOCAL_AI}
        settled={true}
        onEditRequest={vi.fn()}
      />,
    );

    const budgetRow = [...document.querySelectorAll('.bp-row')].find(
      (el) => el.querySelector('.bp-row__label')?.textContent === 'Budget',
    ) as HTMLElement;
    expect(budgetRow).toBeTruthy();
    expect(budgetRow.textContent).toContain('₹50,000');
    expect(budgetRow.textContent).not.toContain('₹40,000');

    const featuresRow = [...document.querySelectorAll('.bp-row')].find(
      (el) => el.querySelector('.bp-row__label')?.textContent === 'Core features',
    ) as HTMLElement;
    expect(featuresRow).toBeTruthy();
    const launchList = featuresRow.querySelector('.bp-row__items') as HTMLElement;
    expect(launchList.textContent?.toLowerCase()).not.toContain('loyalty card');
    expect(launchList.textContent?.toLowerCase()).not.toContain('blog');
  });

  it('NEW-02: ChangesPage marked Original request only slices spans belonging to doc==="request"', () => {
    const req = 'Build a bakery website.';
    let state = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text: req });
    state = appReducer(state, { type: 'RECORD_SENT_QUESTIONS' });
    const rev1 = deriveReview(state.reviewed, state.aiEnhanced)!;
    const analysis = analyzeReply(
      state.conversation!,
      rev1,
      state.draft!,
      'Budget is ₹50,000 and launch date is 15 March 2027.',
    );
    const acceptedIds = analysis.changes.filter((c) => c.kind !== 'restates').map((c) => c.id);
    state = appReducer(state, { type: 'APPLY_REPLY', analysis, acceptedIds, choices: {} });
    // replyBaseReview must never bake in findingChanges (userConfirmed/dismissed)
    expect(state.reviewed?.replyBaseReview?.findings.some((f) => f.userConfirmed || f.dismissed)).toBe(false);

    const rev2 = deriveReview(state.reviewed, state.aiEnhanced)!;
    render(<ChangesPage draft={state.draft!} review={rev2} appliedReplies={state.appliedReplies} dispatch={vi.fn()} />);

    const origHeading = screen.getByRole('heading', { name: 'Original request' });
    const quote = origHeading.closest('section')!.querySelector('blockquote')!;
    expect(quote.textContent).toBe(req);
    // Spans from reply-1 (like "Budget is ₹50,000" at 0..17) must NEVER highlight request offsets 0..17!
    const marks = [...quote.querySelectorAll('mark')].map((m) => m.textContent);
    expect(marks.every((m) => m !== req.slice(0, 17))).toBe(true);
    expect(marks.some((m) => m?.includes('Build a bakery'))).toBe(false);
  });

  it('NEW-03: UNDO_REPLY back to 0 replies does not poison reviewed.replyBaseReview/replyReview', () => {
    const req = 'Build a bakery website quickly.';
    let state = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text: req });
    state = appReducer(state, { type: 'RECORD_SENT_QUESTIONS' });
    const rev1 = deriveReview(state.reviewed, state.aiEnhanced)!;
    const analysis = analyzeReply(state.conversation!, rev1, state.draft!, 'Budget is ₹45,000.');
    const acceptedIds = analysis.changes.filter((c) => c.kind !== 'restates').map((c) => c.id);

    state = appReducer(state, { type: 'APPLY_REPLY', analysis, acceptedIds, choices: {} });
    // replyBaseReview must never bake in findingChanges (userConfirmed/dismissed)
    expect(state.reviewed?.replyBaseReview?.findings.some((f) => f.userConfirmed || f.dismissed)).toBe(false);
    state = appReducer(state, { type: 'UNDO_REPLY' });

    expect(state.appliedReplies).toHaveLength(0);
    expect(state.reviewed?.replyBaseReview).toBeUndefined();
    expect(state.reviewed?.replyReview).toBeUndefined();

    // APPLY_AI_REVIEW must still work after undoing Reply 1 back to 0 replies.
    const aiRev: Review = {
      ...rev1,
      findings: [
        ...rev1.findings,
        {
          id: 'ai-test-1',
          decision: 'hosting',
          kind: 'item',
          label: 'unclear',
          value: 'Managed hosting',
          reason: 'Mentioned indirectly',
          spans: [{ doc: 'request', start: 0, end: 5, text: 'Build' }],
          source: 'ai',
        },
      ],
    };
    const afterAi = appReducer(state, {
      type: 'APPLY_AI_REVIEW',
      record: {
        projectId: state.projectId,
        text: req,
        review: aiRev,
        totalMs: 100,
        memoryProfile: 'warm',
        addedCount: 1,
      },
    });
    expect(deriveReview(afterAi.reviewed, afterAi.aiEnhanced)!.findings.some((f) => f.id === 'ai-test-1')).toBe(true);
  });

  it('NEW-08: settling a conflicting decision in draft.fields clears BriefPage Conflicts to resolve and PrintScopeSheet Unresolved Conflicts', () => {
    const req = 'Need a website where customers see their past orders. No user login or accounts.';
    const review = analyze(req);
    const rawDraft = createDraft(review);
    const conflictFinding = review.findings.find(
      (f) => !f.dismissed && !f.userConfirmed && f.label === 'unclear' && (f.kind === 'tension' || f.kind === 'conflict'),
    );
    expect(conflictFinding).toBeTruthy();

    const settledDraft = editField(rawDraft, conflictFinding!.decision, 'Guest order lookup via order ID and email (no login)');

    const { unmount } = render(
      <GuidedReview
        view="review"
        review={review}
        draft={settledDraft}
        guide={null}
        reviewSeq={1}
        dispatch={vi.fn()}
        localAi={DONE_LOCAL_AI}
        settled={true}
        onEditRequest={vi.fn()}
      />,
    );
    expect(screen.queryByRole('heading', { name: /Conflicts to resolve/i })).toBeNull();
    unmount();

    render(<PrintScopeSheet finished draft={settledDraft} review={review} appliedReplies={[]} />);
    expect(screen.queryByText(/How should we reconcile/i)).toBeNull();
  });

  it('P1-01: UNDO_FINDING reverts a finding confirmed before APPLY_REPLY and after RESTORE_SESSION with replies', () => {
    const req = 'Build a bakery website quickly.';
    let state = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text: req });
    const rev0 = deriveReview(state.reviewed, state.aiEnhanced)!;
    const unclear = rev0.findings.find((f) => f.label === 'unclear' && !f.dismissed)!;
    expect(unclear).toBeTruthy();

    state = appReducer(state, { type: 'CONFIRM_FINDING', id: unclear.id });
    expect(deriveReview(state.reviewed, state.aiEnhanced)!.findings.find((f) => f.id === unclear.id)?.userConfirmed).toBe(true);

    state = appReducer(state, { type: 'RECORD_SENT_QUESTIONS' });
    const revBeforeReply = deriveReview(state.reviewed, state.aiEnhanced)!;
    const analysis = analyzeReply(state.conversation!, revBeforeReply, state.draft!, 'Budget is ₹50,000.');
    const acceptedIds = analysis.changes.filter((c) => c.kind !== 'restates').map((c) => c.id);
    state = appReducer(state, { type: 'APPLY_REPLY', analysis, acceptedIds, choices: {} });
    // replyBaseReview must never bake in findingChanges (userConfirmed/dismissed)
    expect(state.reviewed?.replyBaseReview?.findings.some((f) => f.userConfirmed || f.dismissed)).toBe(false);

    // Undo finding immediately after APPLY_REPLY
    const afterUndoDirect = appReducer(state, { type: 'UNDO_FINDING', id: unclear.id });
    expect(deriveReview(afterUndoDirect.reviewed, afterUndoDirect.aiEnhanced)!.findings.find((f) => f.id === unclear.id)?.userConfirmed).toBeFalsy();

    // Now simulate RESTORE_SESSION with confirmed finding + applied reply, then UNDO_FINDING
    const stored: StoredSession = {
      v: 1,
      projectId: state.projectId,
      savedAt: new Date().toISOString(),
      request: req,
      draft: state.draft!,
      findingChanges: state.reviewed!.findingChanges,
      view: 'editor',
      conversation: state.conversation!,
      appliedReplies: state.appliedReplies,
      replyChangedDecisions: state.replyChangedDecisions,
      activeLedgerDoc: state.activeLedgerDoc,
    };
    const restored = appReducer(INITIAL_STATE, { type: 'RESTORE_SESSION', session: stored });
    expect(deriveReview(restored.reviewed, restored.aiEnhanced)!.findings.find((f) => f.id === unclear.id)?.userConfirmed).toBe(true);
    const afterUndoRestored = appReducer(restored, { type: 'UNDO_FINDING', id: unclear.id });
    expect(deriveReview(afterUndoRestored.reviewed, afterUndoRestored.aiEnhanced)!.findings.find((f) => f.id === unclear.id)?.userConfirmed).toBeFalsy();
  });

  it('P1-02 + NEW-09: post-reply edit + RESTORE_SESSION preserves Reply 1 findings/quotes, and 0-question scopeConfirmation updates deriveReview and survives reload after edits', () => {
    // Part A: post-reply edit + RESTORE_SESSION preserves Reply 1 findings & quotes
    const req = 'Build a bakery website.';
    let state = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text: req });
    state = appReducer(state, { type: 'RECORD_SENT_QUESTIONS' });
    const rev1 = deriveReview(state.reviewed, state.aiEnhanced)!;
    const analysis = analyzeReply(state.conversation!, rev1, state.draft!, 'Budget is ₹50,000.');
    const acceptedIds = analysis.changes.filter((c) => c.kind !== 'restates').map((c) => c.id);
    state = appReducer(state, { type: 'APPLY_REPLY', analysis, acceptedIds, choices: {} });
    // replyBaseReview must never bake in findingChanges (userConfirmed/dismissed)
    expect(state.reviewed?.replyBaseReview?.findings.some((f) => f.userConfirmed || f.dismissed)).toBe(false);
    // User edits budget AFTER Reply 1
    state = appReducer(state, { type: 'EDIT_FIELD', key: 'budget', value: '₹55,000 (updated)' });

    const stored: StoredSession = {
      v: 1,
      projectId: state.projectId,
      savedAt: new Date().toISOString(),
      request: req,
      draft: state.draft!,
      findingChanges: state.reviewed!.findingChanges,
      view: 'review',
      conversation: state.conversation!,
      appliedReplies: state.appliedReplies,
      replyChangedDecisions: state.replyChangedDecisions,
      activeLedgerDoc: state.activeLedgerDoc,
    };
    const restored = appReducer(INITIAL_STATE, { type: 'RESTORE_SESSION', session: stored });
    const restoredRev = deriveReview(restored.reviewed, restored.aiEnhanced)!;
    expect(restoredRev.replies).toHaveLength(1);
    expect(restoredRev.findings.some((f) => f.spans.some((sp) => sp.doc === 'reply-1'))).toBe(true);
    expect(restored.draft!.fields.find((f) => f.key === 'budget')?.value).toBe('₹55,000 (updated)');

    // Part B: 0-question scopeConfirmation immediately updates deriveReview AND survives post-confirm edit + reload
    let state0 = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text: req });
    for (const q of state0.draft!.questions) {
      if (q.included) state0 = appReducer(state0, { type: 'TOGGLE_QUESTION', id: q.id });
    }
    state0 = appReducer(state0, { type: 'RECORD_SENT_QUESTIONS' });
    const rev0 = deriveReview(state0.reviewed, state0.aiEnhanced)!;
    const scopeId = state0.draft!.sentScopeId ?? computeScopeId(state0.draft!, rev0);
    const confirmAnalysis = analyzeReply(
      state0.conversation!,
      rev0,
      state0.draft!,
      `[Scope ${scopeId}]\nScope confirmed.`,
    );
    expect(confirmAnalysis.scopeConfirmation).toBe(scopeId);
    state0 = appReducer(state0, { type: 'APPLY_REPLY', analysis: confirmAnalysis, acceptedIds: [], choices: {} });
    const derivedAfterConfirm = deriveReview(state0.reviewed, state0.aiEnhanced)!;
    expect(derivedAfterConfirm.replies).toHaveLength(1);

    // Edit scope after confirmation, then reload
    state0 = appReducer(state0, { type: 'EDIT_FIELD', key: 'budget', value: '₹60,000' });
    const stored0: StoredSession = {
      v: 1,
      projectId: state0.projectId,
      savedAt: new Date().toISOString(),
      request: req,
      draft: state0.draft!,
      findingChanges: state0.reviewed!.findingChanges,
      view: 'review',
      conversation: state0.conversation!,
      appliedReplies: state0.appliedReplies,
      replyChangedDecisions: state0.replyChangedDecisions,
      activeLedgerDoc: state0.activeLedgerDoc,
    };
    const restored0 = appReducer(INITIAL_STATE, { type: 'RESTORE_SESSION', session: stored0 });
    expect(deriveReview(restored0.reviewed, restored0.aiEnhanced)!.replies).toHaveLength(1);
    expect(restored0.draft!.confirmedScope?.scopeId).toBe(scopeId);
  });

  it('P1-04: @media print does not unconditionally hide #main-workspace and uses multi-page safe print layout', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/app.css'), 'utf8');
    const printIdx = css.indexOf('@media print');
    expect(printIdx).toBeGreaterThan(-1);
    const printBlock = css.slice(printIdx);
    // #main-workspace must only be hidden when printing the scope sheet, never unconditionally!
    expect(printBlock).not.toMatch(/^\s*#main-workspace\s*,?\s*$/m);
    expect(printBlock).toMatch(/app-shell--printing-sheet\s+#main-workspace|has\(\.print-sheet\)\s+#main-workspace/);
    // .print-sheet__grid must not force 2-column grid across page breaks, and .print-sheet__section must not clip via break-inside: avoid
    expect(printBlock).not.toMatch(/\.print-sheet__grid\s*\{[^}]*grid-template-columns:\s*1fr\s+1fr/s);
    expect(printBlock).not.toMatch(/\.print-sheet__section\s*\{[^}]*break-inside:\s*avoid/s);
  });

  it('NEW-10: BriefPage and BriefPanel display draft.questionAnswers with edit and undo controls', async () => {
    const user = userEvent.setup();
    const req = 'Build a bakery website.';
    const review = analyze(req);
    let draft = createDraft(review);
    draft = addQuestion(draft, 'Should invoices include GST?');
    const customQ = draft.questions.find((q) => q.added)!;
    draft = saveReviewAnswer(draft, 'features', 'Yes, 18% GST breakdown on every invoice', customQ.id, 'person');
    expect(draft.questionAnswers?.[customQ.id]).toBeTruthy();

    const dispatch = vi.fn();
    const { unmount } = render(
      <GuidedReview
        view="review"
        review={review}
        draft={draft}
        guide={null}
        reviewSeq={1}
        dispatch={dispatch}
        localAi={DONE_LOCAL_AI}
        settled={true}
        onEditRequest={vi.fn()}
      />,
    );
    expect([...document.querySelectorAll('.bp-row__label')].some((el) => el.textContent === 'Should invoices include GST?')).toBe(true);
    expect(screen.getByText('Yes, 18% GST breakdown on every invoice')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Undo Should invoices include GST\?/i }));
    expect(dispatch).toHaveBeenCalledWith({ type: 'UNDO_DECISION', key: 'features', id: customQ.id });
    unmount();

    const onEditQA = vi.fn();
    const onUndoDecision = vi.fn();
    render(
      <BriefPanel
        draft={draft}
        review={review}
        onEditField={vi.fn()}
        onResetField={vi.fn()}
        onEditQuestionAnswer={onEditQA}
        onUndoDecision={onUndoDecision}
      />,
    );
    const qaInput = screen.getByLabelText('Should invoices include GST?') as HTMLInputElement;
    expect(qaInput.value).toBe('Yes, 18% GST breakdown on every invoice');
    fireEvent.change(qaInput, { target: { value: 'Yes, 18% GST + HSN code' } });
    expect(onEditQA).toHaveBeenCalledWith(customQ.id, 'Yes, 18% GST + HSN code');
  });

  it('NEW-11: GuideStep rejects non-committing answers and GUIDE_SAVE refuses to mark them saved', () => {
    const req = 'Build a bakery website.';
    let state = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text: req });
    state = appReducer(state, { type: 'OPEN_GUIDE' });
    const qId = state.guide!.order[0]!;
    state = appReducer(state, { type: 'GUIDE_ANSWER', id: qId, text: 'Not sure yet' });

    const afterAttempt = appReducer(state, { type: 'GUIDE_SAVE', id: qId });
    expect(afterAttempt.guide!.saved[qId]).toBeFalsy();
    expect(afterAttempt.guide!.index).toBe(0);

    const rev = deriveReview(state.reviewed, state.aiEnhanced)!;
    render(
      <GuidedReview
        view="guide"
        review={rev}
        draft={state.draft!}
        guide={state.guide}
        reviewSeq={state.reviewSeq}
        dispatch={vi.fn()}
        localAi={DONE_LOCAL_AI}
        settled={true}
        onEditRequest={vi.fn()}
      />,
    );
    expect((screen.getByRole('button', { name: 'Save and continue' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/That sounds undecided/i)).toBeTruthy();
  });

  it('NEW-12: AskPage records sent snapshot when untruncated WhatsApp opens even if clipboard falls back to manual', async () => {
    vi.spyOn(clipboard, 'copyText').mockResolvedValue('manual');
    const openSpy = vi.spyOn(handoff, 'openExternalHandoff').mockReturnValue(true);
    const user = userEvent.setup();
    const review = analyze('Build a bakery website.');
    const draft = createDraft(review);
    const dispatch = vi.fn();

    render(<AskPage draft={draft} review={review} dispatch={dispatch} />);
    await user.click(screen.getByRole('button', { name: 'WhatsApp' }));
    await user.click(screen.getByRole('menuitem', { name: /Copy questions/i }));

    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'RECORD_SENT_QUESTIONS' }));
  });

  it('NEW-16: ScopeHistory formats removes cleanly, ReplyReview counts/selects/jumps customAnswers, AskPage caps options at 8 & readiness <100% with custom Q, ChecklistPanel keeps cleared field-* mounted', async () => {
    const req = 'Build a bakery website with Menu and Blog.';
    const review = analyze(req);
    let draft = createDraft(review);

    // ScopeHistory removes formatting
    render(
      <ScopeHistory
        draft={draft}
        appliedReplies={[
          {
            replyIndex: 1,
            analysis: {
              replyIndex: 1,
              text: 'Drop the blog.',
              changes: [],
              unmatched: [],
              stillOpenQuestionIds: [],
              customAnswers: [],
            },
            acceptedIds: ['r1:exclusions:0-14'],
            choices: {},
            changedDecisions: ['exclusions'],
            summaries: [
              { id: 'r1:exclusions:0-14', decision: 'exclusions', kind: 'removes', beforeValue: null, afterValue: 'Blog' },
            ],
            answeredQuestions: [],
          },
        ]}
      />,
    );
    expect(screen.getByText(/Removed/i)).toBeTruthy();
    expect(screen.queryByText(/To be confirmed → Blog/i)).toBeNull();
    cleanup();

    // ReplyReview customAnswers count, Select all at 2 total selectable, and mobile Show in reply
    draft = addQuestion(draft, 'Need GST invoice?');
    const customQ = draft.questions.find((q) => q.added)!;
    draft = recordSentQuestions(draft, (q) => clientOptions(q, draft));
    const replyAnalysis = analyzeReply(
      { request: req, replies: [] },
      review,
      draft,
      `Budget is ₹50,000.\n${draft.sentQuestionIds!.indexOf(customQ.id) + 1}. Yes please include GST`,
    );
    if ((replyAnalysis.customAnswers?.length ?? 0) === 0) {
      replyAnalysis.customAnswers = [
        {
          id: 'r1:custom:0',
          questionId: customQ.id,
          text: customQ.text,
          answer: 'Yes please include GST',
          quote: { doc: 'reply-1', start: 0, end: 18, text: 'Budget is ₹50,000.' },
        },
      ];
    }
    const singleChangePlusCustom = {
      ...replyAnalysis,
      changes: replyAnalysis.changes.slice(0, 1),
    };
    render(
      <ReplyReview
        requestText={req}
        draft={draft}
        analysis={singleChangePlusCustom}
        appliedReplies={[]}
        onApply={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByText(/2 proposed changes/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Clear all|Select all/i })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Show in reply' }).length).toBeGreaterThanOrEqual(2);
    cleanup();

    // GuidedReview hides "Let AI decide" on custom questions
    render(
      <GuidedReview
        view="review"
        review={review}
        draft={{ ...draft, questions: [customQ] }}
        guide={null}
        reviewSeq={1}
        dispatch={vi.fn()}
        localAi={DONE_LOCAL_AI}
        settled={true}
        onEditRequest={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: /^Let AI decide/i })).toBeNull();
    cleanup();

    // AskPage caps custom options at 8
    let optDraft = createDraft(review);
    const firstQ = optDraft.questions.find((q) => q.included)!;
    for (let i = 1; i <= 10; i++) optDraft = addQuestionOption(optDraft, firstQ.id, `Choice ${i}`);
    render(<AskPage draft={optDraft} review={review} dispatch={vi.fn()} />);
    expect(screen.getByRole('button', { name: /Max 8 options reached/i })).toHaveProperty('disabled', true);
    cleanup();

    // ChecklistPanel keeps field-* textarea mounted when cleared mid-edit
    let editedDraft = editField(createDraft(review), 'features', 'Custom cake builder');
    const ChecklistHarness = () => {
      const [d, setD] = React.useState(editedDraft);
      return (
        <ChecklistPanel
          draft={d}
          review={review}
          onToggleChecklist={vi.fn()}
          onEditChecklist={(id, text) =>
            setD((prev) => appReducer({ ...INITIAL_STATE, draft: prev }, { type: 'EDIT_CHECKLIST', id, text }).draft!)
          }
          onAddChecklist={vi.fn()}
          onRemoveChecklist={vi.fn()}
        />
      );
    };
    const React = await import('react');
    render(<ChecklistHarness />);
    const input = screen.getByDisplayValue('Custom cake builder') as HTMLTextAreaElement;
    input.focus();
    fireEvent.change(input, { target: { value: '' } });
    expect(document.getElementById(input.id)).not.toBeNull();
    fireEvent.change(document.getElementById(input.id)!, { target: { value: 'Birthday cake builder' } });
    expect(screen.getByDisplayValue('Birthday cake builder')).toBeTruthy();
  });

  it('P2-01, P2-04, P2-09, P2-10, P2-12, P2-14: ReadinessStrip AI guess, Findings AI assumption, deliverable no Move to later, REVIEW_REQUEST keepEdits cleanup, ProofLedger cross-doc Quote 2, ErrorBoundary recovery clear', async () => {
    const user = userEvent.setup();
    const req = 'Build a bakery website.';
    const review = analyze(req);
    let draft = createDraft(review);
    const budgetQ = draft.questions.find((q) => q.decision === 'budget')!;
    draft = saveReviewAnswer(draft, 'budget', 'Around ₹50,000', budgetQ.id, 'ai', 'Gemini');

    // ReadinessStrip shows AI guess (not Settled) for AI-only field
    const { unmount: u1 } = render(<ReadinessStrip review={review} draft={draft} reviewSeq={1} onJumpToDecision={vi.fn()} />);
    const budgetBtn = screen.getByRole('button', { name: /Budget/i });
    expect(within(budgetBtn).getByText('AI guess')).toBeTruthy();
    u1();

    // Findings shows AI assumption (not Decided) for AI resolution
    const { unmount: u2 } = render(
      <Findings
        review={review}
        resolutions={{ budget: { text: 'Around ₹50,000', by: 'Chosen by Gemini', status: 'ai' } }}
        activeFilter="all"
        selectedFindingId={null}
        focusFindingSeq={0}
        focusDecision={null}
        isActiveTab={true}
        onSetFilter={vi.fn()}
        onSelectQuote={vi.fn()}
        onConfirmFinding={vi.fn()}
        onDismissFinding={vi.fn()}
        onUndoFinding={vi.fn()}
        onEditInBrief={vi.fn()}
      />,
    );
    const budgetGroup = document.getElementById('decision-budget')!;
    expect(within(budgetGroup).getByText('AI assumption')).toBeTruthy();
    expect(within(budgetGroup).queryByText('Decided')).toBeNull();
    u2();

    // ChecklistPanel hides Move to later on deliverable
    const { unmount: u3 } = render(
      <ChecklistPanel
        draft={draft}
        review={review}
        onToggleChecklist={vi.fn()}
        onEditChecklist={vi.fn()}
        onAddChecklist={vi.fn()}
        onMoveChecklistPhase={vi.fn()}
        onRemoveChecklist={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: /Move to later ".*website.*"/i })).toBeNull();
    u3();

    // REVIEW_REQUEST keepEdits strips orphaned reply-era confirmedScope & sentScopeId & client questionAnswers
    let st = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text: req });
    st = appReducer(st, { type: 'RECORD_SENT_QUESTIONS' });
    st = {
      ...st,
      draft: {
        ...st.draft!,
        confirmedScope: { scopeId: '#1234', replyIndex: 1 },
        questionAnswers: {
          'q-c1': {
            text: 'Custom?',
            answer: 'Yes',
            key: null,
            by: 'client',
            quote: { doc: 'reply-1', start: 0, end: 3, text: 'Yes' },
          },
        },
      },
    };
    st = appReducer(st, { type: 'SET_COMPOSER', text: 'Build a bakery website with Menu and Contact form.' });
    st = appReducer(st, { type: 'REVIEW_REQUEST', keepEdits: true });
    expect(st.draft!.confirmedScope).toBeUndefined();
    expect(st.draft!.sentScopeId).toBeUndefined();
    expect(st.draft!.questionAnswers?.['q-c1']).toBeUndefined();

    // ProofLedger Quote 2 of N switches doc via onSelectDoc
    const onSelectDoc = vi.fn();
    const onVisitSpan = vi.fn();
    const multiDocReview: Review = {
      ...review,
      replies: [{ index: 1, text: 'Budget is ₹50,000.' }],
      findings: [
        ...review.findings,
        {
          id: 'multi-doc-1',
          decision: 'budget',
          kind: 'item',
          label: 'confirmed',
          value: '₹50,000',
          reason: 'Confirmed in reply',
          spans: [
            { doc: 'request', start: 0, end: 5, text: 'Build' },
            { doc: 'reply-1', start: 10, end: 17, text: '₹50,000' },
          ],
          source: 'rules',
        },
      ],
    };
    const { unmount: u4 } = render(
      <ProofLedger
        review={multiDocReview}
        selectedFindingId="multi-doc-1"
        returnToFindingId={null}
        onVisitSpan={onVisitSpan}
        conversation={{ request: req, replies: [{ index: 1, text: 'Budget is ₹50,000.' }] }}
        activeDoc="request"
        onSelectDoc={onSelectDoc}
        onSelectFinding={vi.fn()}
        onBackToFinding={vi.fn()}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Quote 2 of 2' }));
    expect(onSelectDoc).toHaveBeenCalledWith('reply-1');
    u4();

    // ErrorBoundary clears draftRecovery on Clear saved session & reload
    saveDraftRecovery({ composerText: 'Unsaved recovery text' });
    saveSession({
      request: req,
      draft,
      findingChanges: [],
    });
    const Boom = () => {
      throw new Error('Synthetic crash');
    };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { unmount: u5 } = render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Clear saved session/i }));
    expect(loadDraftRecovery()).toBeNull();
    u5();
  });

  it('P3 #1: AiHandoffMenu calls openExternalHandoff synchronously before clipboard resolves and restores focus on Escape', async () => {
    const user = userEvent.setup();
    const review = analyze('Build a bakery website.');
    const draft = createDraft(review);
    const events: string[] = [];
    let resolveCopy!: (v: 'copied') => void;
    vi.spyOn(clipboard, 'copyText').mockImplementation(
      () =>
        new Promise((res) => {
          events.push('copy-start');
          resolveCopy = (v) => {
            events.push('copy-done');
            res(v);
          };
        }),
    );
    vi.spyOn(handoff, 'openExternalHandoff').mockImplementation(() => {
      events.push('open-window');
      return true;
    });

    render(<AiHandoffMenu finished draft={draft} review={review} />);
    const trigger = screen.getByRole('button', { name: /Open in AI/i });
    await user.click(trigger);
    fireEvent.keyDown(window, { key: 'Escape' });
    await act(async () => {
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));
    });
    expect(document.activeElement).toBe(trigger);

    await user.click(trigger);
    await user.click(screen.getByRole('button', { name: /Open in ChatGPT/i }));
    expect(events[0]).toBe('open-window');
    resolveCopy('copied');
  });
});
