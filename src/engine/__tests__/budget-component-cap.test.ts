import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';

const budgetFlags = (text: string) =>
  analyze(text).findings.filter((f) => (f.kind === 'conflict' || f.kind === 'tension') && f.decision === 'budget');

// A27 follow-up: a cap on one cost line ("Printing is capped at ₹10,000") is part of the total,
// not a second project budget, so "₹50,000 or ₹10,000" must not be asked.
describe('a cap on one cost line is not a second project budget', () => {
  it.each([
    'We have ₹50,000 in total. Printing is capped at ₹10,000 and the rest is for design.',
    'Our budget is $3,000. Our printing budget is capped at $400.',
    'The project budget is £1,200. Stock photos are limited to £150.',
  ])('raises no budget conflict in %s', (text) => {
    expect(budgetFlags(text)).toEqual([]);
  });

  it.each([
    'Our budget is ₹50,000. The budget is capped at ₹40,000.',
    'Budget is $2,000. The total is capped at $1,500.',
  ])('still flags two project budgets in %s', (text) => {
    expect(budgetFlags(text).length).toBeGreaterThan(0);
  });
});
