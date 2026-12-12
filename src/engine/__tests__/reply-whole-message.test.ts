/**
 * List A3 (12 Dec): short whole-message replies. Letters without question numbers ("A, C, B") are read in the order
 * the questions were sent, but only when there is exactly one letter for every question that offered options;
 * "yes to all" says yes to each question about one item, exactly as "N. Yes" would; "all fine" stays tentative until the person reviews it.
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
  it.each(['A, C, B', '12/12/26, 9:40 pm - Mira: <Media omitted>\r\n12/12/26, 9:41 pm - Mira: A, C, B'])('reads exactly three choices in sent order: %s', reply => {
    const review = analyze(BAKERY, { now: NOW });
    const draft = createDraft(review);
    const sent = recordSentQuestions({ ...draft, questions: draft.questions.slice(0, 3) });
    const a = analyzeReply({ request: BAKERY, replies: [] }, review, sent, reply, { now: NOW });
    expect(a.changes.map(c => c.answersQuestionId)).toEqual(sent.sentQuestionIds);
    expect(a.changes.map(c => c.quotes[0]?.text)).toEqual(['A', 'C', 'B']);
    expect(a.unmatched).toEqual([]);
  });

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
  it('shows an all-fine acknowledgement against the item but leaves its timing open', () => {
    const { a, sent } = read(YOGA, 'All fine, thanks!');
    const blog = a.changes.find(c => c.answersQuestionId === sent[0]!.id);
    expect(blog?.after.value).toMatch(/blog/i);
    expect(blog?.defaultAccept).toBe(false);
    expect(blog?.quotes[0]?.text).toBe('All fine, thanks!');
    expect(a.stillOpenQuestionIds).toContain(sent[0]!.id);
    expect(a.changes.every(c => !c.defaultAccept)).toBe(true);
  });

  it('an exception on the next line cancels blanket approval', () => {
    const { a } = read(YOGA, 'Yes to all\r\nExcept the blog, still thinking about that.');
    expect(a.changes.some(c => c.defaultAccept && /blog/i.test(c.after.value ?? ''))).toBe(false);
  });

  it('a polite ending does not hide explicit approval', () => {
    const { a, sent } = read(YOGA, 'Yes to all, thanks!');
    expect(a.changes.some(c => c.answersQuestionId === sent[0]!.id && c.defaultAccept)).toBe(true);
  });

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

describe('a bare yes or no to a question that lists several examples (A3)', () => {
  it('"Yes" to "Which pages ... (for example Home, About, Services, Contact)?" never confirms "Home"', () => {
    const { a, sent } = read(YOGA, '2. Yes');
    expect(sent[1]!.decision).toBe('pages');
    expect(a.changes.filter((c) => c.defaultAccept)).toEqual([]);
    expect(a.changes.some((c) => c.answersQuestionId === sent[1]!.id)).toBe(false);
  });

  it.each(['Yes', 'No'])('"%s" to "... such as payments, WhatsApp, maps or a booking tool?" picks none of them', (word) => {
    const { a, sent } = read(BAKERY, `2. ${word}`);
    expect(sent[1]!.decision).toBe('integrations');
    expect(a.changes.filter((c) => c.defaultAccept)).toEqual([]);
  });

  it('"Yes" to a question about one item still answers it', () => {
    const { a, sent } = read(YOGA, '1. Yes');
    expect(a.changes.some((c) => c.answersQuestionId === sent[0]!.id && c.defaultAccept && /blog/i.test(c.after.value ?? ''))).toBe(true);
  });
});
