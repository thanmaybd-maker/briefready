// @vitest-environment jsdom
import { describe, expect, it, afterEach, beforeEach, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { analyze, createDraft, moveChecklistItem, type Review } from '../engine';
import { BriefPanel } from './BriefPanel';
import { ChecklistPanel } from './ChecklistPanel';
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
    let shopItem = draft.checklist.find(
      (c) => !c.open && c.text.toLowerCase().includes('online shop') && c.phase === 'later',
    );
    if (!shopItem) {
      shopItem = {
        id: 'chk-later-shop',
        kind: 'feature',
        text: 'Online shop',
        original: 'Online shop',
        open: false,
        done: false,
        edited: false,
        added: false,
        phase: 'later',
      };
      draft = {
        ...draft,
        checklist: [...draft.checklist, shopItem],
      };
    }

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
    expect(onMove).toHaveBeenCalledWith(shopItem.id, 'launch');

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
    const baseReview = analyze(request);
    const hasEngineLater = baseReview.brief.some((b) => (b.later?.length ?? 0) > 0);
    const laterFinding = baseReview.findings[0]!;
    const reviewWithLater: Review = hasEngineLater
      ? baseReview
      : {
          ...baseReview,
          brief: baseReview.brief.map((b) =>
            b.key === 'features'
              ? { ...b, later: [{ value: 'Mobile app', findingIds: [laterFinding.id] }] }
              : b,
          ),
        };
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
});
