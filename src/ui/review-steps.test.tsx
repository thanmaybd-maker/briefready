// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { analyze, createDraft } from '../engine';
import { AskPage } from './ReviewSteps';

const BAKERY_REQUEST =
  'Hi, we run a bakery in Pune. Need a website with menu, online cake orders and a contact page. ' +
  'Budget around 40-50k. Launch before Christmas if possible. Maybe a blog too?';

describe('AskPage brief readiness (B1)', () => {
  afterEach(() => {
    cleanup();
  });

  it('never shows 100% brief readiness while client questions remain open after keeping all cards', async () => {
    const user = userEvent.setup();
    const review = analyze(BAKERY_REQUEST);
    const draft = createDraft(review);

    render(<AskPage draft={draft} review={review} dispatch={vi.fn()} />);

    while (screen.queryByRole('button', { name: /Ask the client/i })) {
      await user.click(screen.getByRole('button', { name: /Ask the client/i }));
      await new Promise((r) => setTimeout(r, 260));
    }

    expect(screen.getByRole('heading', { name: 'Ready to send' })).toBeTruthy();
    const ring = screen.getByRole('img', { name: /Brief readiness \d+ percent/i });
    const match = /Brief readiness (\d+) percent/i.exec(ring.getAttribute('aria-label') ?? '');
    expect(match).toBeTruthy();
    expect(Number(match![1])).toBeLessThan(100);
  });

  it('never shows 100% brief readiness after a reply merge when open questions still remain', () => {
    const review = analyze(BAKERY_REQUEST);
    const draft = createDraft(review);

    render(
      <AskPage
        draft={draft}
        review={review}
        dispatch={vi.fn()}
        hasAppliedReplies={true}
        answeredQuestions={[{ id: 'q-deadline', text: 'What exact date should the site go live?', decision: 'deadline' }]}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Ready to send' })).toBeTruthy();
    const ring = screen.getByRole('img', { name: /Brief readiness \d+ percent/i });
    const match = /Brief readiness (\d+) percent/i.exec(ring.getAttribute('aria-label') ?? '');
    expect(match).toBeTruthy();
    expect(Number(match![1])).toBeLessThan(100);
  });

  it('shows 100% brief readiness only when zero open questions remain', () => {
    const review = analyze(BAKERY_REQUEST);
    const draft = createDraft(review);
    const allExcluded = {
      ...draft,
      questions: draft.questions.map((q) => ({ ...q, included: false })),
    };

    render(<AskPage draft={allExcluded} review={review} dispatch={vi.fn()} />);

    expect(screen.getByRole('heading', { name: 'Ready to send' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Brief readiness 100 percent' })).toBeTruthy();
  });
});
