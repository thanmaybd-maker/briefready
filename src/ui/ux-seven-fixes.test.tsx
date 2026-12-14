// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  analyze,
  analyzeReply,
  applyReply,
  createDraft,
  editField,
  MAX_QUESTIONS,
  recordSentQuestions,
  settledLaunchCount,
} from '../engine';
import * as clipboard from '../utils/clipboard';
import * as liveApi from './liveApi';
import { liveSnapshot } from './liveMerge';
import { clientMessage, clientOptions } from './changes';
import { App } from './App';
import { GuidedReview } from './GuidedReview';
import { LiveInbox } from './LiveInbox';
import { ReplyReview } from './ReplyReview';
import { AskPage, ChangesPage } from './ReviewSteps';
import { appReducer, INITIAL_STATE } from './state';
import { useLiveOwner, type LiveSession } from './useLiveOwner';

const POTTERY =
  'Hi! We run a small pottery studio in Mysuru. We want a website with a workshop booking calendar and a gallery. No online shop for now. Maybe add a blog in phase 2. Budget around 40k. Launch soon.';

const DONE_LOCAL_AI = { phase: 'done' as const, progress: null, settledFor: POTTERY };

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('UX Seven Fixes Regression Suite', () => {
  it('Problem 1: Your brief never renders Copy questions for client or Paste client reply (open > 0 and open === 0)', () => {
    const review = analyze(POTTERY);
    const openDraft = createDraft(review);
    expect(openDraft.questions.filter((q) => q.included).length).toBeGreaterThan(0);

    const { rerender } = render(
      <GuidedReview
        view="review"
        review={review}
        draft={openDraft}
        guide={null}
        reviewSeq={1}
        dispatch={vi.fn()}
        localAi={DONE_LOCAL_AI}
        settled={true}
        onEditRequest={vi.fn()}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Your brief' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Copy questions for client/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Paste client reply/i })).toBeNull();

    // Also verify when open === 0 (every open question settled)
    const settledDraft = {
      ...openDraft,
      questions: openDraft.questions.map((q) => ({ ...q, included: false })),
      fields: openDraft.fields.map((f) => ({
        ...f,
        value: f.value?.trim() ? f.value : `Settled ${f.title}`,
        edited: true,
      })),
    };

    rerender(
      <GuidedReview
        view="review"
        review={review}
        draft={settledDraft}
        guide={null}
        reviewSeq={2}
        dispatch={vi.fn()}
        localAi={DONE_LOCAL_AI}
        settled={true}
        onEditRequest={vi.fn()}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Your brief' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Copy questions for client/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Paste client reply/i })).toBeNull();
  });

  it('Problems 2 & 3: What changed keeps crisp Original request, centered Launch/Later/Not Included 3-column classes, and scope reminder', () => {
    const review = analyze(POTTERY);
    const draft = createDraft(review);
    const { container } = render(<ChangesPage draft={draft} review={review} dispatch={vi.fn()} />);

    expect(screen.getByRole('heading', { name: /Launch, Later & Not Included/i })).toBeTruthy();
    expect(container.querySelector('.scope-summary-block__head')).not.toBeNull();
    expect(container.querySelector('.scope-summary-block__sub')?.textContent?.trim().length).toBeGreaterThan(0);

    expect(container.querySelector('.scope-summary-col--launch')).not.toBeNull();
    expect(container.querySelector('.scope-summary-col--later')).not.toBeNull();
    expect(container.querySelector('.scope-summary-col--excluded')).not.toBeNull();

    const firstCompareCol = container.querySelector('.compare__col:first-child');
    expect(firstCompareCol).not.toBeNull();
    expect(within(firstCompareCol as HTMLElement).getByRole('heading', { name: 'Original request' })).toBeTruthy();
    expect(firstCompareCol?.querySelector('.compare__quote')?.textContent).toContain('pottery studio in Mysuru');

    expect(
      screen.getByText(/Client asking for extra features mid-project\? Ready-made scope reminder/i),
    ).toBeTruthy();
  });

  it('Problems 4 & 7: Step 3 has unified ShareDesk channel menus (no mode toggle) and unlocks all 5 final exports in place on Finish review', async () => {
    const user = userEvent.setup();
    vi.spyOn(clipboard, 'copyText').mockResolvedValue('copied');

    render(<App />);
    await user.type(screen.getByLabelText('Client request'), POTTERY);
    await user.click(screen.getByRole('button', { name: 'Review request' }));
    await user.click(screen.getByRole('button', { name: /Proceed: see what changed/i }));
    await user.click(screen.getByRole('button', { name: /Proceed: \d+ client question/i }));

    expect(screen.getByRole('heading', { name: /Client questions|Ready to send/i })).toBeTruthy();

    // Problem 4: Zero old split mode-toggle buttons
    expect(screen.queryByRole('button', { name: 'Questions as text' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Interactive link' })).toBeNull();

    // Clicking WhatsApp, Gmail, and Email each opens the 2-option popover menu
    for (const channel of ['WhatsApp', 'Gmail', 'Email'] as const) {
      const btn = screen.getByRole('button', { name: channel });
      await user.click(btn);
      const menu = screen.getByRole('menu', { name: new RegExp(`Choose how to send via ${channel}`, 'i') });
      expect(within(menu).getByRole('menuitem', { name: /Copy questions/i })).toBeTruthy();
      expect(
        within(menu).getByRole('menuitem', { name: /Interactive link \(live data updates\)/i }),
      ).toBeTruthy();
      await user.keyboard('{Escape}');
      expect(screen.queryByRole('menu')).toBeNull();
    }

    // Problem 7 / Check 23: Zero final brief/AI export buttons BEFORE Finish review
    expect(screen.queryAllByRole('button', { name: /Copy brief/i })).toHaveLength(0);
    expect(screen.queryAllByRole('button', { name: /Copy as AI prompt/i })).toHaveLength(0);
    expect(screen.queryAllByRole('button', { name: /Open in AI/i })).toHaveLength(0);
    expect(screen.queryAllByRole('button', { name: /Print \/ Save PDF/i })).toHaveLength(0);
    expect(screen.queryAllByRole('button', { name: /Download \.md/i })).toHaveLength(0);

    // Click Finish review right on Step 3 -> stays on Step 3 and unlocks all 5 exports in place
    await user.click(screen.getByRole('button', { name: 'Finish review' }));

    expect(screen.getByRole('heading', { name: /Client questions|Ready to send/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Copy brief/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Copy as AI prompt/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Open in AI/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Print \/ Save PDF/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Download \.md/i })).toBeTruthy();
  }, 15_000);

  it('Problem 5a: After Let AI decide, pasting a client reply supersedes pure AI guesses and raises settledLaunchCount/readiness', () => {
    const req = 'Build a website for our bakery.';
    const review = analyze(req);
    let state = appReducer(appReducer(INITIAL_STATE, { type: 'SET_COMPOSER', text: req }), {
      type: 'REVIEW_REQUEST',
    });

    // Simulate "Let AI decide" on budget and deadline (sets decidedByAi: true, does NOT settle launch readiness)
    const budgetQ = state.draft!.questions.find((q) => q.decision === 'budget')!;
    const deadlineQ = state.draft!.questions.find((q) => q.decision === 'deadline')!;
    state = appReducer(state, {
      type: 'DECIDE_QUESTION',
      id: budgetQ.id,
      key: 'budget',
      answer: 'Around ₹30,000, confirm ceiling',
    });
    state = appReducer(state, {
      type: 'DECIDE_QUESTION',
      id: deadlineQ.id,
      key: 'deadline',
      answer: 'Target 4 weeks from kickoff',
    });

    const settledBefore = settledLaunchCount(state.draft!, review);
    expect(state.draft!.fields.find((f) => f.key === 'budget')?.decidedByAi).toBe(true);
    expect(state.draft!.fields.find((f) => f.key === 'deadline')?.decidedByAi).toBe(true);

    // Copy/record outgoing questions, then paste client's real reply
    const msg = clientMessage(state.draft!, review);
    expect(msg).toContain('[Scope #');
    state = appReducer(state, { type: 'OPEN_REPLY_PANEL' });

    const replyText = 'Budget is 45,000 rupees fixed. Launch by 25 March 2027.';
    const analysis = analyzeReply(state.conversation!, review, state.draft!, replyText);
    expect(analysis.scopeMismatch).toBeFalsy();
    expect(analysis.changes.length).toBeGreaterThanOrEqual(2);

    // Pure AI guesses must NOT trigger touchesEditedField / "Keep my wording"
    for (const ch of analysis.changes) {
      expect(ch.touchesEditedField).toBeFalsy();
    }

    const onApply = vi.fn();
    render(
      <ReplyReview
        draft={state.draft!}
        analysis={analysis}
        requestText={req}
        appliedReplies={[]}
        onApply={onApply}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: /Keep my wording/i })).toBeNull();
    expect(screen.getAllByText(/Replaces AI suggestion/i).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: /Apply \d+ changes?/i }));
    const [acceptedIds, choices] = onApply.mock.calls[0]!;
    state = appReducer(state, { type: 'APPLY_REPLY', analysis, acceptedIds, choices });

    const budgetAfter = state.draft!.fields.find((f) => f.key === 'budget')!;
    const deadlineAfter = state.draft!.fields.find((f) => f.key === 'deadline')!;
    expect(budgetAfter.value).toMatch(/45,000/);
    expect(budgetAfter.decidedByAi).toBeFalsy();
    expect(deadlineAfter.value).toMatch(/25 March/);
    expect(deadlineAfter.decidedByAi).toBeFalsy();
    expect(state.reviewed?.replyReview).toBeDefined();
    expect(settledLaunchCount(state.draft!, state.reviewed!.replyReview!)).toBeGreaterThan(settledBefore);
  });

  it('Problem 5b: Multi-pick line ("1 - A, 2 - A, 3 - 50k") and comma-separated reply update brief fields and raise readiness', () => {
    const req = 'Build a website for our studio.';
    const review = analyze(req);
    const conv = { request: req, replies: [] };

    // Case 1: Mixed multi-pick + free-text line ("1 - A, 2 - A, 3 - 50k")
    const baseDraft = recordSentQuestions(createDraft(review), (q) => clientOptions(q, createDraft(review)));
    // Put budget at position 3 so "3 - 50k" maps to budget while 1 & 2 map to letter picks
    const budgetIdx = baseDraft.questions.findIndex((q) => q.decision === 'budget');
    const reordered = [...baseDraft.questions];
    if (budgetIdx >= 0 && budgetIdx !== 2) {
      const [bq] = reordered.splice(budgetIdx, 1);
      reordered.splice(2, 0, bq!);
    }
    const seeded = recordSentQuestions({ ...baseDraft, questions: reordered }, (q) =>
      clientOptions(q, { ...baseDraft, questions: reordered }),
    );
    const beforeMulti = settledLaunchCount(seeded, review);
    const multiAnalysis = analyzeReply(conv, review, seeded, '1 - A, 2 - A, 3 - 50k');
    expect(multiAnalysis.changes.length).toBeGreaterThanOrEqual(3);
    const multiApplied = applyReply(
      conv,
      review,
      seeded,
      multiAnalysis,
      multiAnalysis.changes.map((c) => c.id),
    );
    expect(multiApplied.draft.fields.find((f) => f.key === 'budget')?.value).toMatch(/50k|50,000/i);
    expect(settledLaunchCount(multiApplied.draft, multiApplied.review)).toBeGreaterThan(beforeMulti);

    // Case 2: Comma-separated free-text reply ("Budget is 40k, deadline 20 March, pages Home About Contact")
    const freshDraft = recordSentQuestions(createDraft(review), (q) => clientOptions(q, createDraft(review)));
    const beforeComma = settledLaunchCount(freshDraft, review);
    const commaReply = 'Budget is 40k, deadline 20 March, pages Home About Contact';
    const commaAnalysis = analyzeReply(conv, review, freshDraft, commaReply);
    expect(commaAnalysis.changes.some((c) => c.decision === 'budget')).toBe(true);
    expect(commaAnalysis.changes.some((c) => c.decision === 'deadline')).toBe(true);
    expect(commaAnalysis.changes.some((c) => c.decision === 'pages')).toBe(true);
    const commaApplied = applyReply(
      conv,
      review,
      freshDraft,
      commaAnalysis,
      commaAnalysis.changes.map((c) => c.id),
    );
    expect(commaApplied.draft.fields.find((f) => f.key === 'budget')?.value).toMatch(/40k|40,000/i);
    expect(commaApplied.draft.fields.find((f) => f.key === 'deadline')?.value).toMatch(/20 March/i);
    expect(commaApplied.draft.fields.find((f) => f.key === 'pages')?.value).toMatch(/Home/i);
    expect(settledLaunchCount(commaApplied.draft, commaApplied.review)).toBeGreaterThan(beforeComma);
  });

  it('Problem 6a: Brief with >7 open items renders ALL open questions up front with no hidden reserve', () => {
    const review = analyze('Build a modern website quickly.');
    const draft = createDraft(review);
    expect(draft.questions.length).toBeGreaterThan(7);
    expect(draft.questions.length).toBeLessThanOrEqual(MAX_QUESTIONS);
    expect(draft.reserve ?? []).toHaveLength(0);

    render(<AskPage draft={draft} review={review} dispatch={vi.fn()} />);
    const outgoing = screen.getByRole('region', { name: /Outgoing questions/i });
    const checkboxes = within(outgoing).getAllByRole('checkbox');
    expect(checkboxes).toHaveLength(draft.questions.length);
    expect(checkboxes.length).toBeGreaterThan(7);
  });

  it('Problem 6b: Editing an active live-linked brief auto-publishes v2 on the same #live= URL without Update shared link', async () => {
    vi.useFakeTimers();
    const review = analyze('Build a bakery website in Pune.');
    const initialDraft = createDraft(review);
    const expiresAt = Date.now() + 7 * 86_400_000;
    const ownerV1: liveApi.Owner = {
      id: 'share123456',
      ownerKey: 'ownerkey1234',
      clientKey: 'clientkey123',
      version: 1,
      expiresAt,
    };
    const ownerV2: liveApi.Owner = { ...ownerV1, version: 2 };

    const createSpy = vi.spyOn(liveApi, 'createShare').mockResolvedValue(ownerV1);
    const publishSpy = vi.spyOn(liveApi, 'publishShare').mockResolvedValue(ownerV2);
    vi.spyOn(liveApi, 'getReplies').mockResolvedValue([]);

    const dispatch = vi.fn();
    const { result, rerender } = renderHook(
      ({ d }) => useLiveOwner('proj-auto-sync', d, review, true, dispatch, () => true),
      { initialProps: { d: initialDraft } },
    );

    let urlV1: string | null = null;
    await act(async () => {
      urlV1 = await result.current.publish();
    });
    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(urlV1).toContain('#live=share123456.clientkey123');
    expect(result.current.version).toBe(1);

    // Owner edits Deadline -> debounced auto-sync publishes v2 automatically on the SAME URL!
    const editedDraft = editField(initialDraft, 'deadline', '25 March 2027');
    rerender({ d: editedDraft });
    expect(result.current.changed).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(900);
    });

    expect(publishSpy).toHaveBeenCalledTimes(1);
    expect(result.current.version).toBe(2);
    expect(result.current.url).toBe(urlV1);
    expect(result.current.changed).toBe(false);
  });

  it('Problem 6c: LIVE_REPLY on v1 sets live notification banner, groups LiveInbox under Version 1, and shows Waiting for Version 2 once v2 exists', () => {
    const review = analyze('Build a bakery website in Pune.');
    let state = appReducer(
      appReducer(INITIAL_STATE, { type: 'SET_COMPOSER', text: review.request }),
      { type: 'REVIEW_REQUEST' },
    );
    const snapV1 = liveSnapshot(state.draft!, review);
    const firstQ = snapV1.payload.questions[0]!;

    state = appReducer(state, {
      type: 'LIVE_REPLY',
      project: state.projectId,
      snapshot: snapV1,
      reply: {
        id: 'sub-v1-1',
        seq: 1,
        version: 1,
        answers: [{ questionId: firstQ.id, text: firstQ.options[0] ?? 'Home, About, Contact', kind: 'choice' }],
        note: '',
        approved: false,
      },
    });

    expect(state.liveReplySeq).toBe(1);
    expect(state.replyToast?.isLive).toBe(true);
    expect(state.replyToast?.liveVersion).toBe(1);
    expect(state.replyToast?.message).toMatch(/Client replied on Version 1/i);

    // Publish v2 with updated requirements and no v2 reply yet
    const editedV2 = editField(state.draft!, 'deadline', '25 March 2027');
    const snapV2 = liveSnapshot(editedV2, review);
    const liveMock: LiveSession = {
      url: 'https://briefready.example/#live=abc123.def456',
      versions: { 1: snapV1, 2: snapV2 },
      published: snapV2.payload,
      changed: false,
      version: 2,
      expiresAt: Date.now() + 86_400_000,
      expired: false,
      publish: vi.fn(async () => 'https://briefready.example/#live=abc123.def456'),
      retrySync: vi.fn(async () => 'https://briefready.example/#live=abc123.def456'),
      stop: vi.fn(async () => undefined),
      busy: false,
      syncing: false,
      error: '',
    };

    render(
      <LiveInbox
        draft={editedV2}
        live={liveMock}
        liveReplySeq={state.liveReplySeq}
        dispatch={vi.fn()}
        onGoToQuestions={vi.fn()}
      />,
    );

    expect(screen.getByRole('heading', { name: /Client replies/i })).toBeTruthy();
    expect(screen.getByText('Version 1')).toBeTruthy();
    expect(screen.getByText('Initial questions')).toBeTruthy();
    expect(screen.getByText('Waiting for Version 2')).toBeTruthy();
    expect(screen.getByText('Version 2')).toBeTruthy();
    expect(screen.getByText('Based on updated requirements')).toBeTruthy();
  });
});
