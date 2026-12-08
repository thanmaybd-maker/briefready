import { describe, expect, it } from 'vitest';
import { briefPlainText } from '../engine';
import { clientMessage, clientOptions, decisionChanges, openQuestions, updatedRequestText } from './changes';
import { decidable } from './decide';
import { appReducer, deriveReview, INITIAL_STATE, type AppState } from './state';

function reviewed(text: string): AppState {
  return appReducer(appReducer(INITIAL_STATE, { type: 'SET_COMPOSER', text }), { type: 'REVIEW_REQUEST' });
}

describe('one source of truth: a decision made anywhere shows up everywhere', () => {
  it('AI picks, a person answer and an editor edit all reach the updated request, the findings, the questions and the brief copy', () => {
    let s = reviewed('Build a modern website quickly');
    const qs = decidable(s.draft!.questions);
    const deadline = qs.find((q) => q.decision === 'deadline')!;
    const pages = qs.find((q) => q.decision === 'pages')!;
    s = appReducer(s, { type: 'DECIDE_MANY', items: [{ id: deadline.id, key: 'deadline', answer: 'Launch within two to three weeks of design approval.', source: 'Gemini' }] });
    s = appReducer(s, { type: 'ANSWER_QUESTION', id: pages.id, key: 'pages', answer: 'Home, Work, Contact.' });
    s = appReducer(s, { type: 'EDIT_FIELD', key: 'budget', value: 'Around ₹30,000, as the client said.' });
    const review = deriveReview(s.reviewed, s.aiEnhanced)!;
    const draft = s.draft!;

    const text = updatedRequestText(draft, review);
    expect(text).toContain('Launch within two to three weeks of design approval.');
    expect(text).toContain('(AI pick, to confirm)');
    expect(text).toContain('Home, Work, Contact.');
    expect(text).toContain('Around ₹30,000');

    const byKey = Object.fromEntries(decisionChanges(draft, review).map((c) => [c.key, c]));
    expect(byKey.deadline!.before.label).toBe('unclear');
    expect(byKey.deadline!.now).toMatchObject({ status: 'ai', by: 'Chosen by Gemini' });
    expect(byKey.pages!.now).toMatchObject({ status: 'you', by: 'Your answer' });
    expect(byKey.budget!.now.status).toBe('you');
    expect(byKey.deliverable!.now.status).toBe('client');

    const open = openQuestions(draft).map((q) => q.id);
    expect(open).not.toContain(deadline.id);
    expect(open).not.toContain(pages.id);
    expect(open.some((id) => draft.questions.find((q) => q.id === id)?.decision === 'budget')).toBe(false);
    expect(clientMessage(draft)).not.toContain(deadline.text);

    const budgetReset = appReducer(s, { type: 'RESET_FIELD', key: 'budget' });
    expect(openQuestions(budgetReset.draft!).some((q) => q.decision === 'budget')).toBe(true);

    const budgetCleared = appReducer(s, { type: 'EDIT_FIELD', key: 'budget', value: '' });
    expect(openQuestions(budgetCleared.draft!).some((q) => q.decision === 'budget')).toBe(true);

    expect(briefPlainText(draft, review)).toContain('Home, Work, Contact.');
  });

  it('undoing a decision puts the question back everywhere', () => {
    let s = reviewed('Build a modern website quickly');
    const deadline = decidable(s.draft!.questions).find((q) => q.decision === 'deadline')!;
    s = appReducer(s, { type: 'DECIDE_MANY', items: [{ id: deadline.id, key: 'deadline', answer: 'Within three weeks.', source: 'Groq' }] });
    s = appReducer(s, { type: 'UNDO_DECISION', key: 'deadline' });
    const review = deriveReview(s.reviewed, s.aiEnhanced)!;
    expect(openQuestions(s.draft!).map((q) => q.id)).toContain(deadline.id);
    expect(decisionChanges(s.draft!, review).find((c) => c.key === 'deadline')!.now.status).toBe('open');
  });
});

describe('client message', () => {
  it('numbers each question with lettered quick replies the client can answer as "1A, 2C"', () => {
    const s = reviewed('Build a modern website quickly');
    const msg = clientMessage(s.draft!);
    expect(msg).toMatch(/Reply with the number and a letter, like “1A, 2C”/);
    expect(msg).toMatch(/^1\. .+\n {3}A\) .+\n {3}B\) .+\n {3}C\) .+$/m);
    const style = openQuestions(s.draft!).find((q) => q.decision === 'assets')!;
    expect(clientOptions(style)[0]).toMatch(/Clean and minimal/);
  });

  it('says so plainly when nothing is left to ask', () => {
    const s = reviewed('Build a modern website quickly');
    const all = decidable(s.draft!.questions);
    const done = appReducer(s, { type: 'DECIDE_MANY', items: all.map((q) => ({ id: q.id, key: q.decision!, answer: `Default for ${q.decision}.`, source: 'Rules' })) });
    expect(openQuestions(done.draft!).filter((q) => all.some((a) => a.id === q.id))).toHaveLength(0);
  });
});
