import { describe, expect, it } from 'vitest';
import { analyze, analyzeReply, applyReply, createDraft, recordSentQuestions } from './index';

const now = new Date('2026-12-13T12:00:00Z');
const base = 'Build a bakery website.';
function check(message: string, request = base) {
  const review = analyze(request, { now });
  const conversation = { request, replies: [] };
  const sent = recordSentQuestions(createDraft(review));
  const analysis = analyzeReply(conversation, review, sent, message, { now });
  const accepted = analysis.changes.filter(c => c.defaultAccept);
  const next = applyReply(conversation, review, sent, analysis, accepted.map(c => c.id));
  expect(next.review.grounding.ok).toBe(true);
  return { changes: analysis.changes, accepted, draft: next.draft };
}

describe('rejecting more than one potential price or date', () => {
  const negative = [
    ['budget', 'Project budget is NOT $4,000 or $5,000.'],
    ['budget', 'The project budget is neither ₹45,000 nor ₹65,000.'],
    ['budget', 'Our price is neither INR3900, INR4700 nor INR5200.'],
    ['deadline', 'The deadline is neither 15 January 2027 nor 25 January 2027.'],
    ['deadline', 'Do not launch on 3 May 2027 or on 20 May 2027.'],
    ['deadline', 'Do not launch on 6 June 2027.'],
  ] as const;
  it.each(negative)('initial %s excludes each rejected value in %s', (key, message) => {
    const review = analyze(base + ' ' + message, { now });
    expect(review.brief.find(f => f.key === key)?.value).toBeNull();
    expect(review.grounding.ok).toBe(true);
  });
  it.each(negative)('reply %s excludes each rejected value in %s', (key, message) => {
    const { accepted, draft } = check(message);
    expect(accepted.filter(c => c.decision === key)).toEqual([]);
    expect(draft.fields.find(f => f.key === key)?.value).toBeNull();
  });
  it.each([
    ['budget', 'The budget is neither ₹45k nor ₹65k. Our budget is ₹55k.', '₹55k'],
    ['budget', "Budget is not $4,500, it's $3,600.", '$3,600'],
    ['budget', 'Budget ₹45k, not ₹65k.', '₹45k'],
    ['deadline', 'Delivery is not 15 January 2027. Make it 25 January 2027.', '25 January'],
    ['deadline', 'Launch is not on 20 March 2027 but on 25 March 2027.', '25 March'],
  ])('retains the positive %s replacement in %s', (key, message, value) => {
    const initial = analyze(base + ' ' + message, { now });
    expect.soft(initial.brief.find(f => f.key === key)?.value).toContain(value);
    expect(check(message).draft.fields.find(f => f.key === key)?.value).toContain(value);
  });
});

describe('currency code without whitespace', () => {
  it.each([
    ['INR4500', 'INR 4,500'], ['₹4,500', 'INR4500'], ['Rs. 4500', 'INR4500'],
    ['USD4500', 'USD 4500'], ['$4,500', 'USD4500'], ['€4,500', 'EUR4500'], ['£4500', 'GBP4500'],
  ])('%s restated as %s preserves the financial role and currency', (price, same) => {
    const result = check('Project budget is ' + same + '.', base + ' Project budget is ' + price + '.');
    expect(result.changes[0]).toMatchObject({ kind: 'restates', defaultAccept: false });
  });
  it('different currencies are not interchangeable', () => {
    expect(check('Actually the project budget is USD4500.', base + ' Project budget is INR4500.').accepted[0]?.kind).toBe('changes');
  });
  it('keeps turnover, deposits, subscriptions, per-item rates, and operating expenses out of budget', () => {
    for (const line of [
      'Annual turnover is INR75000.',
      'Security deposit is ₹15,000 refundable.',
      'Monthly membership subscription fee is Rs. 999.',
      'Ticket rate is INR 250 per head.',
      'Shop monthly rent and electricity is USD 1,200.',
    ]) {
      const init = analyze(base + ' ' + line, { now });
      expect(init.brief.find(f => f.key === 'budget')?.value).toBeNull();
      expect(check(line).accepted.filter(ch => ch.decision === 'budget')).toEqual([]);
    }
  });
});
