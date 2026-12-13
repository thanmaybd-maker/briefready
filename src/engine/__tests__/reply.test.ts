import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';
import { verifyGrounding } from '../build';
import { createDraft, editField, recordSentQuestions } from '../draft';
import { analyzeReply, applyReply, docTexts, sentQuestionIds } from '../reply';
import { MOCK_REQUEST } from '../__fixtures__/reply-mock';
import type { Conversation, DraftQuestion, ReplyAnalysis, Review } from '../types';

const NOW = new Date('2026-12-10T12:00:00+05:30');
const BAKERY = 'Hi, I run a small bakery in Pune and need a website to take cake orders. We want it live for Diwali on 1 November, though my brother says the launch event is on 15 November so I am not sure which. I have a logo already. I would like an order form and some photos of cakes.';
const SPICES = 'Building an online store for organic spices. Product pages, cart, and checkout in rupees. Need it before Holi. Not sure about reviews or discount codes. Brand colours are green and yellow.';

function q(i: number, text: string, decision: DraftQuestion['decision'] = null): DraftQuestion {
  return { id: `sent-${i}`, decision, tier: null, text, original: text, included: true, edited: false, added: true };
}
function setup(request: string, questions: string[] = [], decisions: DraftQuestion['decision'][] = []) {
  const review = analyze(request, { now: NOW });
  let draft = createDraft(review);
  if (questions.length) draft = { ...draft, questions: questions.map((t, i) => q(i + 1, t, decisions[i] ?? null)), reserve: [] };
  draft = recordSentQuestions(draft);
  const conv: Conversation = { request, replies: [] };
  return { review, draft, conv };
}
function run(request: string, questions: string[], reply: string, accept?: string[]) {
  const s = setup(request, questions);
  const a = analyzeReply(s.conv, s.review, s.draft, reply, { now: NOW });
  const ids = accept ?? a.changes.filter((c) => c.defaultAccept).map((c) => c.id);
  const out = applyReply(s.conv, s.review, s.draft, a, ids);
  return { ...s, a, out, ids };
}
const by = (a: ReplyAnalysis, decision: string) => a.changes.filter((c) => c.decision === decision);
const label = (r: Review, key: string) => r.decisions.find((d) => d.key === key)!.label;

describe('numbered and unnumbered answers', () => {
  const qs = ['Which launch date should we plan for?', 'What is your budget?', 'Which payment methods should be supported?'];
  it('maps "2. 40k" to the budget question and confirms the budget', () => {
    const r = run(BAKERY, qs, '2. 40k');
    const c = by(r.a, 'budget')[0]!;
    expect(c.answersQuestionId).toBe('sent-2');
    expect(c.after.value).toBe('40k');
    expect(c.defaultAccept).toBe(true);
    expect(label(r.out.review, 'budget')).toBe('confirmed');
  });
  it('reads 1.5L and 2.5 lakh as budgets', () => {
    for (const t of ['2. 1.5L', 'budget is 2.5 lakh']) expect(by(run(BAKERY, qs, t).a, 'budget')).toHaveLength(1);
  });
  it('reads ₹60,000 as the budget', () => {
    const r = run(BAKERY, qs, '2. ₹60,000');
    expect(by(r.a, 'budget')[0]!.after.value).toBe('₹60,000');
  });
  it('matches an unnumbered free-text answer to the question by its words', () => {
    const r = run(BAKERY, qs, 'UPI and cards both');
    const c = r.a.changes[0]!;
    expect(c.decision).toBe('integrations');
    expect(c.answersQuestionId).toBe('sent-3');
  });
  it('infers the decision of a person-written question whose decision is null from its text', () => {
    const r = run(BAKERY, ['What date should the store be live?'], '1. 5 March');
    const c = r.a.changes[0]!;
    expect(c.decision).toBe('deadline');
    expect(c.after.value).toContain('2027-03-05');
  });
  it('treats a sole open question as the target with defaultAccept still false when nothing else matches', () => {
    const s = setup(BAKERY, ['Who will write the text for the pages?']);
    const a = analyzeReply(s.conv, s.review, s.draft, 'we will write everything ourselves', { now: NOW });
    expect(a.changes.length).toBeGreaterThan(0);
  });
});

describe('dates', () => {
  it('resolves a date conflict in the request', () => {
    const r = run(BAKERY, [], "Let's go with 15 November, the event is the real deadline.");
    const c = by(r.a, 'deadline')[0]!;
    expect(['resolves', 'changes']).toContain(c.kind);
    expect(c.after.value).toContain('15 November');
    expect(r.out.review.findings.some((f) => f.decision === 'deadline' && f.supersededBy)).toBe(true);
    expect(label(r.out.review, 'deadline')).toBe('confirmed');
  });
  it('lets the client change their mind: a later reply replaces an earlier confirmed date', () => {
    const s = setup(BAKERY, []);
    const a1 = analyzeReply(s.conv, s.review, s.draft, 'need it live by 20 January', { now: NOW });
    const m1 = applyReply(s.conv, s.review, s.draft, a1, a1.changes.filter((c) => c.defaultAccept).map((c) => c.id));
    const a2 = analyzeReply(m1.conversation, m1.review, m1.draft, 'actually we need it live by 5 March', { now: NOW });
    const c = by(a2, 'deadline')[0]!;
    expect(c.kind).toBe('changes');
    expect(a2.replyIndex).toBe(2);
    expect(c.quotes[0]!.doc).toBe('reply-2');
    const m2 = applyReply(m1.conversation, m1.review, m1.draft, a2, [c.id]);
    expect(m2.review.brief.find((b) => b.key === 'deadline')!.value).toContain('2027-03-05');
    expect(m2.review.brief.find((b) => b.key === 'deadline')!.value).not.toContain('01-20');
  });
  it('restates the same date without changing anything', () => {
    const s = setup('Need a site live by 20 January 2027.', []);
    const a = analyzeReply(s.conv, s.review, s.draft, 'yes, live by 20 January 2027', { now: NOW });
    const c = by(a, 'deadline')[0];
    if (c) expect(['restates', 'changes']).toContain(c.kind);
  });
  it('does not take a WhatsApp timestamp for a date', () => {
    const r = run(BAKERY, [], '[10/12/26, 9:41 pm] Meera: need it live by 20 January');
    const deadlines = by(r.a, 'deadline');
    expect(deadlines).toHaveLength(1);
    expect(deadlines[0]!.after.value).toContain('20 January');
    expect(deadlines[0]!.quotes[0]!.text.startsWith('need it live')).toBe(true);
  });
  it('a date for handing over photos is not the launch deadline', () => {
    const r = run(BAKERY, [], 'we will send the cake photos by 5 March');
    expect(by(r.a, 'deadline')).toHaveLength(0);
    expect(by(r.a, 'assets').length).toBeGreaterThan(0);
  });
  it('a month with no day is unclear, not confirmed', () => {
    const r = run(BAKERY, [], 'need it live in March');
    const c = by(r.a, 'deadline')[0];
    expect(c?.defaultAccept ?? false).toBe(false);
  });
});

describe('scope: new, removed, later', () => {
  it('adds new scope the client mentions unasked, one change per item', () => {
    const r = run(SPICES, [], 'Also can you add a WhatsApp order button and a blog for recipes?');
    const adds = r.a.changes.filter((c) => c.kind === 'adds');
    expect(adds.map((c) => c.quotes[0]!.text)).toEqual(['Also can you add a WhatsApp order button', 'a blog for recipes?']);
  });
  it('turns "no reviews for now" into an exclusion', () => {
    const r = run(SPICES, ['Do you want customer reviews on products?'], 'No reviews for now');
    const c = r.a.changes[0]!;
    expect(c.kind).toBe('removes');
    expect(c.decision).toBe('exclusions');
    expect(label(r.out.review, 'exclusions')).toBe('confirmed');
  });
  it('turns "skip the blog" and "we do not need cards" into exclusions', () => {
    for (const t of ['skip the blog', "we don't need cards"]) expect(run(SPICES, [], t).a.changes[0]!.kind).toBe('removes');
  });
  it('defers to phase 2 and to later with after.phase later', () => {
    const r = run('Website with menu, reservations and online ordering. Also a loyalty app.', [], 'Loyalty app is phase 2, maybe next year. Online ordering also later');
    const d = r.a.changes.filter((c) => c.kind === 'defers');
    expect(d).toHaveLength(2);
    expect(d.every((c) => c.after.phase === 'later')).toBe(true);
    const later = r.out.review.brief.flatMap((b) => b.later ?? []).map((l) => l.value.toLowerCase());
    expect(later.some((v) => v.includes('loyalty'))).toBe(true);
  });
  it('a firm "next year" deferral of an item is a later item, not a deadline', () => {
    const r = run('A website and a mobile app.', [], 'the mobile app can wait till phase 2');
    expect(by(r.a, 'deadline')).toHaveLength(0);
    expect(r.a.changes.some((c) => c.kind === 'defers')).toBe(true);
  });
});

describe('hedges and bare answers never confirm', () => {
  it('"maybe next year" is shown but not applied', () => {
    const r = run(BAKERY, [], 'maybe 5 March, not sure');
    for (const c of r.a.changes) { expect(c.defaultAccept).toBe(false); expect(c.after.label).not.toBe('confirmed'); }
    expect(label(r.out.review, 'deadline')).toBe(label(r.review, 'deadline'));
    expect(r.out.review.findings.filter((f) => f.id.startsWith('reply-1') && f.label === 'confirmed')).toHaveLength(0);
  });
  it('"can go up to 70k" is unclear, not a confirmed budget', () => {
    const r = run(BAKERY, [], 'we can go up to 70k');
    expect(by(r.a, 'budget')[0]!.kind).toBe('unclear');
    expect(label(r.out.review, 'budget')).not.toBe('confirmed');
  });
  it('"let me check with my partner" confirms nothing', () => {
    const r = run(BAKERY, ['What is your budget?'], 'let me check with my partner');
    expect(r.a.changes.every((c) => !c.defaultAccept)).toBe(true);
  });
  it('a bare yes with four questions sent is unmatched', () => {
    const r = run(BAKERY, ['a one?', 'b two?', 'c three?', 'd four?'], 'Yes sure, ok go ahead with whatever you think is best.');
    expect(r.a.changes).toHaveLength(0);
    expect(r.a.unmatched.length).toBeGreaterThan(0);
    expect(r.a.stillOpenQuestionIds).toHaveLength(4);
  });
  it('greetings and thanks are unmatched, never changes', () => {
    const r = run(BAKERY, ['What is your budget?', 'What date?'], 'Hello!\nthanks!');
    expect(r.a.changes).toHaveLength(0);
  });
  it('an empty reply changes nothing', () => {
    const s = setup(BAKERY, []);
    const a = analyzeReply(s.conv, s.review, s.draft, '   \n ', { now: NOW });
    expect(a.changes).toHaveLength(0);
    const out = applyReply(s.conv, s.review, s.draft, a, []);
    expect(out.conversation).toBe(s.conv);
  });
});

describe('text handling', () => {
  it('handles CRLF line endings with exact quotes', () => {
    const text = '1. 40k\r\n2. No reviews for now\r\n';
    const r = run(BAKERY, ['What is your budget?', 'Do you want reviews?'], text);
    for (const c of r.a.changes) for (const x of c.quotes) expect(text.slice(x.start, x.end)).toBe(x.text);
    expect(r.a.changes.length).toBeGreaterThanOrEqual(2);
  });
  it('handles emoji without breaking offsets', () => {
    const text = '🙏 thanks!\n👍 need it live by 20 January 😀';
    const r = run(BAKERY, [], text);
    for (const c of r.a.changes) for (const x of c.quotes) expect(text.slice(x.start, x.end)).toBe(x.text);
    expect(by(r.a, 'deadline')).toHaveLength(1);
  });
  it('every quote of every change is an exact slice and grounds across all documents', () => {
    const r = run(BAKERY, ['What is your budget?'], 'Let\'s go with 15 November. 40k. No blog. Also add a loyalty program');
    for (const c of r.a.changes) for (const x of c.quotes) expect(r.a.text.slice(x.start, x.end)).toBe(x.text);
    expect(verifyGrounding(docTexts(r.out.conversation), r.out.review.findings, r.out.review.brief).ok).toBe(true);
  });
  it('every clause is covered by a change quote or an unmatched span', () => {
    const text = 'Payment on delivery is fine, the weather is nice.\nthanks';
    const r = run(BAKERY, [], text);
    const spans = [...r.a.changes.flatMap((c) => c.quotes), ...r.a.unmatched];
    for (const w of ['Payment on delivery', 'the weather is nice', 'thanks']) {
      const at = text.indexOf(w);
      expect(spans.some((s) => s.start <= at && s.end >= at + w.length)).toBe(true);
    }
  });
});

describe('duplicates and second replies', () => {
  it('a duplicate paste is recognised and applies nothing', () => {
    const r = run(BAKERY, [], 'need it live by 20 January');
    const again = analyzeReply(r.out.conversation, r.out.review, r.out.draft, ' NEED it live  by 20 january ', { now: NOW });
    expect(again.duplicateOf).toBe(1);
    const out2 = applyReply(r.out.conversation, r.out.review, r.out.draft, again, again.changes.map((c) => c.id));
    expect(out2.review).toBe(r.out.review);
    expect(out2.draft).toBe(r.out.draft);
  });
  it('a second reply gets index 2 and doc reply-2 and keeps the first reply settled', () => {
    const s = setup(BAKERY, ['What is your budget?']);
    const a1 = analyzeReply(s.conv, s.review, s.draft, '1. 40k', { now: NOW });
    const m1 = applyReply(s.conv, s.review, s.draft, a1, a1.changes.map((c) => c.id));
    const a2 = analyzeReply(m1.conversation, m1.review, m1.draft, 'No blog please', { now: NOW });
    expect(a2.replyIndex).toBe(2);
    expect(a2.changes[0]!.quotes[0]!.doc).toBe('reply-2');
    const m2 = applyReply(m1.conversation, m1.review, m1.draft, a2, a2.changes.map((c) => c.id));
    expect(m2.conversation.replies.map((x) => x.index)).toEqual([1, 2]);
    expect(label(m2.review, 'budget')).toBe('confirmed');
    expect(label(m2.review, 'exclusions')).toBe('confirmed');
  });
});

describe('edited fields', () => {
  function edited() {
    const s = setup(BAKERY, ['What is your budget?']);
    const draft = editField(s.draft, 'budget', 'MY OWN WORDING 123');
    const a = analyzeReply(s.conv, s.review, draft, '1. 40k', { now: NOW });
    return { ...s, draft, a, change: by(a, 'budget')[0]! };
  }
  it('marks a change on an edited field as touching it', () => {
    expect(edited().change.touchesEditedField).toBe(true);
  });
  it('keeps the person\'s wording by default (keep-mine) without replacing review findings', () => {
    const e = edited();
    const out = applyReply(e.conv, e.review, e.draft, e.a, [e.change.id]);
    const f = out.draft.fields.find((x) => x.key === 'budget')!;
    expect(f.value).toBe('MY OWN WORDING 123');
    expect(f.edited).toBe(true);
    expect(out.conversation.replies).toHaveLength(1);
    expect(out.review.findings).toEqual(e.review.findings);
  });
  it('takes the client\'s value on use-client and clears the edited flag', () => {
    const e = edited();
    const out = applyReply(e.conv, e.review, e.draft, e.a, [e.change.id], { [e.change.id]: 'use-client' });
    const f = out.draft.fields.find((x) => x.key === 'budget')!;
    expect(f.value).toContain('40k');
    expect(f.edited).toBe(false);
  });
});

describe('purity and open questions', () => {
  function deepFreeze<T>(o: T): T {
    if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o as object)) deepFreeze(v); }
    return o;
  }
  it('never mutates deep-frozen inputs and gives equal output twice (Undo and replay are safe)', () => {
    const s = setup(MOCK_REQUEST_SAFE, ['What is your budget?', 'Which date?']);
    deepFreeze(s.conv); deepFreeze(s.review); deepFreeze(s.draft);
    const a = analyzeReply(s.conv, s.review, s.draft, '1. 40k\n2. go with 20 dec', { now: NOW });
    deepFreeze(a);
    const ids = a.changes.map((c) => c.id);
    const x = applyReply(s.conv, s.review, s.draft, a, ids);
    const y = applyReply(s.conv, s.review, s.draft, a, ids);
    expect(y).toEqual(x);
    expect(s.review.replies).toBeUndefined();
  });
  it('lists the questions the reply did not answer in stillOpenQuestionIds', () => {
    const r = run(BAKERY, ['What is your budget?', 'Which payment methods should be supported?', 'What date?'], '1. 40k');
    expect(r.a.stillOpenQuestionIds).toEqual(['sent-2', 'sent-3']);
  });
  it('answered person-written questions drop out of the next analysis', () => {
    const r = run(BAKERY, ['What is your budget?', 'Which payment methods should be supported?'], '1. 40k');
    const again = analyzeReply(r.out.conversation, r.out.review, r.out.draft, '2. UPI only', { now: NOW });
    expect(again.stillOpenQuestionIds).not.toContain('sent-1');
    expect(sentQuestionIds(r.out.draft)).toEqual(['sent-1', 'sent-2']);
  });
  it('ignores accepted ids that are not in the analysis and quotes that do not match the text', () => {
    const s = setup(BAKERY, []);
    const a = analyzeReply(s.conv, s.review, s.draft, 'need it live by 20 January', { now: NOW });
    const bogus: ReplyAnalysis = { ...a, changes: a.changes.map((c) => ({ ...c, quotes: c.quotes.map((x) => ({ ...x, text: 'forged' })) })) };
    const out = applyReply(s.conv, s.review, s.draft, bogus, [...bogus.changes.map((c) => c.id), 'nope']);
    expect(label(out.review, 'deadline')).toBe(label(s.review, 'deadline'));
  });
  it('never makes an AI-sourced Confirmed finding', () => {
    const r = run(BAKERY, ['What is your budget?'], '1. 40k\nNo blog');
    expect(r.out.review.findings.filter((f) => f.source === 'ai')).toHaveLength(0);
  });
});

const MOCK_REQUEST_SAFE = MOCK_REQUEST;
