/**
 * KF-22 (judge pass, 11 Dec): an "Online payments" pick under the integrations question was reported as showing
 * Unclear. Re-checked on 12 Dec: the pick is applied and stays Confirmed, whether the client answers with the
 * letter, the option's words or their own words. These tests keep it that way.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';
import { createDraft, recordSentQuestions } from '../draft';
import { briefMarkdown } from '../export';
import { presetReplies } from '../options';
import { analyzeReply, applyReply } from '../reply';

const NOW = new Date('2026-12-12T09:00:00+05:30');
const REQUEST = 'Need a website for my cake shop: menu, gallery and online orders. Payment terms: 50% advance. Launch by 20 Jan, budget 60k.';

function merge(reply: string) {
  const review = analyze(REQUEST, { now: NOW });
  const draft = recordSentQuestions(createDraft(review), (q) => presetReplies(q));
  const conv = { request: REQUEST, replies: [] };
  const a = analyzeReply(conv, review, draft, reply, { now: NOW });
  const accepted = a.changes.filter((c) => c.defaultAccept).map((c) => c.id);
  const out = applyReply(conv, review, draft, a, accepted);
  const payments = out.review.findings.filter((f) => /online payments/i.test(f.value) && !f.dismissed && !f.supersededBy);
  return { a, payments, out, sent: draft.questions.filter((q) => q.included && q.text.trim()) };
}

describe('an "Online payments" pick is applied and stays Confirmed (KF-22)', () => {
  it.each(['C', '. Online payments'])('keeps the client payment evidence on an integrations pick %s', suffix => {
    const n = merge('').sent.findIndex(q => q.decision === 'integrations') + 1;
    const reply = n + suffix;
    const { payments, out } = merge(reply);
    const pick = payments.find(f => f.decision === 'integrations');
    expect(pick?.relation?.userPaymentEvidence).toBe(true);
    expect(pick?.spans.some(s => s.doc === 'reply-1' && reply.slice(s.start, s.end) === s.text)).toBe(true);
    expect(briefMarkdown(out.draft, out.review)).toMatch(/Online payments/i);
  });

  it('keeps freelancer billing terms separate from customer checkout', () => {
    const { out } = merge('Payment terms: 50% advance and the balance on delivery.');
    expect(out.review.findings.filter(f => f.relation?.userPaymentEvidence)).toEqual([]);
  });

  it.each([
    ['the letter', (n: number) => `${n}C`],
    ["the option's words", (n: number) => `${n}. Online payments`],
    ['their own words', () => 'Yes, customers should pay online. Online payments please.'],
  ])('answered with %s', (_label, replyFor) => {
    const { sent } = merge('');
    const n = sent.findIndex((q) => q.decision === 'integrations') + 1;
    expect(n).toBeGreaterThan(0);
    const { a, payments } = merge(replyFor(n));
    expect(a.changes.some((c) => /online payments/i.test(c.after.value ?? '') && c.defaultAccept)).toBe(true);
    expect(payments.length).toBeGreaterThan(0);
    expect(payments.every((f) => f.label === 'confirmed')).toBe(true);
  });
});
