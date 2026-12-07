// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyze, createDraft, type Draft } from '../engine';
import { GuidedReview } from './GuidedReview';
import type { LocalAiState } from './useLocalAi';

const cloud = vi.hoisted(() => ({ on: false, suggestions: [] as string[] }));
vi.mock('../ai/cloud', () => ({
  cloudAvailable: () => Promise.resolve(cloud.on),
  fetchAdditions: () => Promise.resolve([]),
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
    render(<GuidedReview view="review" review={review} draft={draft} guide={null} reviewSeq={1} dispatch={dispatch} localAi={DONE} settled onEditRequest={() => undefined} />);
    await new Promise((r) => setTimeout(r, 0)); // cloudAvailable resolves
    const item = screen.getByText(q.text).closest('li')!;
    await userEvent.click(within(item).getByRole('button', { name: /Let AI decide/ }));
    await vi.waitFor(() => expect(dispatch.mock.calls.some(([a]) => a.type === 'DECIDE_QUESTION')).toBe(true));
    const action = dispatch.mock.calls.map(([a]) => a).find((a) => a.type === 'DECIDE_QUESTION');
    expect(action.answer).toBe('Around 40k, as the client said. Confirm the exact ceiling before quoting.');
  });
});
