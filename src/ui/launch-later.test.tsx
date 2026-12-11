// @vitest-environment jsdom
import { describe, expect, it, afterEach, beforeEach, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { analyze, createDraft, moveChecklistItem, type Review } from '../engine';
import { BriefPanel } from './BriefPanel';
import { ChecklistPanel } from './ChecklistPanel';
import { GuidedReview } from './GuidedReview';
import { appReducer, INITIAL_STATE } from './state';
import { loadSession, saveSession } from '../utils/storage';

describe('Improvement 2 — Launch scope vs Later (phase 2) UI', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('renders Launch scope, Later (phase 2), and Not included groups and moves items between phases', async () => {
    const user = userEvent.setup();
    const request = 'Build a website with a contact form. No blog. Later in phase 2 add a shop.';
    const review = analyze(request);
    let draft = createDraft(review);
    // The real engine files "Later in phase 2 add a shop" under Later (phase 2) by itself.
    const laterShop = draft.checklist.find((c) => c.phase === 'later' && c.text === 'Online shop');
    expect(laterShop).toBeTruthy();

    const onMove = vi.fn((id: string, to: 'launch' | 'later') => {
      draft = moveChecklistItem(draft, id, to);
    });

    const { rerender } = render(
      <ChecklistPanel
        draft={draft}
        review={review}
        onToggleChecklist={vi.fn()}
        onEditChecklist={vi.fn()}
        onAddChecklist={vi.fn()}
        onMoveChecklistPhase={onMove}
        onRemoveChecklist={vi.fn()}
      />,
    );

    const launchList = screen.getByRole('list', { name: 'Deliverables' });
    const laterList = screen.getByRole('list', { name: 'Later (phase 2)' });
    const excludedList = screen.getByRole('list', { name: 'Not included' });

    expect(within(launchList).getByDisplayValue('Contact form')).toBeTruthy();
    expect(within(laterList).getByDisplayValue('Online shop')).toBeTruthy();
    expect(within(excludedList).getByDisplayValue('Blog')).toBeTruthy();

    await user.click(within(laterList).getByRole('button', { name: /Move to launch.*"Online shop"/i }));
    expect(onMove).toHaveBeenCalledWith(laterShop!.id, 'launch');

    rerender(
      <ChecklistPanel
        draft={draft}
        review={review}
        onToggleChecklist={vi.fn()}
        onEditChecklist={vi.fn()}
        onAddChecklist={vi.fn()}
        onMoveChecklistPhase={onMove}
        onRemoveChecklist={vi.fn()}
      />,
    );
    expect(within(screen.getByRole('list', { name: 'Deliverables' })).getByDisplayValue('Online shop')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Later (phase 2)' })).toBeNull();
  });

  it('renders BriefField.later items with quote chips in BriefPanel and persists checklist moves across sessionStorage reload', () => {
    const request = 'Build a website with a contact form. Later add a mobile app.';
    const reviewWithLater: Review = analyze(request);
    // The real engine keeps the app out of the launch scope and lists it as later work.
    expect(reviewWithLater.brief.find((b) => b.key === 'deliverable')?.later?.map((l) => l.value)).toEqual(['Mobile app']);
    const draft = createDraft(reviewWithLater);

    render(
      <BriefPanel
        draft={draft}
        review={reviewWithLater}
        onEditField={vi.fn()}
        onResetField={vi.fn()}
      />,
    );

    expect(screen.getAllByText('Later (phase 2):').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Mobile app').length).toBeGreaterThan(0);

    // Persistence check through sessionStorage save -> load -> RESTORE_SESSION
    let s = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text: 'Build a website with a contact form and booking calendar.' });
    const firstDeliverable = s.draft!.checklist.find((c) => !c.open && c.kind === 'feature')!;
    s = appReducer(s, { type: 'MOVE_CHECKLIST_PHASE', id: firstDeliverable.id, to: 'later' });
    expect(s.draft!.checklist.find((c) => c.id === firstDeliverable.id)?.phase).toBe('later');
    expect(s.draft!.checklist.find((c) => c.id === firstDeliverable.id)?.movedByPerson).toBe(true);

    saveSession({
      request: s.reviewed!.text,
      draft: s.draft!,
      findingChanges: s.reviewed!.findingChanges,
      view: 'editor',
      conversation: s.conversation!,
    });
    const loaded = loadSession();
    expect(loaded.data).not.toBeNull();
    const restored = appReducer(INITIAL_STATE, { type: 'RESTORE_SESSION', session: loaded.data! });
    const restoredItem = restored.draft!.checklist.find((c) => c.id === firstDeliverable.id)!;
    expect(restoredItem.phase).toBe('later');
    expect(restoredItem.movedByPerson).toBe(true);
  });

  it('B8: moves items between Launch and Later directly from GuidedReview BriefPage and BriefPanel with ScopeHistory updated', async () => {
    const user = userEvent.setup();
    const request = 'Build a website with a contact form and booking calendar. Later in phase 2 add a shop.';
    let state = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text: request });
    const dispatch = (action: Parameters<typeof appReducer>[1]) => {
      state = appReducer(state, action);
    };

    const reviewNow = () => state.reviewed!.replyReview ?? analyze(state.reviewed!.text);
    const localAiIdle = { phase: 'idle' as const, progress: null, settledFor: null };

    const { rerender } = render(
      <GuidedReview
        view="review"
        review={reviewNow()}
        draft={state.draft!}
        guide={state.guide}
        reviewSeq={state.reviewSeq}
        dispatch={dispatch}
        localAi={localAiIdle}
        settled
        onEditRequest={vi.fn()}
      />,
    );

    // Move "Booking and appointments" from Launch -> Later directly on BriefPage
    await user.click(screen.getByRole('button', { name: /Move to later.*"Booking and appointments"/i }));
    expect(state.draft!.checklist.find((c) => c.text === 'Booking and appointments')?.phase).toBe('later');

    rerender(
      <GuidedReview
        view="review"
        review={reviewNow()}
        draft={state.draft!}
        guide={state.guide}
        reviewSeq={state.reviewSeq}
        dispatch={dispatch}
        localAi={localAiIdle}
        settled
        onEditRequest={vi.fn()}
      />,
    );

    const laterBox = document.querySelectorAll('.brief-later-row');
    expect(Array.from(laterBox).map((el) => el.textContent).join(' ')).toContain('Booking and appointments');
    expect(screen.getByText(/Moved “Booking and appointments” to Later \(phase 2\)/i)).toBeTruthy();

    // Move "Online shop" from Later -> Launch directly on BriefPage
    await user.click(screen.getByRole('button', { name: /Move to launch.*"Online shop"/i }));
    expect(state.draft!.checklist.find((c) => c.text === 'Online shop')?.phase).toBe('launch');

    rerender(
      <GuidedReview
        view="review"
        review={reviewNow()}
        draft={state.draft!}
        guide={state.guide}
        reviewSeq={state.reviewSeq}
        dispatch={dispatch}
        localAi={localAiIdle}
        settled
        onEditRequest={vi.fn()}
      />,
    );
    expect(screen.getByText(/Moved “Online shop” to Launch scope/i)).toBeTruthy();

    // Also verify BriefPanel triggers onMoveChecklistPhase for Launch -> Later (inside Options) and Later -> Launch
    cleanup();
    const onMove = vi.fn();
    render(
      <BriefPanel
        draft={state.draft!}
        review={reviewNow()}
        onEditField={vi.fn()}
        onResetField={vi.fn()}
        onMoveChecklistPhase={onMove}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Move to launch.*"Booking and appointments"/i }));
    expect(onMove).toHaveBeenCalledWith(expect.any(String), 'launch');

    await user.click(screen.getByRole('button', { name: /Options and custom wording for Core features/i }));
    await user.click(screen.getByRole('button', { name: /Move to later.*"Online shop"/i }));
    expect(onMove).toHaveBeenCalledWith(expect.any(String), 'later');
  });
});
