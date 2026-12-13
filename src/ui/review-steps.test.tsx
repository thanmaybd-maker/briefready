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
  }, 15_000);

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
  }, 15_000);

  it('drops excluded questions without inflating brief readiness to 100%, and reaches 100% only when all 12 launch decisions are settled', () => {
    const review = analyze(BAKERY_REQUEST);
    const draft = createDraft(review);
    const allExcluded = {
      ...draft,
      questions: draft.questions.map((q) => ({ ...q, included: false })),
    };

    const { rerender } = render(<AskPage draft={allExcluded} review={review} dispatch={vi.fn()} />);

    expect(screen.getByRole('heading', { name: 'Ready to send' })).toBeTruthy();
    const ring = screen.getByRole('img', { name: /Brief readiness \d+ percent/i });
    const match = /Brief readiness (\d+) percent/i.exec(ring.getAttribute('aria-label') ?? '');
    expect(match).toBeTruthy();
    expect(Number(match![1])).toBeLessThan(100);
    expect(screen.queryByRole('button', { name: /Review \d+ remaining questions?/i })).toBeNull();

    const allSettled = {
      ...allExcluded,
      fields: allExcluded.fields.map((f) => ({
        ...f,
        value: f.value?.trim() ? f.value : `Settled ${f.title}`,
        answeredInReview: true,
        decidedByAi: false,
      })),
    };
    rerender(<AskPage draft={allSettled} review={review} dispatch={vi.fn()} />);
    expect(screen.getByRole('img', { name: 'Brief readiness 100 percent' })).toBeTruthy();
  });

  it('offers a button back to remaining question cards after a reply merge when open questions remain (B2)', async () => {
    const user = userEvent.setup();
    const review = analyze(BAKERY_REQUEST);
    const baseDraft = createDraft(review);
    const openCount = baseDraft.questions.filter((q) => q.included && q.text.trim()).length;

    render(
      <AskPage
        draft={baseDraft}
        review={review}
        dispatch={vi.fn()}
        hasAppliedReplies={true}
        answeredQuestions={[{ id: 'q-answered-extra', text: 'What is the domain?', decision: 'hosting' }]}
      />,
    );

    const backBtn = screen.getByRole('button', {
      name: new RegExp(`Review ${openCount} remaining ${openCount === 1 ? 'question' : 'questions'}`, 'i'),
    });
    await user.click(backBtn);

    expect(screen.getByRole('heading', { name: 'Client questions' })).toBeTruthy();
    expect(screen.getByText(`Question 1 of ${openCount}`)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Ask the client/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /I know this/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Drop it/i })).toBeTruthy();
  });
});
