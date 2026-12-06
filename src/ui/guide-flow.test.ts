import { describe, expect, it } from 'vitest';
import { briefMarkdown, briefPlainText } from '../engine/export';
import { appReducer, deriveReview, INITIAL_STATE, type AppState } from './state';

function reviewed(text: string): AppState {
  const s = appReducer(INITIAL_STATE, { type: 'SET_COMPOSER', text });
  return appReducer(s, { type: 'REVIEW_REQUEST' });
}

const currentId = (s: AppState) => s.guide!.order[s.guide!.index]!;

describe('guided review flow', () => {
  it('opens the brief after every review, and stays there when no questions are open', () => {
    expect(reviewed('Build a website for the Pine Quay print archive.').view).toBe('review');
    const s = reviewed('Build a website for the Pine Quay print archive.');
    const cleared = { ...s, draft: { ...s.draft!, questions: s.draft!.questions.map((q) => ({ ...q, included: false })) } };
    expect(appReducer(cleared, { type: 'OPEN_GUIDE' }).view).toBe('review');
  });

  it('walks one question at a time: save writes the field, skip keeps the question and drops the typed text', () => {
    let s = appReducer(reviewed('Build a website for the Pine Quay print archive.'), { type: 'OPEN_GUIDE' });
    expect(s.view).toBe('guide');
    const first = currentId(s);
    const firstKey = s.guide!.targets[first]!;
    s = appReducer(s, { type: 'GUIDE_ANSWER', id: first, text: '  Deliver by 16 April 2027  ' });
    s = appReducer(s, { type: 'GUIDE_SAVE', id: first });
    const field = s.draft!.fields.find((f) => f.key === firstKey)!;
    expect(field.value).toBe('Deliver by 16 April 2027');
    expect(field.answeredInReview).toBe(true);
    expect(s.draft!.questions.find((q) => q.id === first)!.included).toBe(false);

    const second = currentId(s);
    expect(second).not.toBe(first);
    s = appReducer(s, { type: 'GUIDE_ANSWER', id: second, text: 'NOT SAVED' });
    s = appReducer(s, { type: 'GUIDE_SKIP', id: second });
    expect(s.guide!.answers[second]).toBeUndefined();
    expect(s.draft!.questions.find((q) => q.id === second)!.included).toBe(true);
    expect(JSON.stringify(s.draft)).not.toContain('NOT SAVED');
  });

  it('refuses an empty save and a save for a question that is not on screen', () => {
    const s = appReducer(reviewed('Build a website.'), { type: 'OPEN_GUIDE' });
    const id = currentId(s);
    expect(appReducer(s, { type: 'GUIDE_SAVE', id })).toBe(s);
    const other = s.guide!.order[1]!;
    const typed = appReducer(s, { type: 'GUIDE_ANSWER', id: other, text: 'x' });
    expect(appReducer(typed, { type: 'GUIDE_SAVE', id: other })).toBe(typed);
  });

  it('saves under the field the user picked, and Back from the first question returns to the summary', () => {
    let s = appReducer(reviewed('Build a website.'), { type: 'OPEN_GUIDE' });
    const id = currentId(s);
    s = appReducer(s, { type: 'GUIDE_TARGET', id, key: 'features' });
    s = appReducer(s, { type: 'GUIDE_ANSWER', id, text: 'Create a 3.js animation of a rotating print block.' });
    s = appReducer(s, { type: 'GUIDE_SAVE', id });
    expect(s.draft!.fields.find((f) => f.key === 'features')!.value).toBe('Create a 3.js animation of a rotating print block.');
    // Filed under another field, so the original question stays on the client list.
    const asked = s.draft!.questions.find((q) => q.id === id)!;
    expect(asked.decision).not.toBe('features');
    expect(asked.included).toBe(true);
    s = appReducer(s, { type: 'GUIDE_BACK' });
    expect(currentId(s)).toBe(id);
    expect(appReducer(s, { type: 'GUIDE_BACK' }).view).toBe('review');
  });

  it('returns to the brief tab when the editor opens from the guided review', () => {
    let s = reviewed('Build a website.');
    s = appReducer(appReducer(s, { type: 'OPEN_EDITOR' }), { type: 'SET_TAB', tab: 'questions' });
    s = appReducer(appReducer(s, { type: 'SHOW_SUMMARY' }), { type: 'OPEN_EDITOR' });
    expect(s.activeTab).toBe('brief');
  });

  it('returns to the brief once every question is answered or skipped', () => {
    let s = appReducer(reviewed('Build a website.'), { type: 'OPEN_GUIDE' });
    const total = s.guide!.order.length;
    for (let i = 0; i < total; i++) s = appReducer(s, { type: 'GUIDE_SKIP', id: currentId(s) });
    expect(s.view).toBe('review');
  });

  it('opens the guide at the question picked on the brief page', () => {
    const s = reviewed('Build a website.');
    const third = s.draft!.questions.filter((q) => q.included)[2]!.id;
    const g = appReducer(s, { type: 'OPEN_GUIDE', at: third });
    expect(currentId(g)).toBe(third);
  });

  it('"Let AI decide" saves the answer, marks it as the AI\'s choice, and Undo brings the question back', () => {
    let s = reviewed('Build a website.');
    const q = s.draft!.questions.find((x) => x.decision === 'deadline' && x.included)!;
    s = appReducer(s, { type: 'DECIDE_QUESTION', id: q.id, key: 'deadline', answer: 'No fixed date yet: agree one once the design is approved' });
    const f = s.draft!.fields.find((x) => x.key === 'deadline')!;
    expect(f).toMatchObject({ value: 'No fixed date yet: agree one once the design is approved', decidedByAi: true, answeredQuestionId: q.id });
    expect(s.draft!.questions.find((x) => x.id === q.id)!.included).toBe(false);
    const review = deriveReview(s.reviewed)!;
    expect(briefPlainText(s.draft!, review)).toContain('(chosen by AI, check it)');
    s = appReducer(s, { type: 'UNDO_DECISION', key: 'deadline' });
    expect(s.draft!.fields.find((x) => x.key === 'deadline')!.value).toBeNull();
    expect(s.draft!.questions.find((x) => x.id === q.id)!.included).toBe(true);
  });

  it('"Let AI decide" with an empty answer changes nothing', () => {
    const s = reviewed('Build a website.');
    const q = s.draft!.questions[0]!;
    expect(appReducer(s, { type: 'DECIDE_QUESTION', id: q.id, key: 'deadline', answer: '  ' })).toBe(s);
  });

  it('marks answers from the guided review in both export formats', () => {
    let s = appReducer(reviewed('Build a website.'), { type: 'OPEN_GUIDE' });
    const id = currentId(s);
    s = appReducer(s, { type: 'GUIDE_TARGET', id, key: 'deadline' });
    s = appReducer(s, { type: 'GUIDE_ANSWER', id, text: 'Launch on 1 May 2027' });
    s = appReducer(s, { type: 'GUIDE_SAVE', id });
    const review = deriveReview(s.reviewed)!;
    expect(briefMarkdown(s.draft!, review)).toContain('Launch on 1 May 2027 _(added during review)_');
    expect(briefPlainText(s.draft!, review)).toContain('Launch on 1 May 2027 (added during review)');
  });
});
