// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyze, createDraft, type Draft } from '../engine';
import { GuidedReview } from './GuidedReview';
import type { LocalAiState } from './useLocalAi';

vi.mock('../ai/cloud', () => ({
  cloudAvailable: () => Promise.resolve(false),
  fetchAdditions: () => Promise.resolve([]),
  fetchSuggestions: () => Promise.resolve([]),
}));

afterEach(cleanup);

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
    const decided = dispatch.mock.calls.map(([a]) => a).filter((a) => a.type === 'DECIDE_QUESTION');
    expect(decided.length).toBeGreaterThan(0);
    expect(decided.some((a) => a.id === 'q-unassigned-x')).toBe(false);
  });
});
