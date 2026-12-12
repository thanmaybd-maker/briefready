/**
 * Letter answers (judge pass, 11 Dec). The client message says "Reply with the number and a letter, like 1A, 2C",
 * so a reply in that format must merge: before this change "1A, 2C, 3B" gave 0 changes and "3A 45k" lost the 45k.
 * Each pick is read against the options the message actually sent (recorded when it was copied), and the quote of
 * every change is the client's own "2B". The built-in options must also fit the question they sit under: the phase
 * question "Is this needed at launch, later, or not at all?" offered "Just a contact form".
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';
import { createDraft, recordSentQuestions } from '../draft';
import { presetReplies, replyMeaning } from '../options';
import { analyzeReply, applyReply } from '../reply';
import type { Conversation, Draft, DraftQuestion, ReplyAnalysis, ReplyChange } from '../types';

const NOW = new Date('2026-12-10T12:00:00+05:30');
const BAKERY = 'Hi, we run a bakery in Pune. Need a website with menu, online cake orders and a contact page. Budget around 40-50k. Launch before Christmas if possible. Maybe a blog too?';

/** The UI sends the first three questions here: 1 deadline, 2 the blog (phase), 3 budget. */
function setup(record = true) {
  const review = analyze(BAKERY, { now: NOW });
  let draft: Draft = createDraft(review);
  draft = { ...draft, questions: draft.questions.map((q, i) => ({ ...q, included: i < 3 })) };
  if (record) draft = recordSentQuestions(draft, (q) => presetReplies(q));
  const conv: Conversation = { request: BAKERY, replies: [] };
  const sent = draft.questions.filter((q) => q.included);
  return { review, draft, conv, sent };
}
function read(reply: string, record = true) {
  const s = setup(record);
  const a = analyzeReply(s.conv, s.review, s.draft, reply, { now: NOW });
  return { ...s, a };
}
const forQ = (a: ReplyAnalysis, q: DraftQuestion): ReplyChange[] => a.changes.filter((c) => c.answersQuestionId === q.id);
const exactQuotes = (a: ReplyAnalysis) => a.changes.every((c) => c.quotes.every((x) => a.text.slice(x.start, x.end) === x.text));

describe('questions sent using built-in options', () => {
  it('records the presets when no formatter is supplied and reads the original numbered picks', () => {
    const { review, conv } = setup();
    const draft = recordSentQuestions(createDraft(review));
    const q = draft.questions[0]!;
    expect(draft.sentOptions?.[q.id]).toEqual(presetReplies(q));
    const a = analyzeReply(conv, review, draft, '1A, 2C', { now: NOW });
    expect(a.changes.map(c => c.answersQuestionId)).toEqual(draft.sentQuestionIds?.slice(0, 2));
    expect(exactQuotes(a)).toBe(true);
  });

  it('recovers standard options for legacy sent IDs but respects an explicitly empty list', () => {
    const { review, draft, conv, sent } = setup();
    const legacy = { ...draft, sentOptions: undefined };
    const result = analyzeReply(conv, review, legacy, '2B', { now: NOW });
    expect(forQ(result, sent[1]!)[0]?.kind).toBe('defers');
    const empty = recordSentQuestions(draft, () => []);
    expect(analyzeReply(conv, review, empty, '2B').changes).toEqual([]);
  });
});

describe('built-in options fit the question', () => {
  it('the phase question offers launch, later or not needed', () => {
    const { sent } = setup();
    expect(sent[1]!.text).toMatch(/at launch, later, or not at all/);
    expect(presetReplies(sent[1]!)).toEqual(['Needed at launch', 'Later, after launch', 'Not needed']);
    expect(presetReplies(sent[0]!)[0]).toMatch(/weeks/);
    expect(presetReplies(sent[2]!)).toContain('Please quote first');
  });
  it('a conflict question gets no built-in options, and "which one" offers the client\'s own alternatives', () => {
    const base = { id: 'x', tier: null, original: '', included: true, edited: false, added: false } as const;
    expect(presetReplies({ ...base, decision: 'features', text: 'You wrote "personal dashboard" but also asked for "no login". Which of these must be in the first version?' })).toEqual([]);
    expect(presetReplies({ ...base, decision: 'platform', text: 'You wrote "WordPress" and "Webflow". Which one should I go with?' })).toEqual(['WordPress', 'Webflow', 'Not sure, please recommend']);
    expect(presetReplies({ ...base, decision: 'exclusions', text: 'You wrote "no online payments". Can you confirm this is out of scope?' })).toEqual(['Yes, leave it out', 'No, I need it', 'Not sure yet']);
  });
  it('names what each option means', () => {
    expect(replyMeaning('Later, after launch')).toBe('later');
    expect(replyMeaning('Not needed')).toBe('not-needed');
    expect(replyMeaning('Please quote first')).toBe('pending');
    expect(replyMeaning('Not sure, please recommend')).toBe('delegate');
    expect(replyMeaning('No fixed date yet, flexible')).toBe('no-fixed');
    expect(replyMeaning('Within 1–2 months')).toBe('answer');
  });
});

describe('number-and-letter replies merge', () => {
  it('"1A, 2B, 3B" answers the date, moves the blog to later and keeps the budget open', () => {
    const { a, sent } = read('1A, 2B, 3B');
    const [d, blog, budget] = [forQ(a, sent[0]!), forQ(a, sent[1]!), forQ(a, sent[2]!)];
    expect(d).toHaveLength(1);
    expect(d[0]!.kind).not.toBe('unclear');
    expect(d[0]!.after).toMatchObject({ value: 'Within 2–3 weeks of design approval', label: 'confirmed' });
    expect(blog).toHaveLength(1);
    expect(blog[0]!).toMatchObject({ kind: 'defers', after: { value: 'Blog', phase: 'later' } });
    expect(budget).toHaveLength(1);
    expect(budget[0]!).toMatchObject({ kind: 'unclear', decision: 'budget', defaultAccept: false });
    expect(a.changes.map((c) => c.quotes[0]!.text)).toEqual(['1A', '2B', '3B']);
    expect(exactQuotes(a)).toBe(true);
    expect(a.unmatched).toEqual([]);
    expect(a.stillOpenQuestionIds).toEqual([sent[2]!.id]);
  });
  it('one pick per line, lower case, spaces, brackets and labels', () => {
    for (const reply of ['1B\n2C\n3A', '1 b, 2-c, 3) a', 'Q1: B  Q2: C  Q3: A', '1(b) 2(c) 3(a). Thanks!', 'Answers: 1b 2c 3a 👍']) {
      const { a, sent } = read(reply);
      expect(forQ(a, sent[0]!)[0]?.after.value, reply).toBe('Within 1–2 months');
      expect(forQ(a, sent[1]!)[0], reply).toMatchObject({ kind: 'removes', decision: 'exclusions', after: { value: 'Blog' } });
      expect(forQ(a, sent[2]!)[0], reply).toMatchObject({ kind: 'unclear', decision: 'budget' });
      expect(a.unmatched, reply).toEqual([]);
      expect(exactQuotes(a), reply).toBe(true);
    }
  });
  it('"3A 45k": the client\'s own figure beats the option', () => {
    const { a, sent } = read('3A 45k');
    const budget = forQ(a, sent[2]!);
    expect(budget.filter((c) => c.kind !== 'unclear').map((c) => c.after.value).join(' ')).toMatch(/45/);
    expect(a.stillOpenQuestionIds).not.toContain(sent[2]!.id);
  });
  it('a doubt on the line keeps the pick from applying', () => {
    const { a, sent } = read('2A maybe');
    expect(forQ(a, sent[1]!)[0]).toMatchObject({ kind: 'unclear', defaultAccept: false });
  });
  it('the option text copied after the number reads as that option, once', () => {
    const { a, sent } = read('2. Later, after launch\n3. Please quote first');
    expect(forQ(a, sent[1]!)).toHaveLength(1);
    expect(forQ(a, sent[1]!)[0]).toMatchObject({ kind: 'defers', after: { value: 'Blog' } });
    expect(forQ(a, sent[2]!)[0]).toMatchObject({ kind: 'unclear', decision: 'budget' });
    expect(a.changes.some((c) => c.decision === 'features' && /quote/i.test(c.after.value ?? ''))).toBe(false);
  });
  it('applying the picks updates the brief', () => {
    const { a, conv, review, draft } = read('1A, 2B, 3B');
    const out = applyReply(conv, review, draft, a, a.changes.filter((c) => c.defaultAccept).map((c) => c.id));
    expect(out.review.decisions.find((d) => d.key === 'deadline')!.label).toBe('confirmed');
    expect(out.draft.fields.find((f) => f.key === 'deadline')!.value).toMatch(/2–3 weeks/);
  });
});

describe('what is not a pick', () => {
  it('free text that starts with a capital A, a count or a time', () => {
    for (const reply of ['1. A fixed date is 20 December', '2 a week is fine', '1. 10am works for calls']) {
      const { a, sent } = read(reply);
      expect(a.changes.some((c) => c.quotes.some((x) => /^\d\s*[.)]?\s*[a-h]$/i.test(x.text))), reply).toBe(false);
      expect(forQ(a, sent[0]!).some((c) => /weeks|months/.test(c.after.value ?? '')), reply).toBe(false);
    }
  });
  it('a number past the last question or a letter past the last option', () => {
    const { a } = read('4A, 2D');
    expect(a.changes).toEqual([]);
  });
  it('before any questions are sent nothing is guessed', () => {
    const { a } = read('1A, 2B, 3B', false);
    expect(a.changes).toEqual([]);
  });
});

describe('a damaged record', () => {
  it('options that are not lists of text are ignored, not thrown on', () => {
    const s = setup();
    const draft = { ...s.draft, sentOptions: { [s.sent[0]!.id]: 'oops', [s.sent[1]!.id]: [3, null, 'Later, after launch'] } } as unknown as Draft;
    const a = analyzeReply(s.conv, s.review, draft, '1A, 2A', { now: NOW });
    expect(a.changes.map((c) => c.after.value)).toEqual(['Blog']);
    expect(a.changes[0]!.kind).toBe('defers');
  });
});

describe('older drafts without recorded letters (review of be71375)', () => {
  function olderDraft(request: string) {
    const review = analyze(request, { now: NOW });
    const draft = recordSentQuestions(createDraft(review));
    const { sentOptions: _gone, ...older } = draft;
    return { review, draft: older as typeof draft, conv: { request, replies: [] } };
  }

  it('never reads a letter as an option the interface would have dropped for a ruled-out item', () => {
    // The interface drops "WordPress" from the platform choices after "No WordPress", so the client saw
    // A "Whatever you recommend", B "A custom build". Without a record, "B" must not become the preset "WordPress".
    const { review, draft, conv } = olderDraft('Need a website for my bakery in Udupi. No WordPress please. Launch by 20 Jan, budget 40k.');
    const n = draft.questions.filter((q) => q.included && q.text.trim()).findIndex((q) => q.decision === 'platform') + 1;
    expect(n).toBeGreaterThan(0);
    const a = analyzeReply(conv, review, draft, `${n}B`, { now: NOW });
    expect(a.changes.some((c) => /wordpress/i.test(c.after.value ?? '') && c.defaultAccept)).toBe(false);
  });

  it('still reads letters from the presets when nothing was ruled out', () => {
    const { review, draft, conv } = olderDraft('Need a website for my salon in Mangalore. Budget 30k, launch by 20 Jan.');
    const n = draft.questions.filter((q) => q.included && q.text.trim()).findIndex((q) => q.decision === 'features') + 1;
    const a = analyzeReply(conv, review, draft, `${n}A`, { now: NOW });
    expect(a.changes.some((c) => c.after.value === 'Just a contact form' && c.defaultAccept)).toBe(true);
  });
});
