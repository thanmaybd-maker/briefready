import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';

const overruns = (text: string) =>
  analyze(text).findings.filter((f) => f.kind === 'tension' && f.decision === 'budget' && /count exceeds the total/i.test(f.value));

// A6 (after its first run, so no longer unseen) a6-008: 150 listings at ₹120 each cost ₹18,000,
// above "₹15,000 in total". A count of work items times its unit rate is checked against the total.
describe('count times unit rate against the total budget', () => {
  it.each([
    'We sell handloom sarees. There are 150 sarees to be listed. Your rate is ₹120 per product page, and we can spend ₹15,000 in total on this.',
    'Please edit 12 videos for our channel. Your quote is ₹2,000 per video and the total budget is ₹20,000.',
    'Design 10 posts at $50 each. Our budget is $400 overall.',
    // A7 (after its first run) a7-009: a ceiling worded as "do not go above".
    'We need 1,200 badges printed with names. The quote is ₹55 per badge. Finance said do not go above ₹60,000 for the whole run.',
    'Translate 30 articles at $40 per article, and keep it within $1,000.',
  ])('asks when the items cost more than the total in %s', (text) => {
    expect(overruns(text)).toHaveLength(1);
  });

  it.each([
    'Need 3 podcast eps edited. Rate $60 per episode, total budget $200.',
    'Write 4 blog articles at ₹1,500 per article. Our total budget is ₹8,000.',
    'We have 150 sarees in stock. List the best 40 sarees at ₹120 per listing; we can spend ₹15,000 in total.',
    'Edit 12 videos at ₹2,000 per video with a bulk discount; total budget ₹20,000.',
    'Make 10 posts at ₹500 each. Our total budget is $400.',
    'We need 1,000 badges printed with names. The quote is ₹55 per badge. Finance said do not go above ₹60,000 for the whole run.',
  ])('stays quiet when the total covers the count, or the figures do not belong together, in %s', (text) => {
    expect(overruns(text)).toEqual([]);
  });
});
