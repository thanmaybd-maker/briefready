/**
 * Round 3 · L3b — four reading gaps in the reply merge, each fixed as a pattern and pinned here:
 *   G1 "yes to X" / "no for Y" carry the item, not the preposition, and bind to the question about it
 *   G2 "Phase 1: item" is a launch item without its label; "Phase 2: item" is deferred
 *   G3 a reply that picks one of the request's open dates by reference ("the event date", "the later one") resolves it
 *   G4 a request that names two dates and says it is not sure which never confirms a deadline
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';
import { verifyGrounding } from '../build';
import { createDraft, recordSentQuestions } from '../draft';
import { analyzeReply, applyReply, docTexts } from '../reply';
import type { Conversation, DraftQuestion, ReplyAnalysis, ReplyChange } from '../types';

const NOW = new Date('2026-12-10T12:00:00+05:30');
const BAKERY = 'Hi, I run a small bakery in Pune and need a website to take cake orders. We want it live for Diwali on 1 November, though my brother says the launch event is on 15 November so I am not sure which. I have a logo already. I would like an order form and some photos of cakes.';
const THREE = 'We need the site live for Diwali on 1 November, though my brother says the launch event is on 15 November, and the shop anniversary is 28 November, so I am not sure which. I would like an order form.';
const PLAIN = 'We need a website for bakery orders. Live by 5 March. I would like an order form.';
const QS = ['Do you want customer reviews?', 'Do you want a newsletter signup?'];

function q(i: number, text: string): DraftQuestion {
  return { id: `sent-${i}`, decision: null, tier: null, text, original: text, included: true, edited: false, added: true };
}
function setup(request: string, questions: string[] = []) {
  const review = analyze(request, { now: NOW });
  let draft = createDraft(review);
  if (questions.length) draft = { ...draft, questions: questions.map((t, i) => q(i + 1, t)), reserve: [] };
  draft = recordSentQuestions(draft);
  const conv: Conversation = { request, replies: [] };
  return { review, draft, conv };
}
function read(request: string, questions: string[], reply: string) {
  const s = setup(request, questions);
  const a = analyzeReply(s.conv, s.review, s.draft, reply, { now: NOW });
  const merged = applyReply(s.conv, s.review, s.draft, a, a.changes.filter((c) => c.defaultAccept).map((c) => c.id));
  return { ...s, a, merged };
}
const find = (a: ReplyAnalysis, quote: RegExp): ReplyChange => {
  const c = a.changes.find((x) => quote.test(x.quotes[0]!.text));
  if (!c) throw new Error(`no change quotes ${quote}: ${JSON.stringify(a.changes.map((x) => [x.kind, x.decision, x.quotes[0]!.text]))}`);
  return c;
};
const grounded = (r: ReturnType<typeof read>) => verifyGrounding(docTexts(r.merged.conversation), r.merged.review.findings, r.merged.review.brief).ok;

describe('yes to / no for: the item, not the preposition (G1)', () => {
  const variants: [string, string][] = [
    ['yes to / no to', 'Yes to reviews, no to the newsletter'],
    ['yes for / no for', 'Yes for reviews, no for the newsletter'],
    ['upper case', 'YES TO REVIEWS, NO TO THE NEWSLETTER'],
    ['and', 'yes to reviews and no to the newsletter'],
    ['CRLF lines, numbered with a bracket', '1. Yes to reviews\r\n2) no to the newsletter\r\n'],
    ['chat prefix', '[10/12/26, 9:41 pm] Meera: Yes to reviews, no to the newsletter'],
    ['emoji', 'Yes to reviews 👍, no to the newsletter 🙅'],
    ['curly quotes', 'Yes to “reviews”, no to the “newsletter”.'],
  ];
  for (const [name, reply] of variants) {
    it(`yes to ${name}: an answer valued Reviews bound to the reviews question, an exclusion Newsletter bound to the newsletter question`, () => {
      const r = read(BAKERY, QS, reply);
      const yes = find(r.a, /^yes (?:to|for)/i);
      expect(yes.kind).toBe('answers');
      expect(yes.decision).toBe('features');
      expect(yes.after.value!.toLowerCase()).toBe('reviews');
      expect(yes.answersQuestionId).toBe('sent-1');
      expect(yes.defaultAccept).toBe(true);
      const no = find(r.a, /^no (?:to|for)/i);
      expect(no.kind).toBe('removes');
      expect(no.decision).toBe('exclusions');
      expect(no.after.value!.toLowerCase()).toBe('newsletter');
      expect(no.answersQuestionId).toBe('sent-2');
      expect(r.a.stillOpenQuestionIds).toEqual([]);
      expect(grounded(r)).toBe(true);
    });
  }
  it('yes to a numbered line "Q2 no for newsletter" binds by the number', () => {
    const c = find(read(BAKERY, QS, 'Q2 no for newsletter').a, /no for/);
    expect([c.kind, c.after.value, c.answersQuestionId]).toEqual(['removes', 'Newsletter', 'sent-2']);
  });
  it('yes to "but no X" keeps the second answer instead of leaving it unmatched', () => {
    const r = read(BAKERY, QS, 'Yes to reviews but no newsletter');
    expect(find(r.a, /no newsletter/).kind).toBe('removes');
  });
  it('yes to something already in the request restates it instead of adding it', () => {
    const c = find(read(BAKERY, [], 'Yes to the order form').a, /order form/);
    expect(c.kind).toBe('restates');
  });
  it('yes to wording with no item ("yes for now", "yes to all", "no for now") is not turned into an item called "now" or "all"', () => {
    for (const reply of ['yes for now', 'Yes to all', 'no for now']) {
      const r = read(BAKERY, QS, reply);
      expect(r.a.changes.map((c) => c.after.value)).not.toContain('Now');
      expect(r.a.changes.map((c) => c.after.value)).not.toContain('All');
    }
  });
  it('yes to a hedged answer stays unclear and is not accepted by default', () => {
    const c = find(read(BAKERY, QS, 'Yes to reviews maybe').a, /maybe/);
    expect(c.kind).toBe('unclear');
    expect(c.defaultAccept).toBe(false);
  });
});

describe('phase labels (G2)', () => {
  const variants: [string, string][] = [
    ['sentences', 'Phase 1: order form. Phase 2: online payments'],
    ['CRLF lines', 'Phase 1: order form\r\nPhase 2: online payments'],
    ['words and dashes', 'phase one - order form; phase two - online payments'],
    ['upper case', 'PHASE 1: ORDER FORM. PHASE 2: ONLINE PAYMENTS'],
    ['chat prefix', '[10/12/26, 9:41 pm] Meera: Phase 1: order form. Phase 2: online payments'],
  ];
  for (const [name, reply] of variants) {
    it(`phase 1 is a launch item without its label and phase 2 is deferred: ${name}`, () => {
      const r = read(BAKERY, QS, reply);
      const one = find(r.a, /order form/i);
      expect(one.kind).toBe('restates');
      expect(one.after.value!.toLowerCase()).toBe('order form');
      expect(one.after.phase).toBeUndefined();
      const two = find(r.a, /online payments/i);
      expect(two.kind).toBe('defers');
      expect(two.after.phase).toBe('later');
      expect(two.after.value!.toLowerCase()).toBe('online payments');
      expect(two.after.label).toBe('confirmed');
      expect(two.defaultAccept).toBe(true);
      expect(grounded(r)).toBe(true);
    });
  }
  it('phase 1 of an item the request lacks is added without the label', () => {
    const c = find(read(PLAIN, [], 'Phase 1: gallery of cakes').a, /gallery/);
    expect(c.after.value).toBe('Gallery of cakes');
    expect(c.after.phase).toBeUndefined();
  });
  it('labels other than "phase" (stage, release, milestone, version) defer the numbered-later item too', () => {
    for (const label of ['Stage 2', 'Release 3', 'Version 2', 'Milestone two']) {
      const c = find(read(PLAIN, [], `${label}: loyalty points`).a, /loyalty/);
      expect(c.kind).toBe('defers');
      expect(c.after.phase).toBe('later');
      expect(c.after.value).toBe('Loyalty points');
    }
  });
  it('"Step 1:" and "Part 2:" describe a flow or a page, not a phase, so they are not turned into a later item', () => {
    for (const reply of ['Step 2: customer picks a cake', 'Part 2: gallery page']) {
      expect(read(PLAIN, [], reply).a.changes.filter((c) => c.kind === 'defers')).toEqual([]);
    }
  });
  it('a deferred payment item survives apply as a later item, not a launch confirmation', () => {
    const r = read(BAKERY, [], 'Phase 2: online payments');
    const f = r.merged.review.findings.find((x) => x.spans.some((s) => /online payments/.test(s.text)) && x.relation?.phase === 'later');
    expect(f).toBeDefined();
    expect(f!.label).toBe('confirmed');
  });
});

describe('picking one of two request dates by reference (G3)', () => {
  const pick: [string, string, string][] = [
    ['go with the event date', "Let's go with the event date", '2027-11-15'],
    ['the event one', 'the launch event one please', '2027-11-15'],
    ['the Diwali date', 'go with the Diwali date', '2027-11-01'],
    ['the later date', 'the later date', '2027-11-15'],
    ['the second one', 'the second one', '2027-11-15'],
    ['the 2nd date', 'the 2nd date', '2027-11-15'],
    ['the earlier one', 'the earlier one', '2027-11-01'],
    ['the first date', 'The first date', '2027-11-01'],
    ['CRLF and thanks', 'the event date\r\nthanks', '2027-11-15'],
    ['chat prefix', '[10/12/26, 9:41 pm] Meera: the later date', '2027-11-15'],
    ['emoji', 'The earlier date 👍', '2027-11-01'],
  ];
  for (const [name, reply, iso] of pick) {
    it(`reference ${name}: resolves the conflict to ${iso}`, () => {
      const r = read(BAKERY, [], reply);
      const c = r.a.changes.find((x) => x.decision === 'deadline')!;
      expect(c.kind).toBe('resolves');
      expect(c.after.value).toContain(`(${iso})`);
      expect(c.after.value).toMatch(/^(?:on )?\d{1,2} November \(/);
      expect(c.defaultAccept).toBe(true);
      expect(c.supersedes!.length).toBeGreaterThan(0);
      expect(reply).toContain(c.quotes[0]!.text);
      const deadline = r.merged.review.decisions.find((d) => d.key === 'deadline')!;
      expect(deadline.label).toBe('confirmed');
      expect(r.merged.review.findings.filter((f) => f.decision === 'deadline' && !f.supersededBy && f.kind === 'conflict')).toEqual([]);
      expect(grounded(r)).toBe(true);
    });
  }
  it('reference: with three dates the last, the first and a named one each pick the right date', () => {
    expect(read(THREE, [], 'the last one').a.changes[0]!.after.value).toContain('(2027-11-28)');
    expect(read(THREE, [], 'the first date').a.changes[0]!.after.value).toContain('(2027-11-01)');
    expect(read(THREE, [], 'go with the anniversary date').a.changes[0]!.after.value).toContain('(2027-11-28)');
    expect(read(THREE, [], 'the later date').a.changes[0]!.after.value).toContain('(2027-11-28)');
  });
  it('reference: "the other one" with three dates stays unclear and is not accepted by default', () => {
    const c = read(THREE, [], 'the other one').a.changes[0]!;
    expect(c.kind).toBe('unclear');
    expect(c.defaultAccept).toBe(false);
    expect(c.supersedes).toBeUndefined();
  });
  it('reference: a name that fits both dates ("the launch date") stays unclear', () => {
    const c = read(BAKERY, [], 'go with the launch date').a.changes[0]!;
    expect(c.kind).toBe('unclear');
    expect(c.defaultAccept).toBe(false);
  });
  it('reference: a hedged pick is shown but not applied by default', () => {
    const c = read(BAKERY, [], 'maybe the later date').a.changes.find((x) => x.decision === 'deadline')!;
    expect(c.kind).toBe('unclear');
    expect(c.defaultAccept).toBe(false);
  });
  it('reference: with one date or no open dates, the same words change nothing', () => {
    for (const reply of ['the second one', "Let's go with the event date", 'the later date']) {
      expect(read(PLAIN, [], reply).a.changes.filter((c) => c.decision === 'deadline')).toEqual([]);
    }
  });
  it('reference: "do the blog later" is still a deferral and never reads as a date pick', () => {
    const c = read(BAKERY, [], 'do the blog later').a.changes[0]!;
    expect(c.kind).toBe('defers');
  });
  it('reference: an exact date in the reply is still read as that date, not as a reference', () => {
    const c = read(BAKERY, [], "Let's go with 15 November, the event is the real deadline.").a.changes.find((x) => x.decision === 'deadline')!;
    expect(c.after.value).toContain('15 November');
  });
});

describe('request that is not sure which of two dates is real (G4)', () => {
  const deadlineOf = (request: string) => {
    const review = analyze(request, { now: NOW });
    return { review, findings: review.findings.filter((f) => f.decision === 'deadline'), label: review.decisions.find((d) => d.key === 'deadline')!.label };
  };
  it('not sure which: never confirms a deadline and quotes both dates in one unclear finding', () => {
    const { findings, label } = deadlineOf(BAKERY);
    expect(label).toBe('unclear');
    expect(findings.filter((f) => f.label === 'confirmed')).toEqual([]);
    const f = findings.find((x) => x.kind === 'conflict' || x.kind === 'alternative')!;
    expect(f.label).toBe('unclear');
    const quoted = f.spans.map((s) => s.text).join(' | ');
    expect(quoted).toMatch(/1 November/);
    expect(quoted).toMatch(/15 November/);
    expect(f.value).toMatch(/1 November.*15 November/);
  });
  it('not sure which: the client question asks which date is the real one', () => {
    const draft = createDraft(analyze(BAKERY, { now: NOW }));
    const text = draft.questions.find((x) => x.decision === 'deadline')!.text;
    expect(text).toMatch(/1 November/);
    expect(text).toMatch(/15 November/);
    expect(text).toMatch(/Which date/i);
  });
  it('not sure which: the quotes are exact slices of the request', () => {
    const { review } = deadlineOf(BAKERY);
    expect(verifyGrounding(BAKERY, review.findings, review.brief).ok).toBe(true);
  });
  it('not sure which: other wordings of the doubt and three dates read the same way', () => {
    const wordings = [
      'We want it live on 1 November, though my brother says the launch event is on 15 November. We are unsure which one.',
      'We want it live on 1 November, though my wife says the launch event is on 15 November, I do not know which.',
      'It should go live on 1 November, but the launch event is on 15 November and either could be right.',
      THREE,
    ];
    for (const w of wordings) {
      const { findings, label } = deadlineOf(w);
      expect(label, w).toBe('unclear');
      expect(findings.filter((f) => f.label === 'confirmed'), w).toEqual([]);
    }
  });
  it('not sure which: CRLF, curly apostrophes, emoji, a chat prefix and upper case do not change the reading', () => {
    const wordings = [
      BAKERY.replace(/\. /g, '.\r\n'),
      BAKERY.replace('I am not sure which', 'I’m not sure which'),
      'We want it live on 1 November, though my wife says the launch event is on 15 November and I don’t know which 🤷',
      `[10/12/26, 9:41 pm] Meera: ${BAKERY}`,
      BAKERY.toUpperCase(),
    ];
    for (const w of wordings) {
      const { findings, label } = deadlineOf(w);
      expect(label, w).toBe('unclear');
      expect(findings.filter((f) => f.label === 'confirmed'), w).toEqual([]);
      expect(findings.find((f) => f.kind === 'conflict' || f.kind === 'alternative')!.spans.map((x) => x.text).join('|'), w).toMatch(/1 NOVEMBER|1 November/i);
    }
  });
  it('not sure which: three dates are all quoted', () => {
    const f = deadlineOf(THREE).findings.find((x) => x.kind === 'conflict')!;
    expect(f.spans.map((s) => s.text).join('|')).toMatch(/1 November.*15 November.*28 November/);
  });
  it('not sure which: "The launch party is on 9 April." with no doubt keeps its Round 2 reading (no deadline)', () => {
    const { findings, label } = deadlineOf('The launch party is on 9 April.');
    expect(label).toBe('missing');
    expect(findings.every((f) => f.kind === 'missing')).toBe(true);
  });
  it('not sure which: an event date with doubt about something else is still not a deadline', () => {
    const { label } = deadlineOf('The launch party is on 9 April, and I am not sure what to do about the menu.');
    expect(label).toBe('missing');
  });
  it('not sure which: the doubt can sit in the next sentence ("I am not sure which.")', () => {
    for (const w of [
      'We want it live on 1 November. My brother says the launch event is on 15 November. I am not sure which.',
      'We want it live on 1 November, though my brother says the launch event is on 15 November. We are unsure which one.',
    ]) {
      const { findings, label } = deadlineOf(w);
      expect(label, w).toBe('unclear');
      expect(findings.filter((f) => f.label === 'confirmed'), w).toEqual([]);
      expect(findings.find((f) => f.kind === 'conflict')!.spans.map((x) => x.text).join('|'), w).toMatch(/1 November.*15 November/);
    }
  });
  it('not sure which: doubt about something other than the date ("which caterer", "the menu") leaves the event date out', () => {
    for (const w of [
      'We want it live on 1 November, and the launch event is on 15 November, but I am not sure which caterer to book.',
      'We want it live on 1 November. The launch event is on 15 November. I am not sure about the menu yet.',
    ]) {
      const f = deadlineOf(w).findings;
      expect(f.map((x) => x.value).join('|'), w).not.toMatch(/15 November/);
      expect(f.some((x) => x.kind === 'conflict' || x.kind === 'alternative'), w).toBe(false);
    }
  });
  it('not sure which: a doubtful sentence with one date does not make the event a deadline', () => {
    const { label } = deadlineOf('The launch event is on 15 November and I am not sure which caterer to book.');
    expect(label).toBe('missing');
  });
});
