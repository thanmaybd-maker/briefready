import { describe, expect, it } from 'vitest';
import { analyze, createDraft } from '../engine';
import { decideOpenPoints } from './decide';
import { fitsClient } from './guide';

const request = "Build a website for a vet clinic. We will send photos by 17 June 2027. Our last year's turnover was ₹58,000.";

describe('grounding of proposed budgets and deadlines', () => {
  it.each([
    ['budget', 'Project budget ₹58,000.'],
    ['deadline', 'Launch on 17 June 2027.'],
  ] as const)('does not promote unrelated values to %s', (decision, answer) => {
    expect(fitsClient(answer, request, '', decision)).toBeNull();
  });

  it('preserves date and currency across equivalent spellings only', () => {
    const source = 'Project budget ₹58,000. Launch on 17 June 2027.';
    expect(fitsClient('Budget $58,000', source, '', 'budget')).toBeNull();
    expect(fitsClient('Budget INR 58000', source, '', 'budget')).toBeTruthy();
    expect(fitsClient('Launch 17 June 2030', source, '', 'deadline')).toBeNull();
    expect(fitsClient('Launch 2030-06-17', source, '', 'deadline')).toBeNull();
    expect(fitsClient('Launch June 17, 2027', source, '', 'deadline')).toBeTruthy();
    expect(fitsClient('Launch 2027-06-17', source, '', 'deadline')).toBeTruthy();
    expect(fitsClient('Launch on 17 June 2030', 'Launch by 17 June.', '', 'deadline')).toBeNull();
  });

  it('filters unsafe suggestions from cloud and browser before choosing a fallback', async () => {
    const review = analyze(request);
    const draft = createDraft(review);
    const questions = draft.questions.filter(q => q.decision === 'budget' || q.decision === 'deadline');
    const answers = questions.map(q => ({ id: q.id, answer: q.decision === 'budget' ? 'Project budget $58,000.' : 'Launch on 17 June 2030.' }));
    const result = await decideOpenPoints(review, questions, {
      draft, cloud: true, batch: async () => ({ answers, provider: 'Gemini' }), browser: async () => answers, local: async () => null,
    });
    expect(result).toHaveLength(2);
    expect(result.every(p => p.source === 'Rules' && !/\d/.test(p.answer))).toBe(true);
  });
});
