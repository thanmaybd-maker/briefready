// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyze, analyzeReply, createDraft, sampleReply } from '../engine';
import { Composer } from './Composer';
import { DeviceCheckPanel } from './DeviceCheckPanel';
import { PrintScopeSheet } from './PrintScopeSheet';
import { AskPage } from './ReviewSteps';
import { SavedBriefsDrawer } from './SavedBriefsDrawer';
import { parseBackupJson } from './savedBriefs';
import { INITIAL_STATE, appReducer } from './state';

afterEach(() => {
  cleanup();
});

describe('Optional B15 — Brutal self-audit hardening (TDD)', () => {
  it('1. OPEN_REPLY_PANEL snapshots sentOptions so sampleReply and letter picks work even before Copy', () => {
    const request = 'Need a 5 page website for my boutique in Jaipur. Budget is 40k. Launch by 25 January.';
    let state = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text: request });
    expect(state.draft?.sentOptions).toBeUndefined();

    state = appReducer(state, { type: 'OPEN_REPLY_PANEL' });
    expect(state.draft?.sentQuestionIds?.length).toBeGreaterThan(0);
    expect(state.draft?.sentOptions).toBeDefined();

    const conv = { request, replies: [] };
    const review = analyze(request);
    const ex = sampleReply(conv, review, state.draft!);
    expect(ex).not.toBeNull();

    const parsed = analyzeReply(conv, review, state.draft!, '1A');
    expect(parsed.changes.some((c) => c.kind === 'answers')).toBe(true);
  });

  it('2. PrintScopeSheet displays live edited confirmed count matching Still open, and formats removals clearly', () => {
    const review = analyze('Need a website with a blog.');
    let draft = createDraft(review);
    draft = {
      ...draft,
      fields: draft.fields.map((f) =>
        f.key === 'budget' ? { ...f, value: '₹45,000', edited: true } : f,
      ),
    };

    render(
      <PrintScopeSheet finished
        draft={draft}
        review={review}
        appliedReplies={[
          {
            replyIndex: 1,
            analysis: {
              replyIndex: 1,
              text: 'Drop the blog',
              changes: [],
              unmatched: [],
              stillOpenQuestionIds: [],
            },
            acceptedIds: ['c1'],
            choices: {},
            changedDecisions: ['exclusions'],
            summaries: [
              { id: 'c1', decision: 'exclusions', kind: 'removes', beforeValue: 'Blog', afterValue: null },
            ],
          },
        ]}
      />,
    );

    const confirmedCount = draft.fields.filter((f) => f.value && f.value.trim()).length;
    const stillOpenCount = draft.fields.filter((f) => !f.value || !f.value.trim()).length;
    expect(screen.getByText(`Readiness: ${confirmedCount} / 12 confirmed`)).toBeTruthy();
    expect(screen.getByText(`Still open: ${stillOpenCount}`)).toBeTruthy();
    expect(screen.getByText(/Out of scope: Removed “Blog”/i)).toBeTruthy();
  });

  it('3. Composer strips UTF-8 BOM, confirms before replacing existing request on import, and clears status on edit', async () => {
    const user = userEvent.setup();
    const onChangeText = vi.fn();
    const onConfirmClear = vi.fn();

    const { rerender } = render(
      <Composer
        composerText="Existing client request about a clinic website."
        hasReview={false}
        isStale={false}
        hasEdits={false}
        blankError={null}
        tooLongError={null}
        confirmingClear={false}
        pendingSampleText={null}
        onChangeText={onChangeText}
        onReview={vi.fn()}
        onReviewTruncated={vi.fn()}
        onLoadSample={vi.fn()}
        onRequestLoadSample={vi.fn()}
        onCancelLoadSample={vi.fn()}
        onConfirmLoadSample={vi.fn()}
        onRequestClear={vi.fn()}
        onCancelClear={vi.fn()}
        onConfirmClear={onConfirmClear}
        onManualCopyText={vi.fn()}
      />,
    );

    const input = screen.getByLabelText(/Import text chat file/i) as HTMLInputElement;
    const bomFile = new File(['\uFEFFBuild a 4 page bakery site.'], 'chat.txt', { type: 'text/plain' });
    await user.upload(input, bomFile);

    // Must NOT silently overwrite existing text without confirmation
    expect(onChangeText).not.toHaveBeenCalled();
    expect(screen.getByText(/Replace the request you typed with chat\.txt\?/i)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: /Yes, load file/i }));
    expect(onChangeText).toHaveBeenCalledWith('Build a 4 page bakery site.');
    expect(screen.getByRole('status').textContent).toMatch(/Loaded chat\.txt/i);

    // Typing updates clear stale import status
    rerender(
      <Composer
        composerText="Build a 4 page bakery site."
        hasReview={false}
        isStale={false}
        hasEdits={false}
        blankError={null}
        tooLongError={null}
        confirmingClear={false}
        pendingSampleText={null}
        onChangeText={onChangeText}
        onReview={vi.fn()}
        onReviewTruncated={vi.fn()}
        onLoadSample={vi.fn()}
        onRequestLoadSample={vi.fn()}
        onCancelLoadSample={vi.fn()}
        onConfirmLoadSample={vi.fn()}
        onRequestClear={vi.fn()}
        onCancelClear={vi.fn()}
        onConfirmClear={onConfirmClear}
        onManualCopyText={vi.fn()}
      />,
    );
    await user.type(screen.getByLabelText(/Client request/i), ' Updated.');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('4. savedBriefs rejects malformed fields and empty backups, and SavedBriefsDrawer surfaces save failures', async () => {
    const user = userEvent.setup();
    const emptyBackup = parseBackupJson(JSON.stringify({
      format: 'briefready-backup',
      version: 1,
      exportedAt: '2026-12-12T01:00:00.000Z',
      entries: [],
    }));
    expect(emptyBackup.ok).toBe(false);

    const nullFieldBackup = parseBackupJson(JSON.stringify({
      v: 1,
      savedAt: '2026-12-12T01:00:00.000Z',
      request: 'Need a website',
      draft: { fields: [null], questions: [], checklist: [] },
      findingChanges: [],
    }));
    expect(nullFieldBackup.ok).toBe(false);

    render(
      <SavedBriefsDrawer
        open={true}
        entries={[]}
        canSaveCurrent={true}
        onSaveCurrent={() => false}
        onLoadEntry={vi.fn()}
        onDeleteEntry={vi.fn()}
        onImportEntries={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Save current brief/i }));
    expect(screen.getByRole('alert').textContent).toMatch(/storage/i);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('5. AskPage ignores Ctrl+D / Ctrl+A / Ctrl+K modifier shortcuts', async () => {
    const review = analyze('Build a website.');
    const draft = createDraft(review);
    const dispatch = vi.fn();

    render(<AskPage draft={draft} review={review} dispatch={dispatch} />);
    const firstQuestion = screen.getByRole('heading', { level: 3 }).textContent;

    fireEvent.keyDown(window, { key: 'd', ctrlKey: true });
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    fireEvent.keyDown(window, { key: 'a', metaKey: true });

    expect(dispatch).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe(firstQuestion);
  });

  it('6. DeviceCheckPanel focuses its heading on mount and closes on Escape when idle', async () => {
    const onClose = vi.fn();
    render(<DeviceCheckPanel onClose={onClose} />);

    const heading = screen.getByRole('heading', { name: /On-device AI device check/i });
    await waitFor(() => {
      expect(document.activeElement).toBe(heading);
    });

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
