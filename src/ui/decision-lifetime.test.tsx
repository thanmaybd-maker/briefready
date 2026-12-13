// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyze, createDraft } from '../engine';
import { GuidedReview } from './GuidedReview';
import { decideOpenPoints } from './decide';

const batch = vi.hoisted(() => vi.fn());
vi.mock('../ai/cloud', () => ({
  cloudAvailable: async () => true,
  fetchAdditions: async () => [],
  fetchSuggestions: async () => [],
  fetchDecisions: batch,
  DecideUnsupported: class extends Error {},
}));
afterEach(() => { cleanup(); batch.mockReset(); });

function setup() {
  const review = analyze('Create a modern site for a violin shop.');
  const draft = createDraft(review);
  const dispatch = vi.fn();
  const q = draft.questions.find(x => x.included)!;
  let finish!: () => void;
  const result = new Promise(resolve => {
    finish = () => resolve({ answers: [{ id: q.id, answer: 'Use a simple layout.' }], provider: 'Gemini' });
  });
  batch.mockReturnValue(result);
  const props = { cloudAllowed: true, review, draft, dispatch, guide: null, reviewSeq: 1, localAi: { phase: 'done' as const, progress: null, settledFor: null }, settled: true, onEditRequest: vi.fn() };
  return { props, q, finish: () => act(async () => { finish(); await result; }) };
}

describe('AI decisions belong to the question and draft that requested them', () => {
  it.each(['single', 'all'])('discards a pending %s decision after the draft is edited', async mode => {
    const { props, finish } = setup();
    const page = render(<GuidedReview {...props} view="review" />);
    const button = mode === 'all' ? screen.getByRole('button', { name: 'Let AI decide all' }) : screen.getAllByRole('button', { name: /^Let AI decide/ }).find(button => button.textContent !== 'Let AI decide all')!;
    fireEvent.click(button);
    await vi.waitFor(() => expect(batch).toHaveBeenCalled());
    page.rerender(<GuidedReview {...props} draft={{ ...props.draft, questions: [] }} view="review" />);
    await finish();
    expect(props.dispatch.mock.calls.map(([a]) => a.type)).not.toContain(mode === 'all' ? 'DECIDE_MANY' : 'DECIDE_QUESTION');
    expect(batch.mock.calls[0]![1].aborted).toBe(true);
  });

  it('never overwrites an answer typed after the guide button was pressed', async () => {
    const { props, q, finish } = setup();
    const guide = { order: [q.id], index: 0, answers: {}, targets: {}, saved: {}, skipped: {} };
    const page = render(<GuidedReview {...props} view="guide" guide={guide} />);
    fireEvent.click(screen.getByRole('button', { name: 'Let AI decide' }));
    await vi.waitFor(() => expect(batch).toHaveBeenCalled());
    page.rerender(<GuidedReview {...props} view="guide" guide={{ ...guide, answers: { [q.id]: 'Keep our current design' } }} />);
    await finish();
    expect(props.dispatch).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Let AI decide' }).hasAttribute('disabled')).toBe(false);
  });

  it('discards pending cloud decisions when permission is withdrawn', async () => {
    const { props, finish } = setup();
    const page = render(<GuidedReview {...props} view="review" />);
    fireEvent.click(screen.getByRole('button', { name: 'Let AI decide all' }));
    await vi.waitFor(() => expect(batch).toHaveBeenCalled());
    page.rerender(<GuidedReview {...props} cloudAllowed={false} view="review" />);
    await finish();
    expect(batch.mock.calls[0]![1].aborted).toBe(true);
    expect(props.dispatch).not.toHaveBeenCalled();
  });

  it('returns no answers or rule fallback after cancellation', async () => {
    const { props, q } = setup();
    const controller = new AbortController();
    const answers = await decideOpenPoints(props.review, [q], {
      cloud: true, signal: controller.signal, batch: async () => {
        controller.abort();
        return { provider: 'Gemini', answers: [{ id: q.id, answer: 'Use a simple layout.' }] };
      },
    });
    expect(answers).toEqual([]);
  });

  it('rejects a fallback suggestion which contradicts a later edit to Not included', async () => {
    const { props, q } = setup();
    const excluded = props.draft.fields.find(f => f.key === 'exclusions')!;
    excluded.edited = true;
    excluded.value = 'Blog';
    const [answer] = await decideOpenPoints(props.review, [{ ...q, decision: 'features' }], {
      draft: props.draft, cloud: false, local: async () => null,
      browser: async () => [{ id: q.id, answer: 'Add a blog for product news.' }],
    });
    expect(answer?.answer.toLowerCase()).not.toContain('blog');
    expect(answer?.source).toBe('Rules');
  });
});
