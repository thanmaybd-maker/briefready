import { describe, expect, it } from 'vitest';
import { analyze, briefPrompt, createDraft, rebaseDraft, saveReviewAnswer, topUpQuestions, MAX_QUESTIONS } from '../engine';
import { fitsClient, localSuggestions } from './guide';
import { appReducer, INITIAL_STATE, type AppState } from './state';

// The live request behind the 7 Dec screenshots: 7 client questions, but more than 7 points open.
const POTTERY = 'Hi! We run a small pottery studio in Mysuru. We want a website with a workshop booking calendar and a gallery. Make the hero vase rotate as I scroll, like their Three.js intro. I have photos but no 3D model. Price list in rupees please. No online shop for now. Budget around 40k. Launch by 12 March.';

function reviewed(text: string): AppState {
  return appReducer(appReducer(INITIAL_STATE, { type: 'SET_COMPOSER', text }), { type: 'REVIEW_REQUEST' });
}

const openQuestions = (s: AppState) => s.draft!.questions.filter((q) => q.included && q.text.trim());
const emptyFields = (s: AppState) => s.draft!.fields.filter((f) => !f.value?.trim()).map((f) => f.key);

describe('open points up to MAX_QUESTIONS (30) and overflow reserve', () => {
  it('shows all open points up front up to MAX_QUESTIONS without hiding them in reserve', () => {
    const r = analyze(POTTERY);
    expect(r.questions.length).toBeGreaterThan(7);
    expect(r.questions.length).toBeLessThanOrEqual(MAX_QUESTIONS);
    expect(r.laterQuestions ?? []).toHaveLength(0);
    const ids = new Set(r.questions.map((q) => q.id));
    expect(ids.size).toBe(r.questions.length);
    expect(createDraft(r).reserve ?? []).toEqual([]);
  });

  it('moves a waiting overflow point into the list when reserve exists and room opens up', () => {
    let s = reviewed(POTTERY);
    const last = openQuestions(s).at(-1)!;
    // Simulate overflow reserve (e.g. > MAX_QUESTIONS open items) by moving one question into reserve.
    s = {
      ...s,
      draft: {
        ...s.draft!,
        questions: s.draft!.questions.filter((q) => q.id !== last.id),
        reserve: [last],
      },
    };
    const beforeCount = openQuestions(s).length;
    const first = openQuestions(s)[0]!;
    s = appReducer(s, { type: 'DECIDE_QUESTION', id: first.id, key: first.decision!, answer: 'Settled for the test' });
    expect(openQuestions(s)).toHaveLength(beforeCount);
    expect(openQuestions(s).some((q) => q.id === last.id)).toBe(true);
  });

  it('deciding every point leaves no empty field behind a missing question', () => {
    let s = reviewed(POTTERY);
    for (let guard = 0; guard < 20 && openQuestions(s).length; guard += 1) {
      const q = openQuestions(s)[0]!;
      s = appReducer(s, { type: 'DECIDE_QUESTION', id: q.id, key: q.decision!, answer: `Answer for ${q.decision}` });
    }
    expect(openQuestions(s)).toHaveLength(0);
    expect(emptyFields(s)).toEqual([]);
  });

  it('never asks about a field that is already filled', () => {
    const r = analyze(POTTERY);
    let d = createDraft(r);
    const waiting = d.questions.at(-1)!;
    d = {
      ...d,
      questions: d.questions.slice(0, -1),
      reserve: [waiting],
    };
    d = { ...d, fields: d.fields.map((f) => (f.key === waiting.decision ? { ...f, value: 'Already known' } : f)) };
    d = { ...d, questions: d.questions.map((q, i) => (i === 0 ? { ...q, included: false } : q)) };
    expect(topUpQuestions(d).questions.some((q) => q.id === waiting.id)).toBe(false);
  });

  it('a re-check keeps a moved-up question and the "Chosen by AI" source of an answer', () => {
    const r = analyze(POTTERY);
    const full = createDraft(r);
    const waiting = full.questions.at(-1)!;
    const seeded = { ...full, questions: full.questions.slice(0, -1), reserve: [waiting] };
    const q = seeded.questions[0]!;
    const d = saveReviewAnswer(seeded, q.decision!, 'Picked by AI', q.id, 'ai');
    const moved = d.questions.find((x) => x.id === waiting.id)!;
    expect(moved).toBeDefined();
    const again = rebaseDraft(d, analyze(POTTERY));
    expect(again.fields.find((f) => f.key === q.decision)).toMatchObject({ value: 'Picked by AI', decidedByAi: true, answeredInReview: true, answeredQuestionId: q.id });
    expect(again.questions.find((x) => x.id === moved.id)?.included).toBe(true);
    expect(again.questions.find((x) => x.id === q.id)?.included).toBe(false);
  });
});

describe('the AI prompt lists open points, not field names', () => {
  it('names the waiting points as questions and never says "Do not build: Nothing is ruled out yet"', () => {
    const r = analyze('Build a website for my bakery.');
    let d = createDraft(r);
    d = { ...d, fields: d.fields.map((f) => (f.key === 'exclusions' ? { ...f, value: 'Nothing is ruled out yet' } : f)) };
    const prompt = briefPrompt(d, r);
    expect(prompt).not.toMatch(/Do not build: Nothing/);
    for (const w of (d.reserve ?? []).filter((q) => q.decision !== 'exclusions')) expect(prompt).toContain(w.text);
  });
});

describe('"Let AI decide" keeps a figure the client gave', () => {
  it('a hedged budget keeps the client\'s amount', () => {
    const r = analyze(POTTERY);
    const q = r.questions.find((x) => x.decision === 'budget')!;
    expect(q.text).toMatch(/around 40k/);
    const [first] = localSuggestions('budget', POTTERY, q.text);
    expect(first).toBe('Around 40k, as the client said. Confirm the exact ceiling before quoting.');
  });

  it('without a figure it offers the usual choices', () => {
    expect(localSuggestions('budget', 'Build a website.', 'What budget have you set for this project?')[0]).toBe('A fixed budget of [amount]');
    expect(localSuggestions('budget', 'Build a website.', 'You wrote "flexible". What budget range have you set?')[0]).toBe('A fixed budget of [amount]');
  });
});

describe('a guided answer adds to what the client confirmed', () => {
  it('"Client has photos" stays when the 3D model question is answered, and the default respects "no 3D model"', () => {
    let s = reviewed(POTTERY);
    const before = s.draft!.fields.find((f) => f.key === 'assets')!;
    expect(before.value).toMatch(/photos/i);
    const q = openQuestions(s).find((x) => x.decision === 'assets')!;
    const pick = localSuggestions('assets', POTTERY, q.text)[0]!;
    expect(pick).not.toMatch(/client will supply/i);
    s = appReducer(s, { type: 'DECIDE_QUESTION', id: q.id, key: 'assets', answer: pick });
    const after = s.draft!.fields.find((f) => f.key === 'assets')!;
    expect(after.value).toBe(`${before.value}; ${pick}`);
    expect(after).toMatchObject({ reviewAnswer: pick, decidedByAi: true });
    s = appReducer(s, { type: 'UNDO_DECISION', key: 'assets' });
    expect(s.draft!.fields.find((f) => f.key === 'assets')!.value).toBe(before.value);
  });

  it('an animation answer routed to Core features keeps every confirmed feature', () => {
    let s = appReducer(reviewed(POTTERY), { type: 'OPEN_GUIDE' });
    const features = s.draft!.fields.find((f) => f.key === 'features')!.value!;
    const id = s.guide!.order[0]!;
    s = appReducer(s, { type: 'GUIDE_TARGET', id, key: 'features' });
    s = appReducer(s, { type: 'GUIDE_ANSWER', id, text: 'Create a 3.js animation of the vase' });
    s = appReducer(s, { type: 'GUIDE_SAVE', id });
    expect(s.draft!.fields.find((f) => f.key === 'features')!.value).toBe(`${features}; Create a 3.js animation of the vase`);
  });

  it('answering again replaces the earlier answer, not the confirmed facts', () => {
    const r = analyze(POTTERY);
    const q = r.questions.find((x) => x.decision === 'assets')!;
    let d = saveReviewAnswer(createDraft(r), 'assets', 'First answer', q.id);
    d = saveReviewAnswer(d, 'assets', 'Second answer', q.id);
    const f = d.fields.find((x) => x.key === 'assets')!;
    expect(f.value).toBe(`${f.original}; Second answer`);
  });

  it('typing over an AI choice makes it the person\'s edit; clearing it brings the question back', () => {
    let s = reviewed(POTTERY);
    const q = openQuestions(s).find((x) => x.decision === 'budget')!;
    s = appReducer(s, { type: 'DECIDE_QUESTION', id: q.id, key: 'budget', answer: 'Around 40k' });
    s = appReducer(s, { type: 'EDIT_FIELD', key: 'budget', value: '45,000 rupees, fixed' });
    const f = s.draft!.fields.find((x) => x.key === 'budget')!;
    expect(f.value).toBe('45,000 rupees, fixed');
    expect(f.decidedByAi).toBeUndefined();
    expect(f.answeredInReview).toBeUndefined();
    s = appReducer(s, { type: 'DECIDE_QUESTION', id: q.id, key: 'budget', answer: 'Around 40k' });
    s = appReducer(s, { type: 'EDIT_FIELD', key: 'budget', value: '' });
    expect(s.draft!.questions.find((x) => x.id === q.id)!.included).toBe(true);
  });
});

describe('AI picks are checked against the client\'s own words (live Gemini outputs, 7 Dec)', () => {
  const ex = 'Online store online shop';
  it('rejects a shop plugin when an online shop is ruled out', () => {
    expect(fitsClient('WordPress with WooCommerce bookings and a custom Three.js integration for the hero vase.', POTTERY, ex, 'platform')).toBeNull();
    expect(fitsClient('WordPress with a booking plugin and a custom Three.js hero.', POTTERY, ex, 'platform')).not.toBeNull();
  });

  it('rejects "maximum ₹40,000" for "around 40k", keeps a hedged figure', () => {
    expect(fitsClient('The maximum budget is ₹40,000.', POTTERY, ex, 'budget')).toBeNull();
    expect(fitsClient('Around ₹40,000, to be confirmed.', POTTERY, ex, 'budget')).toBe('Around ₹40,000, to be confirmed.');
    expect(fitsClient('About ₹55,000.', POTTERY, ex, 'budget')).toBeNull();
  });

  it('rejects a date the client never gave, keeps one they did', () => {
    expect(fitsClient('The client will provide all page text by 28 February.', POTTERY, ex, 'content')).toBeNull();
    expect(fitsClient('Everything is ready before the 12 March launch.', POTTERY, ex, 'content')).not.toBeNull();
  });

  it('rejects integrations the client never named', () => {
    expect(fitsClient('Integrate WhatsApp for booking inquiries and Google Maps for studio location.', POTTERY, ex, 'integrations')).toBeNull();
    expect(fitsClient('Add a WhatsApp button.', 'A website with a WhatsApp button.', '', 'integrations')).toBe('Add a WhatsApp button.');
  });

  it('writes about the client, not to them', () => {
    expect(fitsClient('Work from your provided photos without adding a 3D model.', POTTERY, ex, 'assets')).toBe("Work from the client's provided photos without adding a 3D model.");
  });

  it('keeps counts and years that are not money', () => {
    expect(fitsClient('Two rounds of changes, then sign-off in 2027.', POTTERY, ex, 'acceptance')).not.toBeNull();
    expect(fitsClient('Home, Workshops, Gallery, About and Contact: 5 pages.', POTTERY, ex, 'pages')).not.toBeNull();
  });
});
