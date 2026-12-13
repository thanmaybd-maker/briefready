// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyze, createDraft } from '../engine';
import type { CloudAddition, CloudConflict } from '../ai/cloud';
import { loadSession, saveSession } from '../utils/storage';
import { AiStatus } from './AiStatus';
import { Findings } from './Findings';
import { fitsClient } from './guide';
import { GuidedReview } from './GuidedReview';
import { appReducer, INITIAL_STATE } from './state';
import type { LocalAiState } from './useLocalAi';
import type { Readiness } from './useReadiness';

const cloud = vi.hoisted(() => ({
  on: false,
  additions: [] as CloudAddition[],
  conflicts: [] as CloudConflict[],
}));

vi.mock('../ai/cloud', () => ({
  cloudAvailable: () => Promise.resolve(cloud.on),
  fetchAdditions: (
    _req: string,
    _ctx: string,
    _sig: AbortSignal,
    _ep?: string,
    _scope?: unknown,
    onConflicts?: (c: CloudConflict[]) => void,
  ) => {
    if (onConflicts && cloud.conflicts.length) onConflicts(cloud.conflicts);
    return Promise.resolve(cloud.additions);
  },
  fetchSuggestions: () => Promise.resolve([]),
  fetchDecisions: () => Promise.resolve({ provider: 'Gemini', answers: [] }),
  DecideUnsupported: class extends Error {},
}));

afterEach(() => {
  cleanup();
  cloud.on = false;
  cloud.additions = [];
  cloud.conflicts = [];
  vi.unstubAllGlobals();
});

const DONE: LocalAiState = { phase: 'done', progress: null, settledFor: null };

describe('Batch 3 UI & Accessibility Audit Closures', () => {
  it('UX-04: shows unrecognized-request notice and Edit request button when only missing gaps exist', async () => {
    const req = 'Hello there, hope your week is going great!';
    const review = analyze(req);
    const draft = createDraft(review);
    const onEdit = vi.fn();

    render(
      <GuidedReview
        view="review"
        review={review}
        draft={draft}
        guide={null}
        reviewSeq={1}
        dispatch={vi.fn()}
        localAi={DONE}
        settled
        onEditRequest={onEdit}
      />,
    );

    const msg = screen.getByText(/didn’t spot specific project requirements/i);
    expect(msg).toBeTruthy();
    await userEvent.click(within(msg.closest('.notice-well')!).getByRole('button', { name: 'Update request text' }));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it('ENG-12: AiStatus moves focus to <summary> before closing <details> when opening Device check', async () => {
    const onOpenDeviceCheck = vi.fn();
    const readiness: Readiness = {
      local: { state: 'done', progress: null, report: { profile: 'warm', checks: [], totalMs: 1 } },
      cloud: { state: 'done', result: { gateway: false, providers: [], unverified: false } },
      chrome: false,
      refresh: () => undefined,
    };

    const { container } = render(<AiStatus readiness={readiness} onOpenDeviceCheck={onOpenDeviceCheck} />);
    const details = container.querySelector('details')!;
    details.open = true;
    await userEvent.click(screen.getByRole('button', { name: 'Run device check' }));

    expect(onOpenDeviceCheck).toHaveBeenCalledTimes(1);
    expect(details.open).toBe(false);
    expect(document.activeElement).toBe(container.querySelector('summary'));
  });

  it('AI-MERGE-09 & KF-52: excludes conflict/tension/hedge from Also spotted and shows dismissible cloud conflicts', async () => {
    const req = 'Launch must be 10 days after copy arrives. Copy arrives 25 March, launch is 1 April.';
    const base = analyze(req);
    const aiConflictReview = {
      ...base,
      findings: [
        ...base.findings,
        {
          id: 'ai-conflict-1',
          decision: 'deadline' as const,
          kind: 'conflict' as const,
          label: 'unclear' as const,
          value: 'Schedule contradiction',
          reason: 'Ten days after 25 March exceeds 1 April.',
          source: 'ai' as const,
          spans: [{ doc: 'request' as const, start: 0, end: 18, text: 'Launch must be 10 ' }],
        },
        {
          id: 'ai-hedge-1',
          decision: 'features' as const,
          kind: 'hedge' as const,
          label: 'unclear' as const,
          value: 'Maybe forum',
          reason: 'Tentative mention.',
          source: 'ai' as const,
          spans: [{ doc: 'request' as const, start: 0, end: 12, text: 'Launch must ' }],
        },
      ],
    };
    const draft = createDraft(aiConflictReview);

    cloud.on = true;
    cloud.conflicts = [
      {
        quoteA: '10 days after copy arrives.',
        quoteB: 'Copy arrives 25 March, launch is 1 April.',
        decision: 'deadline',
        reason: '10 days after 25 March lands on 4 April, after 1 April.',
        question: 'Can launch move to 4 April?',
        provider: 'Gemini',
      },
    ];

    render(
      <GuidedReview
        cloudAllowed
        view="review"
        review={aiConflictReview}
        draft={draft}
        guide={null}
        reviewSeq={1}
        dispatch={vi.fn()}
        localAi={DONE}
        settled
        onEditRequest={vi.fn()}
      />,
    );

    expect(screen.queryByRole('heading', { name: 'Also spotted' })).toBeNull();
    expect(await screen.findByText(/10 days after 25 March lands on 4 April/)).toBeTruthy();
    expect(screen.getByText(/Suggested by Gemini · check it/)).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: /Dismiss/ }));
    expect(screen.queryByText(/10 days after 25 March lands on 4 April/)).toBeNull();
  });

  it('FE-13: preserves trailing budget approximations and does not rewrite freelancer action verbs', () => {
    expect(fitsClient('Fixed budget is $5,000.', 'Budget is $5,000 or so.', '', 'budget')).toBeNull();
    expect(fitsClient('We need your logo so you can build the site.', 'Need a site.', '', 'assets'))
      .toBe("We need the client's logo so you can build the site.");
  });

  it('ZD-RELOAD-04: persists and restores reviewChecklistIds across session storage reload', () => {
    const review = analyze('Build a website. Login is unclear.');
    const s1 = appReducer(INITIAL_STATE, { type: 'SET_COMPOSER', text: review.request });
    const s2 = appReducer(s1, { type: 'REVIEW_REQUEST' });
    const fId = review.findings.find((f) => f.kind !== 'missing')!.id;
    const s3 = appReducer(s2, { type: 'CLARIFY_REVIEW_ITEM', findingId: fId, text: 'Confirm SSO scope' });
    expect(Object.keys(s3.reviewChecklistIds).length).toBeGreaterThan(0);

    const store = new Map<string, string>();
    const memStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => void store.clear(),
      key: () => null,
      length: 0,
    } as Storage;

    expect(
      saveSession(
        {
          projectId: s3.projectId,
          request: s3.reviewed!.text,
          draft: s3.draft!,
          findingChanges: s3.reviewed!.findingChanges,
          reviewChecklistIds: s3.reviewChecklistIds,
        },
        memStorage,
      ),
    ).toBe(true);

    const loaded = loadSession(memStorage);
    expect(loaded.data?.reviewChecklistIds).toEqual(s3.reviewChecklistIds);

    const restored = appReducer(INITIAL_STATE, { type: 'RESTORE_SESSION', session: loaded.data! });
    expect(restored.reviewChecklistIds).toEqual(s3.reviewChecklistIds);
  });

  it('QA-08 & FE-16: emits valid sanitized manual-* copy fallback IDs and filters dismissed findings by activeFilter', async () => {
    vi.stubGlobal('navigator', {});
    const review = analyze('Build a website. Blog maybe.');
    const draft = createDraft(review);
    const { container, rerender } = render(
      <GuidedReview
        view="review"
        review={review}
        draft={draft}
        guide={null}
        reviewSeq={1}
        dispatch={vi.fn()}
        localAi={DONE}
        settled
        onEditRequest={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: 'Finish review' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Copy as AI prompt' })).toBeNull();

    rerender(
      <GuidedReview
        view="review"
        review={review}
        draft={draft}
        guide={null}
        reviewSeq={1}
        finishedReview
        dispatch={vi.fn()}
        localAi={DONE}
        settled
        onEditRequest={vi.fn()}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Copy as AI prompt' }));
    const manualTextarea = container.querySelector('.copy-btn__manual textarea');
    expect(manualTextarea?.id).toBe('manual-copy-as-ai-prompt');

    const dismissedConfirmedReview = {
      ...review,
      findings: review.findings.map((f) => (f.label === 'confirmed' ? { ...f, dismissed: true } : f)),
    };
    const { container: findingsContainer } = render(
      <Findings
        review={dismissedConfirmedReview}
        activeFilter="missing"
        selectedFindingId={null}
        focusFindingSeq={0}
        focusDecision={null}
        isActiveTab
        onSetFilter={vi.fn()}
        onSelectQuote={vi.fn()}
        onConfirmFinding={vi.fn()}
        onDismissFinding={vi.fn()}
        onUndoFinding={vi.fn()}
        onEditInBrief={vi.fn()}
      />,
    );
    expect(findingsContainer.querySelector('#decision-deliverable')).toBeNull();
  });
});
