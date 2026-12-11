/**
 * Typed answers close to an offered option (judge pass, 11 Dec). Exact copies of an option are read as that option
 * (reply-letters.test.ts); these are the client's own wordings, read with no record of the options at all.
 * "No fixed date yet" ruled out a "fixed date", "quote first please" became a feature, "needed at launch for sure"
 * became the value "Needed", and "Later, after launch please" moved the blog to later twice.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';
import { createDraft, recordSentQuestions } from '../draft';
import { analyzeReply } from '../reply';
import type { Conversation, Draft, ReplyAnalysis } from '../types';

const NOW = new Date('2026-12-10T12:00:00+05:30');
const BAKERY = 'Hi, we run a bakery in Pune. Need a website with menu, online cake orders and a contact page. Budget around 40-50k. Launch before Christmas if possible. Maybe a blog too?';

/** Sent: 1 the date, 2 the blog ("launch, later, or not at all?"), 3 the budget. No option record. */
function read(reply: string): { a: ReplyAnalysis; ids: string[] } {
  const review = analyze(BAKERY, { now: NOW });
  let draft: Draft = createDraft(review);
  draft = recordSentQuestions({ ...draft, questions: draft.questions.map((q, i) => ({ ...q, included: i < 3 })) });
  const conv: Conversation = { request: BAKERY, replies: [] };
  return { a: analyzeReply(conv, review, draft, reply, { now: NOW }), ids: draft.sentQuestionIds! };
}
const applied = (a: ReplyAnalysis) => a.changes.filter((c) => c.kind !== 'unclear');

describe('no fixed date or amount is not something ruled out', () => {
  for (const reply of ['1. No fixed date yet, flexible', '1. no fixed deadline, we are flexible', '1. There is no hard deadline', 'No rush, take your time']) {
    it(reply, () => {
      const { a } = read(reply);
      expect(a.changes.filter((c) => c.decision === 'exclusions')).toEqual([]);
      expect(applied(a).filter((c) => c.decision === 'deadline')).toEqual([]);
    });
  }
  it('a real exclusion still reads as one', () => {
    const { a } = read('No online payments please, cash on delivery only');
    expect(a.changes.some((c) => c.decision === 'exclusions' && /online payments/i.test(c.after.value ?? ''))).toBe(true);
  });
});

describe('asking for a quote first keeps the budget open', () => {
  for (const reply of ['3. quote first please', '3. Send me a quote first', '3. first give me a quotation']) {
    it(reply, () => {
      const { a } = read(reply);
      expect(a.changes.filter((c) => c.decision !== 'budget')).toEqual([]);
      expect(applied(a)).toEqual([]);
    });
  }
});

describe('answers to the launch, later or not-at-all question', () => {
  it('"needed at launch for sure" keeps the blog in the launch scope', () => {
    const { a, ids } = read('2. needed at launch for sure');
    const c = applied(a);
    expect(c).toHaveLength(1);
    expect(c[0]!).toMatchObject({ decision: 'features', answersQuestionId: ids[1], after: { value: 'Blog' } });
  });
  it('"Later, after launch please" moves the blog once', () => {
    const { a } = read('2. Later, after launch please');
    expect(a.changes.filter((c) => c.kind === 'defers')).toHaveLength(1);
    expect(a.changes.filter((c) => c.kind === 'defers')[0]!.after.value).toBe('Blog');
  });
  it('"we don\'t need it" rules the blog out', () => {
    const { a } = read("2. we don't need it");
    expect(applied(a).map((c) => [c.decision, c.after.value])).toEqual([['exclusions', 'Blog']]);
  });
});
