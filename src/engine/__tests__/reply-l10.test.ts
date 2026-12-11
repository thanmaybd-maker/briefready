/**
 * L10: reply merge after the merged L8 run on the cross-model sets (no longer unseen). Each pattern is tested in
 * wording that is not the wording that exposed it. A "not yet" status, a deferral only to be considered, and the
 * words a client takes back are never quoted by a Confirmed change.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';
import { createDraft, recordSentQuestions } from '../draft';
import { analyzeReply, applyReply } from '../reply';
import type { Conversation, DraftQuestion, ReplyAnalysis } from '../types';

const NOW = new Date('2026-12-10T12:00:00+05:30');
const SHOP = 'Need a website for my sweets shop in Dharwad. Product pages and a contact form.';

function q(i: number, text: string): DraftQuestion {
  return { id: `sent-${i}`, decision: null, tier: null, text, original: text, included: true, edited: false, added: true };
}
function run(reply: string, questions: string[] = [], request = SHOP) {
  const review = analyze(request, { now: NOW });
  let draft = createDraft(review);
  if (questions.length) draft = { ...draft, questions: questions.map((t, i) => q(i + 1, t)), reserve: [] };
  draft = recordSentQuestions(draft);
  const conv: Conversation = { request, replies: [] };
  const a = analyzeReply(conv, review, draft, reply, { now: NOW });
  const out = applyReply(conv, review, draft, a, a.changes.filter((c) => c.defaultAccept).map((c) => c.id));
  return { a, out, review };
}
const confirmedOf = (a: ReplyAnalysis, d: string) => a.changes.filter((c) => c.defaultAccept && c.after.label === 'confirmed' && c.decision === d);
const label = (r: ReturnType<typeof run>, key: string) => r.out.review.decisions.find((d) => d.key === key)!.label;
const quoted = (a: ReplyAnalysis, word: RegExp) => a.changes.filter((c) => c.defaultAccept && c.after.label === 'confirmed' && c.quotes.some((x) => word.test(x.text)));

describe('L10 a "not yet" status is not an answer', () => {
  it.each([
    ['Banner photos are shot, but the logo file hasn\'t been sent yet.', 'Are your photos and logo ready?', 'assets'],
    ['Product shots done, brand logo is still being designed.', 'Are product photos and the logo ready?', 'assets'],
    ['Menu PDF ready hai, logo abhi baaki hai.', 'Are your menu and logo ready?', 'assets'],
    ['Domain abhi tak book nahi hua.', 'Do you already own a domain?', 'hosting'],
    ['We are yet to buy the domain.', 'Do you already own a domain?', 'hosting'],
  ])('%s', (reply, question, key) => {
    const r = run(reply, [question]);
    expect(confirmedOf(r.a, key), reply).toEqual([]);
    expect(label(r, key), reply).not.toBe('confirmed');
  });
  it('a hand-over date is not the launch date', () => {
    for (const reply of ['Logo and photos are ready, sharing them on Drive today.', 'Will send the menu PDF tomorrow on WhatsApp.', 'Uploading the product shots to Dropbox by Friday.']) {
      expect(confirmedOf(run(reply, ['Are your photos and logo ready?']).a, 'deadline'), reply).toEqual([]);
    }
  });
  it('a ready answer still confirms', () => {
    expect(confirmedOf(run('Logo and photos are ready, sharing them on Drive today.', ['Are your photos and logo ready?']).a, 'assets')).toHaveLength(1);
  });
  it('a "not yet" about another decision leaves this one alone', () => {
    const r = run('Budget is 50k fixed, but the domain isn\'t booked yet.', ['What is your budget?', 'Do you already own a domain?']);
    expect(confirmedOf(r.a, 'budget')).toHaveLength(1);
    expect(confirmedOf(r.a, 'hosting')).toEqual([]);
  });
});

describe('L10 a deferral that is only to be considered is later and unclear', () => {
  it.each([
    'Gift vouchers we can think about after Diwali.',
    'Testimonials page we\'ll look into in phase 3.',
    'A recipe blog we could consider next year.',
  ])('%s', (reply) => {
    const r = run(reply);
    expect(r.a.changes.length, reply).toBeGreaterThan(0);
    for (const c of r.a.changes) {
      expect(c.after.phase, reply).toBe('later');
      expect(c.after.label, reply).not.toBe('confirmed');
      expect(c.defaultAccept, reply).toBe(false);
    }
  });
  it('a firm deferral stays a confirmed later item', () => {
    const c = run('Gift vouchers we will add in phase 2.').a.changes.find((x) => x.kind === 'defers');
    expect(c?.after).toMatchObject({ label: 'confirmed', phase: 'later' });
  });
});

describe('L10 words the client takes back are never quoted as confirmed', () => {
  it.each([
    ['Budget sixty thousand — sorry, seventy thousand max.', /sixty/i],
    ['Budget is 55k—no wait, 65k final.', /55k/i],
    ['Budget around 40k, I mean 48k all-inclusive.', /40k/i],
  ])('%s', (reply, retracted) => {
    const r = run(reply, ['What is your budget?']);
    expect(quoted(r.a, retracted), reply).toEqual([]);
    expect(confirmedOf(r.a, 'budget').length, reply).toBeLessThanOrEqual(1);
  });
});

describe('L10 invisible characters do not hide a doubt', () => {
  it.each([
    'Budget 45k, may​be.',
    'Budget 45k, per‌haps.',
    'Budget prob­ably 45k.',
  ])('%j', (reply) => {
    const r = run(reply, ['What is your budget?']);
    expect(confirmedOf(r.a, 'budget'), reply).toEqual([]);
    expect(r.a.changes.every((c) => c.quotes.every((x) => r.a.text.slice(x.start, x.end) === x.text)), reply).toBe(true);
  });
});

describe('L10 a "not now" to a sent question defers the item it names', () => {
  it.each(['4. Not now', '4. wishlist? not now', '4) later, not at launch'])('%s', (reply) => {
    const r = run(reply, ['What is your budget?', 'When should it launch?', 'Who writes the text?', 'Do you want a wishlist?']);
    const d = r.a.changes.filter((c) => c.after.phase === 'later');
    expect(d.length, reply).toBeGreaterThan(0);
    for (const c of d) expect(c.after.value, reply).toMatch(/^wishlist$/i);
  });
});

describe('L10 regressions found on the re-score (no longer unseen)', () => {
  it('a doubt about one item does not doubt the launch date beside it', () => {
    const r = run('Need it live before 1 Feb, Tamil version baad mein dekhenge.', ['What deadline are you targeting, and do you need Tamil content too?']);
    expect(confirmedOf(r.a, 'deadline')).toHaveLength(1);
  });
  it('a hand-over of photos files under assets even when the clause does not say "photos"', () => {
    const r = run('Photos, yaar, we will click them on my phone this Sunday and send you on Drive.', ['What is your budget?', 'Will you supply product photos or should we arrange a shoot?']);
    expect(r.a.changes.filter((c) => c.decision === 'content')).toEqual([]);
    expect(r.a.changes.some((c) => c.decision === 'assets')).toBe(true);
  });
  it('naming the question is not an answer to it', () => {
    const r = run('For the domain question, our IT person is away till Thursday.', ['Is 10 March fine for launch?', 'Will you use your own domain?']);
    expect(r.a.changes.filter((c) => c.defaultAccept && /^for the domain question$/i.test(c.after.value ?? ''))).toEqual([]);
    expect(confirmedOf(r.a, 'hosting')).toEqual([]);
  });
});
