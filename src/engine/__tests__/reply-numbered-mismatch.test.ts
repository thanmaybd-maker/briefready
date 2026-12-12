/**
 * Critic audit C6 (12 Dec 2026): a numbered reply line is bound to the question its number points at only when it
 * answers that question. A line about something else, a vague "all fine, go ahead" and a scope change ("add a blog
 * too, and skip UPI") are never applied as that question's literal answer.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';
import { createDraft, recordSentQuestions } from '../draft';
import { presetReplies } from '../options';
import { analyzeReply } from '../reply';
import type { ReplyChange } from '../types';

const NOW = new Date('2026-12-12T09:00:00+05:30');
const REQUEST = 'Need a 4 page bakery site with menu and order form. Launch by 20 Jan. Budget 50k. No blog.';

function read(reply: string, request = REQUEST) {
  const review = analyze(request, { now: NOW });
  const draft = recordSentQuestions(createDraft(review), (q) => presetReplies(q));
  const sent = draft.questions.filter((q) => q.included && q.text.trim());
  const a = analyzeReply({ request, replies: [] }, review, draft, reply, { now: NOW });
  const quoteOf = (c: ReplyChange) => c.quotes.map((q) => reply.slice(q.start, q.end)).join(' | ');
  return { a, sent, quoteOf };
}
const applied = (c: ReplyChange) => c.defaultAccept;

describe('numbered reply lines that do not answer their question (critic audit C6)', () => {
  const REPLY = '1. Online payments\n2. Sab theek hai, go ahead\n3. Actually add a blog too, and skip UPI';

  it.each(['2. Pata nahi, baad mein batata hoon', '3. WordPress nahi chahiye', '2. Online payments, actually no online payments'])('does not confirm uncertainty or a reversed choice as literal text: %s', reply => {
    const { a } = read(reply);
    expect(a.changes.filter(c => c.defaultAccept && c.kind !== 'removes')).toEqual([]);
  });

  it('leaves a direct reversal visible for review with its own exact quote', () => {
    const { a, quoteOf } = read('2. Online payments, actually no online payments');
    expect(a.changes.some(c => c.after.label === 'unclear' && /actually no online payments/i.test(quoteOf(c)))).toBe(true);
  });

  it('the sent questions are the ones the audit names', () => {
    const { sent } = read(REPLY);
    expect(sent.slice(0, 3).map((q) => q.decision)).toEqual(['content', 'integrations', 'platform']);
  });

  it('"1. Online payments" is not the answer to who writes the text', () => {
    const { a, sent, quoteOf } = read(REPLY);
    const line1 = a.changes.filter((c) => /Online payments/.test(quoteOf(c)));
    expect(line1.some((c) => c.answersQuestionId === sent[0]!.id)).toBe(false);
    expect(line1.filter(applied).filter((c) => c.decision === 'content')).toEqual([]);
    expect(line1.every((c) => !applied(c))).toBe(true);
  });

  it('"2. Sab theek hai, go ahead" is never applied as the integrations value', () => {
    const { a, quoteOf } = read(REPLY);
    const line2 = a.changes.filter((c) => /theek|go ahead/i.test(quoteOf(c)));
    expect(line2.filter(applied)).toEqual([]);
    expect(a.changes.some((c) => /theek|go ahead/i.test(c.after.value ?? '') && applied(c))).toBe(false);
  });

  it('"3. Actually add a blog too, and skip UPI" is two scope changes, not a platform', () => {
    const { a, quoteOf } = read(REPLY);
    expect(a.changes.filter((c) => c.decision === 'platform' && applied(c))).toEqual([]);
    const blog = a.changes.find((c) => /blog/i.test(c.after.value ?? '') && c.after.label !== 'unclear');
    expect(blog).toBeDefined();
    expect(['adds', 'changes']).toContain(blog!.kind);
    const upi = a.changes.find((c) => /UPI/.test(quoteOf(c)) && c.kind === 'removes');
    expect(upi).toBeDefined();
  });

  it('a numbered answer that does answer its question still binds to it', () => {
    const { a, sent } = read('1. I will write all the text myself by 5 Jan\n3. WordPress please');
    expect(a.changes.some((c) => c.answersQuestionId === sent[0]!.id && c.decision === 'content' && applied(c))).toBe(true);
    expect(a.changes.some((c) => c.answersQuestionId === sent[2]!.id && c.decision === 'platform' && applied(c))).toBe(true);
  });
});

describe('asking for what the request ruled out (critic audit C6)', () => {
  it('"Actually add a blog too" after "No blog" changes the earlier decision and says so', () => {
    const { a } = read('Actually add a blog too.');
    const blog = a.changes.find((c) => /blog/i.test(c.after.value ?? ''));
    expect(blog?.kind).toBe('changes');
    expect(blog?.reason).toMatch(/ruled out/);
    expect((blog?.supersedes ?? []).length).toBeGreaterThan(0);
  });
});

describe('answers written under the wrong number (fresh set R3, after its first run)', () => {
  it('a line that answers exactly one other open question of its kind is filed there, and the card says so', () => {
    const { sent } = read('');
    const p = sent.findIndex((q) => q.decision === 'platform') + 1;
    const h = sent.findIndex((q) => q.decision === 'hosting') + 1;
    expect(p).toBeGreaterThan(0);
    expect(h).toBeGreaterThan(0);
    // The client swaps the two numbers.
    const { a } = read(`${p}. I already have a domain and hosting on GoDaddy\n${h}. WordPress please`);
    const hosting = a.changes.find((c) => c.decision === 'hosting' && applied(c));
    const platform = a.changes.find((c) => c.decision === 'platform' && applied(c));
    expect(hosting?.answersQuestionId).toBe(sent[h - 1]!.id);
    expect(platform?.answersQuestionId).toBe(sent[p - 1]!.id);
    expect(hosting?.reason).toMatch(new RegExp(`answer ${p}\\b`));
  });
});
