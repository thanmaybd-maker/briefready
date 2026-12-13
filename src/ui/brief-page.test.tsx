// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useReducer } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyze, createDraft, questionsMessage, type Draft } from '../engine';
import type { CloudAddition } from '../ai/cloud';
import { loadSession, saveSession } from '../utils/storage';
import { clientMessage, updatedRequestText } from './changes';
import { GuidedReview } from './GuidedReview';
import { FindingItem } from './FindingItem';
import { appReducer, deriveReview, INITIAL_STATE } from './state';
import type { LocalAiState } from './useLocalAi';

const cloud = vi.hoisted(() => ({ on: false, suggestions: [] as string[], additions: [] as CloudAddition[] }));
vi.mock('../ai/cloud', () => ({
  cloudAvailable: () => Promise.resolve(cloud.on),
  fetchAdditions: () => Promise.resolve(cloud.additions),
  fetchSuggestions: () => Promise.resolve(cloud.suggestions),
  // The batch call answers every point with the same mocked suggestion.
  fetchDecisions: (input: { questions: { id: string }[] }) =>
    Promise.resolve({ provider: 'Gemini', answers: input.questions.map((q) => ({ id: q.id, answer: cloud.suggestions[0] ?? '' })) }),
  DecideUnsupported: class extends Error {},
}));

afterEach(() => {
  cleanup();
  cloud.on = false;
  cloud.suggestions = [];
  cloud.additions = [];
});

const DONE: LocalAiState = { phase: 'done', progress: null, settledFor: null };
const REQUEST = 'Build a website. Make the hero vase rotate as I scroll. Launch by 12 March.';

function withClarification(): { draft: Draft; review: ReturnType<typeof analyze> } {
  const review = analyze(REQUEST);
  const draft = createDraft(review);
  draft.questions = [
    ...draft.questions,
    { id: 'q-unassigned-x', decision: 'deadline', tier: 'P0', text: 'You wrote "like their intro". Which part of the project does this apply to?', original: '', included: true, edited: false, added: false },
  ];
  return { draft, review };
}

describe('a clause no field could take', () => {
  it('shows as "To clarify", offers only Answer, and "Let AI decide all" leaves it for the person', async () => {
    const { draft, review } = withClarification();
    const dispatch = vi.fn();
    render(<GuidedReview view="review" review={review} draft={draft} guide={null} reviewSeq={1} dispatch={dispatch} localAi={DONE} settled onEditRequest={() => undefined} />);
    const item = screen.getByText(/like their intro/).closest('li')!;
    expect(item.querySelector('.open-item__field')?.textContent).toBe('To clarify');
    expect(within(item).queryByRole('button', { name: /Let AI decide/ })).toBeNull();
    expect(within(item).getByRole('button', { name: /Answer/ })).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Let AI decide all' }));
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Let AI decide all' }).hasAttribute('disabled')).toBe(false));
    // Every answer lands in one DECIDE_MANY; the clarification is never among them.
    const decided = dispatch.mock.calls.map(([a]) => a).filter((a) => a.type === 'DECIDE_MANY').flatMap((a) => a.items as { id: string }[]);
    expect(decided.length).toBeGreaterThan(0);
    expect(decided.some((a) => a.id === 'q-unassigned-x')).toBe(false);
  });
});

describe('"Let AI decide" with Gemini on', () => {
  it('skips a Gemini pick that turns "around 40k" into a fixed maximum, and keeps the client\'s figure', async () => {
    cloud.on = true;
    cloud.suggestions = ['The maximum budget is ₹40,000.'];
    const review = analyze('Build a website for my pottery studio. Budget around 40k.');
    const draft = createDraft(review);
    const q = draft.questions.find((x) => x.decision === 'budget')!;
    const dispatch = vi.fn();
    render(<GuidedReview cloudAllowed view="review" review={review} draft={draft} guide={null} reviewSeq={1} dispatch={dispatch} localAi={DONE} settled onEditRequest={() => undefined} />);
    await new Promise((r) => setTimeout(r, 0)); // cloudAvailable resolves
    const item = screen.getByText(q.text).closest('li')!;
    await userEvent.click(within(item).getByRole('button', { name: /Let AI decide/ }));
    await vi.waitFor(() => expect(dispatch.mock.calls.some(([a]) => a.type === 'DECIDE_QUESTION')).toBe(true));
    const action = dispatch.mock.calls.map(([a]) => a).find((a) => a.type === 'DECIDE_QUESTION');
    expect(action.answer).toBe('Around 40k, as the client said. Confirm the exact ceiling before quoting.');
  });
});

describe('cloud Add provenance', () => {
  it('saves an added cloud item with its AI provider tag, survives a reload, and lists it under assumptions in client messages', async () => {
    const request = 'Please build a website for the Pine Quay print archive. Launch by 12 March.';
    cloud.on = true;
    cloud.additions = [
      { quote: 'the Pine Quay print archive', decision: 'features', item: 'Browsable print archive', provider: 'Groq' } as CloudAddition,
    ];
    let latest = appReducer(appReducer(INITIAL_STATE, { type: 'SET_COMPOSER', text: request }), { type: 'REVIEW_REQUEST' });

    function Harness() {
      const [state, dispatch] = useReducer(appReducer, latest);
      latest = state;
      const review = deriveReview(state.reviewed, state.aiEnhanced)!;
      return (
        <GuidedReview
          cloudAllowed
          view="review"
          review={review}
          draft={state.draft!}
          guide={state.guide}
          reviewSeq={state.reviewSeq}
          dispatch={dispatch}
          localAi={DONE}
          settled
          onEditRequest={() => undefined}
        />
      );
    }

    render(<Harness />);
    const addBtn = await screen.findByRole('button', { name: /Add\s*Browsable print archive/ });
    await userEvent.click(addBtn);

    const row = screen.getByText('Core features', { selector: 'dt' }).closest('.bp-row')!;
    expect(row.textContent).toContain('Browsable print archive');
    expect(row.textContent).toContain('Chosen by Groq · check it');
    expect(row.textContent).not.toContain('Edited');

    const field = latest.draft!.fields.find((f) => f.key === 'features')!;
    expect(field.decidedByAi).toBe(true);
    expect(field.decidedBy).toBe('Groq');

    const review = deriveReview(latest.reviewed, latest.aiEnhanced)!;
    expect(updatedRequestText(latest.draft!, review)).toContain('(AI pick, to confirm)');

    const qMsg = questionsMessage(latest.draft!);
    expect(qMsg).toContain('I have assumed the following. Tell me if any of it is wrong:');
    expect(qMsg).toContain('- Core features: Browsable print archive');

    const cMsg = clientMessage(latest.draft!);
    expect(cMsg).toContain('I have assumed the following. Tell me if any of it is wrong:');
    expect(cMsg).toContain('- Core features: Browsable print archive');

    // Simulate a full sessionStorage reload (including a rebase triggered by an orphaned ai-* findingChange).
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, v); },
      removeItem: (k: string) => { mem.delete(k); },
      clear: () => { mem.clear(); },
      key: (i: number) => [...mem.keys()][i] ?? null,
      get length() { return mem.size; },
    } as Storage;

    expect(saveSession({
      request: latest.reviewed!.text,
      draft: latest.draft!,
      findingChanges: [{ id: 'ai-qa-budget-1', userConfirmed: true }],
      view: 'review',
    }, storage)).toBe(true);

    const loaded = loadSession(storage);
    expect(loaded.ok).toBe(true);
    expect(loaded.data).not.toBeNull();
    const restored = appReducer(INITIAL_STATE, { type: 'RESTORE_SESSION', session: loaded.data! });
    const restoredField = restored.draft!.fields.find((f) => f.key === 'features')!;
    expect(restoredField.value).toContain('Browsable print archive');
    expect(restoredField.decidedByAi).toBe(true);
    expect(restoredField.decidedBy).toBe('Groq');
    expect(questionsMessage(restored.draft!)).toContain('I have assumed the following.');
    expect(questionsMessage(restored.draft!)).toContain('- Core features: Browsable print archive');
    expect(clientMessage(restored.draft!)).toContain('I have assumed the following.');
    expect(clientMessage(restored.draft!)).toContain('- Core features: Browsable print archive');
  });
});

describe('Optional B11 — Implied conflict visibility on BriefPage and Findings', () => {
  it('surfaces implied conflicts with both quotes and Answer action on BriefPage, and stays quiet on clean requests', async () => {
    const user = userEvent.setup();
    const conflictReq =
      'Build an online store where customers can see their past orders. Nobody should have to create an account or log in.';
    const review = analyze(conflictReq);
    const draft = createDraft(review);
    const dispatch = vi.fn();

    render(
      <GuidedReview
        view="review"
        review={review}
        draft={draft}
        guide={null}
        reviewSeq={1}
        dispatch={dispatch}
        localAi={DONE}
        settled
        onEditRequest={() => undefined}
      />,
    );

    const conflictsHeading = screen.getByRole('heading', { name: 'Conflicts to resolve' });
    const block = conflictsHeading.closest('section')!;
    expect(within(block).getByText('Implied conflict')).toBeTruthy();
    expect(within(block).getByText(/see their past orders/i)).toBeTruthy();
    expect(within(block).getByText(/create an account/i)).toBeTruthy();

    await user.click(within(block).getByRole('button', { name: /^Answer/i }));
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'OPEN_GUIDE' }));

    cleanup();
    const cleanReview = analyze('Build a website with a contact form.');
    const cleanDraft = createDraft(cleanReview);
    render(
      <GuidedReview
        view="review"
        review={cleanReview}
        draft={cleanDraft}
        guide={null}
        reviewSeq={2}
        dispatch={vi.fn()}
        localAi={DONE}
        settled
        onEditRequest={() => undefined}
      />,
    );
    expect(screen.queryByRole('heading', { name: 'Conflicts to resolve' })).toBeNull();
  });

  it('renders Implied conflict and Check section tags in FindingItem', () => {
    const tensionFinding = {
      id: 'features-tension-1',
      decision: 'features' as const,
      kind: 'tension' as const,
      label: 'unclear' as const,
      value: 'Personal data without accounts',
      spans: [
        { doc: 'request' as const, start: 0, end: 11, text: 'past orders' },
        { doc: 'request' as const, start: 15, end: 23, text: 'no login' },
      ],
      reason: 'Needs customer accounts, but login is ruled out.',
      source: 'rules' as const,
    };
    const tentativeAiFinding = {
      id: 'ai-tentative-1',
      decision: 'hosting' as const,
      kind: 'item' as const,
      label: 'unclear' as const,
      value: 'Filed under Hosting and domain — check',
      spans: [{ doc: 'request' as const, start: 0, end: 14, text: 'annual renewal' }],
      reason: 'Close call by on-device AI.',
      source: 'ai' as const,
      tentativeFiling: true,
    };

    render(
      <ul>
        <FindingItem
          finding={tensionFinding}
          isSelected={false}
          onSelectQuote={vi.fn()}
          onConfirmFinding={vi.fn()}
          onDismissFinding={vi.fn()}
          onUndoFinding={vi.fn()}
          onEditInBrief={vi.fn()}
        />
        <FindingItem
          finding={tentativeAiFinding}
          isSelected={false}
          onSelectQuote={vi.fn()}
          onConfirmFinding={vi.fn()}
          onDismissFinding={vi.fn()}
          onUndoFinding={vi.fn()}
          onEditInBrief={vi.fn()}
        />
      </ul>,
    );

    expect(screen.getByText('Implied conflict')).toBeTruthy();
    expect(screen.getByText('Check section')).toBeTruthy();
  });
});
