import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';

const budgetFlags = (text: string) =>
  analyze(text).findings.filter((f) => (f.kind === 'conflict' || f.kind === 'tension') && f.decision === 'budget');

// A6 (after its first run, so no longer unseen) a6-007: "Rate $60 per episode, total budget $200"
// asked "$60 or $200". A price per unit of work is a rate, not a second budget.
describe('a price per unit of work is a rate, not a second budget', () => {
  it.each([
    'Need 3 podcast eps edited. Rate $60 per episode, total budget $200. Delivery by 18/12/26.',
    'Write 4 blog articles at ₹1,500 per article. Our total budget is ₹8,000.',
    'Design 10 product listings, ₹300 per listing, and we can spend ₹5,000 overall.',
    'Edit our course: ₹2,000 a lesson for 6 lessons, budget ₹15,000.',
  ])('raises no "X or Y" budget conflict in %s', (text) => {
    expect(budgetFlags(text).filter((f) => f.kind === 'conflict')).toEqual([]);
  });

  it('still flags two project budgets', () => {
    expect(budgetFlags('Our budget is $2,000. The total budget is $1,500.').length).toBeGreaterThan(0);
  });
});
