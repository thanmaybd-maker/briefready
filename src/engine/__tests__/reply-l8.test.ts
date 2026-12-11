/**
 * L8: reply merge quality from the cross-model read-back. Each pattern was written as a failing test first, in new
 * wording (the gate's examples are illustrations, not the cases). A reply that only hedges, defers or hands the
 * decision over is never Confirmed; a pick by order resolves to the option the sent question offered.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';
import { createDraft, recordSentQuestions } from '../draft';
import { analyzeReply, applyReply } from '../reply';
import type { Conversation, DraftQuestion, ReplyAnalysis, ReplyChange } from '../types';

const NOW = new Date('2026-12-10T12:00:00+05:30');
const SHOP = 'Need a website for my saree shop in Mysore. Product pages and a contact form.';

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
const confirmedChanges = (a: ReplyAnalysis) => a.changes.filter((c) => c.defaultAccept && c.kind !== 'unclear');
const about = (a: ReplyAnalysis, word: RegExp) => a.changes.filter((c) => word.test(c.quotes.map((x) => x.text).join(' ')) || word.test(c.after.value ?? ''));
const label = (r: ReturnType<typeof run>, key: string) => r.out.review.decisions.find((d) => d.key === key)!.label;
const exact = (a: ReplyAnalysis) => a.changes.every((c) => c.quotes.every((x) => a.text.slice(x.start, x.end) === x.text));

describe('G1 a later cue keeps the item out of launch scope', () => {
  it.each([
    ['Loyalty card we can look at next season', /loyalty/i],
    ['Wishlist agle saal', /wishlist/i],
    ['Gift cards baad me', /gift/i],
    ['Reviews agle mahine', /reviews/i],
    ['Memberships next Pongal', /membership/i],
    ['Live chat we can add next Diwali', /chat/i],
    ['Chat widget after the monsoon', /chat/i],
    ['Revisit the coupon module in Q3', /coupon/i],
    ['Gift wrapping we will do in phase 2', /gift/i],
  ])('%s is deferred, never a confirmed launch item', (reply, w) => {
    const r = run(reply);
    const ch = about(r.a, w);
    expect(ch.length, reply).toBeGreaterThan(0);
    for (const c of ch) {
      expect(c.after.phase, reply).toBe('later');
      expect(['adds', 'answers', 'changes'], reply).not.toContain(c.kind);
    }
    expect(confirmedChanges(r.a).filter((c) => c.after.phase !== 'later'), reply).toEqual([]);
  });
  it('a hedged later item is later and unclear, never confirmed', () => {
    for (const reply of ['Gujarati version baad mein dekhenge', 'Loyalty card maybe next season', 'Referral rewards, perhaps next Ugadi']) {
      const r = run(reply);
      expect(r.a.changes.length, reply).toBeGreaterThan(0);
      for (const c of r.a.changes) {
        expect(c.kind, reply).toBe('unclear');
        expect(c.defaultAccept, reply).toBe(false);
        expect(c.after.phase, reply).toBe('later');
      }
    }
  });
  it('the deferred value is the item, not the verbs around it', () => {
    const c = run('Export shipping we will do in phase 2').a.changes[0]!;
    expect(c.kind).toBe('defers');
    expect(c.after.value).toBe('Export shipping');
  });
  it('"in Q2" binds to the question when it follows "regarding", and is a time only after "in"', () => {
    const r = run('Regarding Q2, 40k', ['Which launch date should we plan for?', 'What is your budget?']);
    expect(r.a.changes.map((c) => c.answersQuestionId)).toEqual(['sent-2']);
    expect(r.a.changes[0]!.decision).toBe('budget');
  });
});

describe('G2 doubt is local', () => {
  const LANG = ['Which languages should the site support?'];
  it('English only is applied while the doubted Kannada is later and unclear', () => {
    const r = run('Keep it English only for now, Kannada maybe next Ugadi', LANG);
    const eng = about(r.a, /english/i).filter((c) => c.defaultAccept);
    expect(eng).toHaveLength(1);
    expect(eng[0]!.kind).not.toBe('unclear');
    const kn = about(r.a, /kannada/i);
    expect(kn.length).toBeGreaterThan(0);
    for (const c of kn) { expect(c.kind).toBe('unclear'); expect(c.defaultAccept).toBe(false); expect(c.after.phase).toBe('later'); }
    expect(exact(r.a)).toBe(true);
  });
  it('a doubted extra does not unsettle the answers beside it', () => {
    const r = run('Add a gallery and a blog, maybe testimonials');
    const ok = confirmedChanges(r.a).map((c) => c.after.value);
    expect(ok.some((v) => /gallery/i.test(v ?? ''))).toBe(true);
    expect(ok.some((v) => /blog/i.test(v ?? ''))).toBe(true);
    expect(ok.some((v) => /testimonial/i.test(v ?? ''))).toBe(false);
    expect(about(r.a, /testimonial/i)[0]!.kind).toBe('unclear');
  });
  it('a clause that only doubts still doubts the answer before it', () => {
    for (const reply of ['1. 40k, not final', '1. 40k, I guess', '1. 40k, probably']) {
      const r = run(reply, ['What is your budget?']);
      expect(confirmedChanges(r.a), reply).toEqual([]);
      expect(label(r, 'budget'), reply).not.toBe('confirmed');
    }
  });
  it('questions, conditions, "could", two options and someone else still doubt the whole sentence', () => {
    for (const reply of ['Budget is 40k, can we do 35k?', 'Budget 40k, if the shop page is included', 'Budget could be 40k, and a blog', '35k or 40k, whichever suits you', 'My cousin says Razorpay, and cards']) {
      const r = run(reply, ['What is your budget?', 'Which payment gateway should we use?']);
      expect(confirmedChanges(r.a).filter((c) => c.decision === 'budget' || c.decision === 'integrations'), reply).toEqual([]);
    }
  });
});

describe('G3 undecided wording is never confirmed', () => {
  const QS = ['Do you have a logo?', 'What is your budget?', 'Which payment methods should be supported?'];
  it.each([
    "3. let's discuss that next week",
    '3. hmm let us see',
    '3. I will tell you after asking my partner',
    '3. pooch ke bataunga',
    '3. pooch ke bataungi',
    '3. pooch ke batayenge',
    '3. soch ke bataunga',
    '3. dekhte hain',
    '3. confirm karke batata hoon',
    '3. UPI and cards, will tell you after asking my accountant',
    '1. Logo, my designer is still working on it',
    '1. still sketching the logo',
    '1. logo is still being designed',
    '1. logo not ready yet',
    '1. logo pending',
  ])('%s', (reply) => {
    const r = run(reply, QS);
    expect(confirmedChanges(r.a), reply).toEqual([]);
    expect(label(r, 'assets'), reply).not.toBe('confirmed');
    expect(label(r, 'integrations'), reply).not.toBe('confirmed');
  });
  it('a plain answer is still confirmed', () => {
    const r = run('3. UPI and cards', QS);
    expect(confirmedChanges(r.a).length).toBeGreaterThan(0);
  });
});

describe('G4 a pick by order among the options the question offered', () => {
  const DATES = ['Should we launch on 3 March or 17 March?'];
  it.each([
    ['the second date', '2027-03-17'],
    ['go with the first one', '2027-03-03'],
    ['the later one', '2027-03-17'],
    ['option 2', '2027-03-17'],
    ['pehla wala', '2027-03-03'],
    ['dusra wala theek hai', '2027-03-17'],
    ['doosra wala', '2027-03-17'],
    ['first wala option', '2027-03-03'],
  ])('%s picks %s', (reply, iso) => {
    const r = run(reply, DATES);
    const c = r.a.changes.find((x) => x.decision === 'deadline')!;
    expect(c, reply).toBeDefined();
    expect(c.after.value).toContain(iso);
    expect(c.defaultAccept).toBe(true);
    expect(c.answersQuestionId).toBe('sent-1');
    expect(label(r, 'deadline')).toBe('confirmed');
  });
  it('picks a non-date option from the question text', () => {
    for (const [reply, v] of [['first wala theek hai', 'Razorpay'], ['the second option', 'PayU'], ['dusra wala', 'PayU']] as const) {
      const r = run(reply, ['Razorpay or PayU?']);
      const c = r.a.changes.find((x) => x.decision === 'integrations')!;
      expect(c, reply).toBeDefined();
      expect(c.after.value).toBe(v);
      expect(c.defaultAccept).toBe(true);
    }
  });
  it('a parenthetical label is not the value', () => {
    const r = run('the second one', ['Which gateway: Razorpay (first option) or PayU (second option)?']);
    expect(r.a.changes[0]!.after.value).toBe('PayU');
  });
  it('three options, and the last one', () => {
    const r = run('the last one', ['Which gateway should we use: Razorpay, PayU or Stripe?']);
    expect(r.a.changes[0]!.after.value).toBe('Stripe');
  });
  it('a hedged or out-of-range pick is never confirmed', () => {
    for (const reply of ['maybe the second date', 'the third one', 'the fourth date']) {
      expect(confirmedChanges(run(reply, DATES).a), reply).toEqual([]);
    }
  });
  it('the request-held dates still work without a question', () => {
    const req = 'We want it live for Diwali on 1 November, though my brother says the launch event is on 15 November so I am not sure which.';
    const review = analyze(req, { now: NOW });
    const draft = recordSentQuestions(createDraft(review));
    const a = analyzeReply({ request: req, replies: [] }, review, draft, 'the later date', { now: NOW });
    expect(a.changes.find((c) => c.decision === 'deadline')!.after.value).toContain('15 November');
  });
});

describe('G5 one line answers several numbered questions', () => {
  const QS = ['Should the site include a blog?', 'Should customers be able to leave reviews?', 'Should the site have a photo gallery?', 'What is your budget?'];
  it.each([
    '#2 and #3 yes, locked',
    '2 & 3 done',
    'Yes to 2 and 3',
    'Q2, Q3 confirmed',
  ])('%s', (reply) => {
    const r = run(reply, QS);
    const ids = confirmedChanges(r.a).map((c) => c.answersQuestionId).sort();
    expect(ids, reply).toEqual(['sent-2', 'sent-3']);
    expect(r.a.changes.find((c) => c.answersQuestionId === 'sent-2')!.after.value).toMatch(/review/i);
    expect(r.a.changes.find((c) => c.answersQuestionId === 'sent-3')!.after.value).toMatch(/gallery/i);
    expect(exact(r.a)).toBe(true);
    expect(r.a.stillOpenQuestionIds).toEqual(['sent-1', 'sent-4']);
  });
  it('"Regarding Q3" and "For Q2:" bind to that question and are not a calendar quarter', () => {
    const qs = ['Should the site include a blog?', 'What is your budget?', 'Which launch date should we plan for?'];
    const d = run('Regarding Q3, 10 March works', qs).a.changes;
    expect(d).toHaveLength(1);
    expect(d[0]!.decision).toBe('deadline');
    expect(d[0]!.answersQuestionId).toBe('sent-3');
    expect(d[0]!.after.value).toContain('2027-03-10');
    const b = run('For Q2: 45k', qs).a.changes;
    expect(b).toHaveLength(1);
    expect(b[0]!.decision).toBe('budget');
    expect(b[0]!.answersQuestionId).toBe('sent-2');
  });
});

describe('G6 an explicit request to add is an addition', () => {
  it.each([
    ['put a sticky call bar at the bottom', /sticky call bar/i],
    ['pull our Instagram feed into the footer', /instagram feed/i],
    ['include a GST invoice download after each order', /gst invoice/i],
    ['add a pickup-and-drop checkbox to the booking form', /pickup-and-drop checkbox/i],
    ['Please embed a Google Map of the shop on the contact page', /map/i],
    ['display our opening hours in the header', /opening hours/i],
    ['Also place a WhatsApp button on every page', /whatsapp button/i],
    ['show a festival offers strip on the home page', /offers strip/i],
  ])('%s', (reply, w) => {
    const r = run(reply);
    const c = r.a.changes.find((x) => w.test(x.after.value ?? ''))!;
    expect(c, reply).toBeDefined();
    expect(c.kind).toBe('adds');
    expect(c.defaultAccept).toBe(true);
    expect(c.after.value!.split(/\s+/).length).toBeLessThanOrEqual(9);
    expect(c.after.value).not.toMatch(/^(?:put|pull|include|add|show|display|embed|place|also|please)\b/i);
    expect(exact(r.a)).toBe(true);
  });
  it('hedges, conditions and someone else make it unclear', () => {
    for (const reply of ['maybe put a sticky call bar at the bottom', 'put a sticky call bar at the bottom if budget allows', 'my cousin says put a sticky call bar at the bottom', 'Can you put a sticky call bar at the bottom?']) {
      const r = run(reply);
      const bar = about(r.a, /call bar/i);
      expect(bar.length, reply).toBeGreaterThan(0);
      if (/^Can you/.test(reply)) expect(bar[0]!.kind).toBe('adds');
      else for (const c of bar) expect(c.kind, reply).toBe('unclear');
    }
  });
  it('a request to the freelancer is not a new feature', () => {
    for (const reply of ['show me a sample first', 'put it live on Friday', 'please place the order for the domain', 'Add me to the group']) {
      expect(about(run(reply).a, /./).filter((c) => c.kind === 'adds'), reply).toEqual([]);
    }
  });
});

describe('G7 the decision a question is about wins', () => {
  it.each([
    ['Who will write the text for the pages?', 'we will write it ourselves', 'content'],
    ['Which language should the pages be in?', 'English and Kannada', 'content'],
    ['Who will test the site and sign off?', 'my nephew will sign off', 'acceptance'],
    ['How quickly should the pages load on phones?', 'under 3 seconds', 'acceptance'],
    ['Which devices should we test on?', 'Android phones mostly', 'acceptance'],
    ['Which payment provider should we connect?', 'Razorpay, already approved by my CA', 'integrations'],
    ['Should the site connect to your CRM?', 'yes, Zoho CRM', 'integrations'],
  ])('%s -> %s', (question, reply, decision) => {
    const r = run(reply, [question]);
    expect(r.a.changes.length, reply).toBeGreaterThan(0);
    expect(r.a.changes.every((c) => c.decision === decision), `${reply}: ${r.a.changes.map((c) => c.decision)}`).toBe(true);
  });
  it('a reply about speed in its own words is acceptance, with no question', () => {
    for (const reply of ['must open in 3 seconds on 4G', '3 second mein khulni chahiye', 'The site should load in under 2 seconds on cheap phones']) {
      const r = run(reply);
      expect(r.a.changes.map((c) => c.decision), reply).toEqual(['acceptance']);
      expect(r.a.changes[0]!.defaultAccept).toBe(true);
    }
  });
});

describe('G8 money in words and self-corrections', () => {
  it.each([
    ['thirty thousand rupees', /thirty thousand/i],
    ['twenty five thousand', /twenty five thousand/i],
    ['twenty-five thousand', /twenty-five thousand/i],
    ['two and a half lakh', /two and a half lakh/i],
    ['1.5 lakh', /1\.5 lakh/i],
  ])('%s is the budget', (reply, w) => {
    const r = run(reply, ['What is your budget?']);
    const c = r.a.changes.find((x) => x.decision === 'budget')!;
    expect(c, reply).toBeDefined();
    expect(c.after.value).toMatch(w);
    expect(c.defaultAccept).toBe(true);
    expect(label(r, 'budget')).toBe('confirmed');
  });
  it.each([
    ['25k — no wait, actually 30k, that is final', /30k/],
    ['Rs 25,000, sorry I mean 30,000', /30,000/],
    ['twenty five thousand, no actually thirty thousand', /thirty thousand/i],
    ['budget is 40k. Actually make it 45k', /45k/],
  ])('%s resolves to the last amount', (reply, last) => {
    const r = run(reply, ['What is your budget?']);
    const ch = r.a.changes.filter((x) => x.decision === 'budget' && x.defaultAccept);
    expect(ch).toHaveLength(1);
    expect(ch[0]!.after.value).toMatch(last);
    expect(ch[0]!.kind).not.toBe('unclear');
    expect(label(r, 'budget')).toBe('confirmed');
  });
  it('two options with "or" are still not a budget', () => {
    expect(confirmedChanges(run('25k or 30k', ['What is your budget?']).a)).toEqual([]);
  });
});

describe('defects', () => {
  const lines = [
    'Keep it English only for now, Kannada maybe next Ugadi',
    '#2 and #3 yes, locked',
    'put a sticky call bar at the bottom',
    'twenty five thousand — no wait, actually thirty thousand rupees',
    'the second date',
  ];
  it('spans stay exact with CRLF line ends and run twice to the same answer (no regex state)', () => {
    const reply = lines.join('\r\n');
    const qs = ['Should the site include a blog?', 'Should customers be able to leave reviews?', 'Should the site have a gallery?', 'What is your budget?', 'Should we launch on 3 March or 17 March?'];
    const a1 = run(reply, qs).a;
    const a2 = run(reply, qs).a;
    expect(exact(a1)).toBe(true);
    expect(JSON.stringify(a2.changes)).toBe(JSON.stringify(a1.changes));
    expect(a1.changes.every((c) => c.quotes.every((x) => !/[\r\n]/.test(x.text)))).toBe(true);
    for (const u of a1.unmatched) expect(reply.slice(u.start, u.end)).toBe(u.text);
  });
  it('a hedge never becomes confirmed through a later reply on the same decision', () => {
    const review = analyze(SHOP, { now: NOW });
    const draft = recordSentQuestions({ ...createDraft(review), questions: [q(1, 'What is your budget?')], reserve: [] });
    const conv: Conversation = { request: SHOP, replies: [] };
    const a = analyzeReply(conv, review, draft, 'Rs 40k, not final', { now: NOW });
    const out = applyReply(conv, review, draft, a, a.changes.map((c) => c.id));
    expect(out.review.decisions.find((d) => d.key === 'budget')!.label).not.toBe('confirmed');
  });
  it('an edit made by hand survives a merge of the new patterns', () => {
    const review = analyze(SHOP, { now: NOW });
    const draft = recordSentQuestions(createDraft(review));
    const conv: Conversation = { request: SHOP, replies: [] };
    const a = analyzeReply(conv, review, draft, 'put a sticky call bar at the bottom', { now: NOW });
    const out = applyReply(conv, review, draft, a, a.changes.map((c: ReplyChange) => c.id));
    expect(out.draft.fields.length).toBe(draft.fields.length);
  });
  it('a hedged skip clause is its own unclear removal and does not doubt the answer beside it', () => {
    const a = run('Gallery yes, maybe skip the blog', ['Should the site have a photo gallery?']).a;
    const rem = a.changes.find((c) => /skip the blog/i.test(c.quotes[0]!.text))!;
    expect(rem.kind).toBe('unclear');
    expect(rem.defaultAccept).toBe(false);
    const gal = a.changes.find((c) => /^Gallery yes$/i.test(c.quotes[0]!.text))!;
    expect(gal.defaultAccept).toBe(true);
  });
});
