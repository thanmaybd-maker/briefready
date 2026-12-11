/**
 * List A3 (12 Dec): short whole-message replies. Letters without question numbers ("A, C, B") are read in the order
 * the questions were sent, but only when there is exactly one letter for every question that offered options;
 * "yes to all" says yes to each question about one item, exactly as "N. Yes" would; "all fine" answers nothing.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';
import { createDraft, recordSentQuestions } from '../draft';
import { presetReplies } from '../options';
import { analyzeReply } from '../reply';

const NOW = new Date('2026-12-12T09:00:00+05:30');
const BAKERY = 'Need a 4 page bakery site with menu and order form. Launch by 20 Jan. Budget 50k. No blog.';
const YOGA = 'Need a website for my yoga studio with class timings and a contact form. Maybe a blog. A shop could come later if budget allows. Launch by 15 Jan, budget 40k.';

function read(request: string, reply: string) {
  const review = analyze(request, { now: NOW });
  const draft = recordSentQuestions(createDraft(review), (q) => presetReplies(q));
  const sent = draft.questions.filter((q) => q.included && q.text.trim());
  const a = analyzeReply({ request, replies: [] }, review, draft, reply, { now: NOW });
  return { a, sent, options: draft.sentOptions ?? {} };
}

describe('letters in question order (A3)', () => {
  it('"A, C, B, A, B, A" answers the six questions in the order they were sent', () => {
    const { a, sent, options } = read(BAKERY, 'A, C, B, A, B, A');
    expect(sent.length).toBe(6);
    const letters = ['A', 'C', 'B', 'A', 'B', 'A'];
    sent.forEach((q, i) => {
      const want = options[q.id]![letters[i]!.charCodeAt(0) - 65]!;
      const ch = a.changes.find((c) => c.answersQuestionId === q.id);
      expect(ch, `question ${i + 1}`).toBeDefined();
      expect(ch!.defaultAccept).toBe(true);
      expect(ch!.reason).toContain(want);
    });
    expect(a.unmatched).toEqual([]);
  });

  it('one letter per line works the same way', () => {
    const { a, sent } = read(BAKERY, 'A\nC\nB\nA\nB\nA');
    expect(sent.every((q) => a.changes.some((c) => c.answersQuestionId === q.id && c.defaultAccept))).toBe(true);
  });

  it('fewer letters than questions with options: nothing is guessed', () => {
    const { a } = read(BAKERY, 'A C B');
    expect(a.changes.filter((c) => c.defaultAccept)).toEqual([]);
  });

  it('a sentence that starts with the article "A" is still read as words', () => {
    const { a } = read(BAKERY, 'A custom build please');
    expect(a.changes.some((c) => c.decision === 'platform')).toBe(true);
  });
});

describe('"yes to all" (A3)', () => {
  it('says yes to each question about one item, exactly as "N. Yes" would, and nothing else', () => {
    const all = read(YOGA, 'Yes to all');
    const itemQs = all.sent.filter((q) => /\bat launch, later, or not at all\?/.test(q.text));
    expect(itemQs.length).toBeGreaterThan(0);
    for (const q of itemQs) {
      const n = all.sent.indexOf(q) + 1;
      const one = read(YOGA, `${n}. Yes`).a.changes.find((c) => c.answersQuestionId === q.id)!;
      const got = all.a.changes.find((c) => c.answersQuestionId === q.id);
      expect(got?.after.value).toBe(one.after.value);
      expect(got?.kind).toBe(one.kind);
    }
    const others = all.sent.filter((q) => !itemQs.includes(q));
    expect(all.a.changes.filter((c) => others.some((q) => q.id === c.answersQuestionId))).toEqual([]);
  });

  it('"all fine" answers nothing and every question stays open', () => {
    const { a, sent } = read(BAKERY, 'All fine');
    expect(a.changes.filter((c) => c.defaultAccept)).toEqual([]);
    expect(a.stillOpenQuestionIds?.length ?? sent.length).toBe(sent.length);
  });
});
