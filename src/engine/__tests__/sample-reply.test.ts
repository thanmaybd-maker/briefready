/**
 * Example reply (12 Dec, inside the Round 3 window). A judge trying the reply merge has no client, so the reply box
 * offers an example built from the questions that were actually sent. Every line of it must merge cleanly through the
 * real reply engine: no Unclear change, no unmatched text, every quote exact, and some questions left open so the
 * person also sees "Still open". It types a date and an amount where the built-in options would only stay Unclear
 * ("Please quote first", "No fixed date yet"), and moves the phase question's item to later.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';
import { addQuestionOption, createDraft, rebaseDraft, recordSentQuestions } from '../draft';
import { presetReplies } from '../options';
import { analyzeReply, applyReply } from '../reply';
import { sampleReply } from '../sample-reply';
import type { Conversation, Draft } from '../types';

const NOW = new Date('2026-12-12T09:00:00+05:30');
const BAKERY = 'Hi, we run a bakery in Pune. Need a website with menu, online cake orders and a contact page. Budget around 40-50k. Launch before Christmas if possible. Maybe a blog too?';
const OTHERS = [
  'We are a yoga studio in Bengaluru. We want a simple website with class timings, an about page and a contact form. Online booking would be nice later. No blog. Budget is Rs 30,000 and we want it live by 15 January.',
  'Need an online store for handmade candles: product pages, cart, Razorpay payments and WhatsApp chat. Maybe a newsletter. Launch in February, budget not decided yet.',
  'Hello! I run a small CA firm. Looking for a professional website with services, team, client testimonials and a contact page. Please also suggest hosting. Deadline end of this month.',
];

function sent(request: string): { conv: Conversation; review: ReturnType<typeof analyze>; draft: Draft } {
  const review = analyze(request, { now: NOW });
  const draft = recordSentQuestions(createDraft(review), (q) => presetReplies(q));
  return { conv: { request, replies: [] }, review, draft };
}

const APPLIES = new Set(['answers', 'resolves', 'adds', 'removes', 'defers', 'changes']);

describe('sampleReply', () => {
  it('builds a reply that merges cleanly through the real engine', () => {
    const { conv, review, draft } = sent(BAKERY);
    const text = sampleReply(conv, review, draft, { now: NOW });
    expect(text).toBeTruthy();
    const a = analyzeReply(conv, review, draft, text!, { now: NOW });
    expect(a.changes.length).toBeGreaterThanOrEqual(3);
    expect(a.changes.every((c) => APPLIES.has(c.kind))).toBe(true);
    expect(a.unmatched).toEqual([]);
    expect(a.changes.every((c) => c.quotes.length > 0 && c.quotes.every((q) => a.text.slice(q.start, q.end) === q.text))).toBe(true);
  });

  it('answers some sent questions and leaves the rest open', () => {
    const { conv, review, draft } = sent(BAKERY);
    const a = analyzeReply(conv, review, draft, sampleReply(conv, review, draft, { now: NOW })!, { now: NOW });
    const answered = new Set(a.changes.map((c) => c.answersQuestionId).filter(Boolean));
    expect(answered.size).toBeGreaterThanOrEqual(3);
    expect(answered.size).toBeLessThan(draft.sentQuestionIds!.length);
  });

  it('types a date and an amount instead of options that would stay Unclear, and moves the blog to later', () => {
    const { conv, review, draft } = sent(BAKERY);
    const text = sampleReply(conv, review, draft, { now: NOW })!;
    const a = analyzeReply(conv, review, draft, text, { now: NOW });
    expect(a.changes.some((c) => c.decision === 'deadline' && c.kind !== 'unclear')).toBe(true);
    expect(a.changes.some((c) => c.decision === 'budget' && c.kind !== 'unclear')).toBe(true);
    const blog = draft.questions.find((q) => /maybe a blog/i.test(q.text))!;
    expect(a.changes.some((c) => c.kind === 'defers' && c.answersQuestionId === blog.id)).toBe(true);
    expect(text).toMatch(/^\d+[A-Z]$/m); // at least one letter pick, the format the message suggests
  });

  it('is the same reply every time for the same draft and date', () => {
    const { conv, review, draft } = sent(BAKERY);
    expect(sampleReply(conv, review, draft, { now: NOW })).toBe(sampleReply(conv, review, draft, { now: NOW }));
  });

  it('applies: the answered questions leave the next client message', () => {
    const { conv, review, draft } = sent(BAKERY);
    const text = sampleReply(conv, review, draft, { now: NOW })!;
    const a = analyzeReply(conv, review, draft, text, { now: NOW });
    const out = applyReply(conv, review, draft, a, a.changes.map((c) => c.id), {});
    const stillIncluded = out.draft.questions.filter((q) => q.included).map((q) => q.id);
    for (const id of new Set(a.changes.map((c) => c.answersQuestionId).filter(Boolean))) expect(stillIncluded).not.toContain(id);
  });

  it.each(OTHERS)('merges cleanly for other requests too: %s', (request) => {
    const { conv, review, draft } = sent(request);
    const text = sampleReply(conv, review, draft, { now: NOW });
    expect(text).toBeTruthy();
    const a = analyzeReply(conv, review, draft, text!, { now: NOW });
    expect(a.changes.length).toBeGreaterThanOrEqual(1);
    expect(a.changes.every((c) => APPLIES.has(c.kind))).toBe(true);
    expect(a.unmatched).toEqual([]);
  });

  it('returns null when there is nothing to answer', () => {
    const { conv, review, draft } = sent(BAKERY);
    const none: Draft = { ...draft, questions: draft.questions.map((q) => ({ ...q, included: false })), sentQuestionIds: [] };
    expect(sampleReply(conv, review, none, { now: NOW })).toBeNull();
  });
});

describe('sampleReply, critic audit C1 and C8', () => {
  it('keeps ordinary deadline presets when the client has offered no choices', () => {
    const q = { decision: 'deadline', text: 'Which date would you like to go live?' } as const;
    expect(presetReplies(q)[0]).toMatch(/weeks/i);
  });

  it('preserves the exact order of custom date choices after a fresh review', () => {
    const { review, draft, conv } = sent('Need a dental website. Launch on 10 Jan or 25 Jan.');
    const deadline = draft.questions.find(q => q.decision === 'deadline')!;
    const choices = ['25 Jan', '10 Jan'];
    const recorded = recordSentQuestions({ ...draft, questions: [deadline] }, () => choices);
    const rebased = rebaseDraft(recorded, review);
    expect(rebased.sentOptions?.[deadline.id]).toEqual(choices);
    const a = analyzeReply(conv, review, rebased, '1A', { now: NOW });
    expect(a.changes[0]?.after.value).toMatch(/25 Jan/);
  });

  it('keeps an extra custom option after standard choices when no formatter is supplied', () => {
    const { draft } = sent(BAKERY);
    const q = draft.questions[0]!;
    const withExtra = addQuestionOption(draft, q.id, '10 February');
    expect(recordSentQuestions(withExtra).sentOptions?.[q.id]).toEqual([...presetReplies(q), '10 February']);
  });

  it.each([true, false])('picks a quoted deadline even when the question was reworded (recorded options: %s)', recorded => {
    const { conv, review, draft } = sent('Need a dental website. Launch on 10 Jan or 25 Jan.');
    const q = draft.questions.find(question => question.decision === 'deadline')!;
    const edited = { ...q, edited: true, text: 'Launch on “10 Jan” or “25 Jan” — which date should we use?' };
    const updated = recordSentQuestions({ ...draft, questions: [edited] }, () => recorded ? ['Not sure yet', '25 Jan', '10 Jan'] : []);
    const example = sampleReply(conv, review, updated, { now: NOW });
    expect(example).toBeTruthy();
    const a = analyzeReply(conv, review, updated, example!, { now: NOW });
    expect(a.changes.find(c => c.decision === 'deadline')?.after.value).toMatch(/10 Jan|25 Jan/);
  });

  it('picks one of the client\'s own dates for a "which date" question instead of inventing one', () => {
    const { conv, review, draft } = sent('Need a website for my dental clinic. Launch on 10 Jan or 25 Jan. Budget 50k. No blog.');
    const text = sampleReply(conv, review, draft, { now: NOW })!;
    expect(text).toBeTruthy();
    expect(text).not.toMatch(/22 December/);
    const a = analyzeReply(conv, review, draft, text, { now: NOW });
    const deadline = a.changes.find((c) => c.decision === 'deadline');
    expect(deadline?.after.value).toMatch(/10 Jan|25 Jan/);
  });

  it('works when the sent message was not recorded with its options: it types the option instead of a letter', () => {
    const request = 'Need a 5 page website for my boutique in Jaipur. Budget is 40k. No blog. Launch by 25 January please.';
    const review = analyze(request, { now: NOW });
    const draft = { ...recordSentQuestions(createDraft(review)), sentOptions: undefined };
    const conv = { request, replies: [] };
    const text = sampleReply(conv, review, draft, { now: NOW });
    expect(text).toBeTruthy();
    expect(text).not.toMatch(/^\d+[A-Z]$/m);
    const a = analyzeReply(conv, review, draft, text!, { now: NOW });
    expect(a.changes.length).toBeGreaterThanOrEqual(1);
    expect(a.changes.every((c) => APPLIES.has(c.kind))).toBe(true);
    expect(a.unmatched).toEqual([]);
  });
});

describe('presetReplies, critic audit C10', () => {
  it.each([
    'You mentioned a clean layout and no logo — do you have brand photos?',
    'Who will provide the logo, brand photos and style guide?',
    'We talked about a modern style. Do you have photos for the site?',
  ])('asks for source material when the question requests it: %s', text => {
    expect(presetReplies({ decision: 'assets', text }).join(' ')).toMatch(/stock images/i);
  });

  it('preserves a reworded question’s curly-quoted alternatives in order', () => {
    const question = { decision: 'deadline', text: 'Launch on “10 Jan” or “25 Jan” — which date should we use?' } as const;
    expect(presetReplies(question).slice(0, 2)).toEqual(['10 Jan', '25 Jan']);
  });

  it('a logo-source question quoting "clean" or "simple" gets source options, not style options', () => {
    const opts = presetReplies({ decision: 'assets', text: 'You wrote "a clean simple logo". Who will provide the logo and images, and when?' });
    expect(opts.join(' ')).toMatch(/logo|stock/i);
    expect(opts.join(' ')).not.toMatch(/white space|colourful/i);
  });

  it('a "what does that look like" question still gets style options', () => {
    const opts = presetReplies({ decision: 'assets', text: 'You wrote "modern". What does that look like to you? Please share two or three websites you like.' });
    expect(opts.join(' ')).toMatch(/white space|colourful/i);
  });

  it('curly quotes give the client\'s own alternatives too', () => {
    expect(presetReplies({ decision: 'deadline', text: 'You mentioned “10 Jan” and “25 Jan”. Which date is the real deadline?' }).slice(0, 2)).toEqual(['10 Jan', '25 Jan']);
  });
});
