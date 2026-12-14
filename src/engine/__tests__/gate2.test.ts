/**
 * Gate 2 acceptance tests (GATES.md, cases 1-11 plus the engine half of 12).
 * Written inside the Round 2 window, 5 Dec 2026.
 */
import { describe, expect, it } from 'vitest';
import {
  addQuestion, analyze, applyFindingChanges, briefMarkdown, briefPlainText, createDraft, editField, highlightSegments, MAX_QUESTIONS, rebaseDraft, removeQuestion, toggleQuestion,
  questionsMessage, reviewPackMarkdown, SAMPLES, TO_BE_CONFIRMED, type DecisionKey, type Review,
} from '../index';

const NOW = new Date(2026, 11, 5);
const run = (t: string) => analyze(t, { now: NOW });
const label = (r: Review, k: DecisionKey) => r.decisions.find((d) => d.key === k)!.label;
const of = (r: Review, k: DecisionKey) => r.findings.filter((f) => f.decision === k);
const count = (r: Review, l: string) => r.decisions.filter((d) => d.label === l).length;

function expectGrounded(r: Review) {
  for (const f of r.findings) {
    if (f.kind === 'missing') expect(f.spans).toHaveLength(0);
    else {
      expect(f.spans.length).toBeGreaterThan(0);
      for (const s of f.spans) expect(r.request.slice(s.start, s.end)).toBe(s.text);
    }
  }
  for (const b of r.brief) if (b.value !== null) expect(b.findingIds.length).toBeGreaterThan(0);
  expect(r.grounding.ok).toBe(true);
  expect(r.grounding.matched).toBe(r.grounding.checked);
  expect(r.grounding.invented).toBe(0);
  expect(r.questions.length).toBeLessThanOrEqual(MAX_QUESTIONS);
}

describe('Gate 2', () => {
  it('1. canonical: 1 Confirmed, 2 Unclear, 9 Missing, deadline then pages', () => {
    const r = run('Build a modern website quickly');
    expect(label(r, 'deliverable')).toBe('confirmed');
    expect(of(r, 'deliverable')[0]!.spans[0]!.text).toBe('website');
    expect(label(r, 'assets')).toBe('unclear');
    expect(label(r, 'deadline')).toBe('unclear');
    expect(of(r, 'assets').some((f) => f.spans[0]?.text === 'modern')).toBe(true);
    expect(of(r, 'deadline').some((f) => f.spans[0]?.text === 'quickly')).toBe(true);
    expect(count(r, 'confirmed')).toBe(1);
    expect(count(r, 'unclear')).toBe(2);
    expect(count(r, 'missing')).toBe(9);
    expect(r.readiness).toEqual({ confirmed: 1, total: 12 });
    expect(r.questions[0]!.decision).toBe('deadline');
    expect(r.questions[0]!.quotes).toContain('quickly');
    expect(r.questions[1]!.decision).toBe('pages');
    for (const b of r.brief) if (b.key !== 'deliverable') expect(b.value).toBeNull();
    const md = briefMarkdown(createDraft(r), r);
    expect(md.match(new RegExp(TO_BE_CONFIRMED, 'g'))!.length).toBeGreaterThanOrEqual(11);
    expectGrounded(r);
  });

  it('2. hedged scope stays out of Confirmed', () => {
    const r = run('Probably 4-5 pages, maybe a blog later');
    expect(label(r, 'pages')).toBe('unclear');
    expect(label(r, 'features')).toBe('unclear');
    expect(of(r, 'features').some((f) => f.value === 'Blog' && f.label === 'unclear')).toBe(true);
    expect(count(r, 'confirmed')).toBe(0);
    expectGrounded(r);
  });

  it('3. negations become Confirmed exclusions, never features', () => {
    const r = run('3-page website with a contact form, but no login or payments needed; blog is not needed');
    expect(label(r, 'pages')).toBe('confirmed');
    expect(of(r, 'pages').some((f) => f.value === '3 pages' && f.label === 'confirmed')).toBe(true);
    expect(label(r, 'deliverable')).toBe('confirmed');
    expect(label(r, 'features')).toBe('confirmed');
    expect(of(r, 'features').map((f) => f.value)).toEqual(['Contact form']);
    const ex = of(r, 'exclusions').filter((f) => f.label === 'confirmed').map((f) => f.value);
    expect(ex).toEqual(expect.arrayContaining(['User login and accounts', 'Online payments', 'Blog']));
    expect(label(r, 'exclusions')).toBe('confirmed');
    const draft = createDraft(r);
    const featureTexts = draft.checklist.filter((c) => c.kind === 'feature').map((c) => c.text);
    expect(featureTexts).toEqual(['Contact form']);
    expect(draft.checklist.filter((c) => c.kind === 'exclusion')).toHaveLength(3);
    expectGrounded(r);
  });

  it('4. conflicting deadlines: Unclear with both spans, brief stays open', () => {
    const r = run('Launch by 10 Dec ... actually we need it by end of month');
    expect(label(r, 'deadline')).toBe('unclear');
    const c = of(r, 'deadline').find((f) => f.kind === 'conflict')!;
    expect(c.spans.map((s) => s.text)).toEqual(['10 Dec', 'end of month']);
    expect(r.brief.find((b) => b.key === 'deadline')!.value).toBeNull();
    expect(r.questions.find((q) => q.decision === 'deadline')!.text).toContain('"10 Dec"');
    expectGrounded(r);
  });

  it('5. scope and schedule tension, each with two spans', () => {
    const r = run("Simple website ASAP with user login, booking calendar, Stripe checkout, and admin dashboard; haven't written copy yet");
    const scope = r.findings.find((f) => f.kind === 'tension' && f.decision === 'features')!;
    const schedule = r.findings.find((f) => f.kind === 'tension' && f.decision === 'deadline')!;
    expect(scope.spans).toHaveLength(2);
    expect(scope.spans[0]!.text).toBe('Simple');
    expect(scope.spans[1]!.text).toContain('user login');
    expect(scope.spans[1]!.text).toContain('admin dashboard');
    expect(schedule.spans).toHaveLength(2);
    expect(schedule.spans[0]!.text).toBe('ASAP');
    expect(schedule.spans[1]!.text).toContain("haven't written copy yet");
    expectGrounded(r);
  });

  it('6. markup renders as literal text; partitions rebuild the input exactly', () => {
    const input = '<script>alert("xss")</script> Build a modern website quickly';
    const r = run(input);
    expect(label(r, 'deliverable')).toBe('confirmed');
    expect(r.readiness.confirmed).toBe(1);
    const segs = highlightSegments(r.request, r.findings);
    expect(segs.map((s) => s.text).join('')).toBe(input);
    for (let i = 1; i < segs.length; i++) expect(segs[i]!.start).toBe(segs[i - 1]!.end);
    const md = briefMarkdown(createDraft(r), r);
    const outsideFence = md.split(/```+text[\s\S]*?```+/).join('');
    expect(outsideFence).not.toMatch(/<script/i);
    expect(reviewPackMarkdown(createDraft(r), r).split(/```+text[\s\S]*?```+/).join('')).not.toMatch(/<script/i);
    expectGrounded(r);
  });

  it('7. grounding holds across 15+ varied inputs', () => {
    const inputs = [
      '', '   \n\t  ', 'website', 'Need an app.', 'hi',
      'Hello team,\n\nWe are opening a cafe in Indiranagar next month and need a website with our menu page, a gallery, Google Maps and a WhatsApp button. We will send photos and the logo. Budget ₹15k-20k. Please deliver within 3 weeks. Thanks, Arjun',
      'sarah: can u make our site\nme: sure what pages\nsarah: home, about, shop and contact. need payments via razorpay\nSarah Chen: and no blog pls',
      'make it like amazon but simple',
      'I need a 4-page WordPress website for my physiotherapy clinic: Home, Services, About and Contact. Budget is ₹30,000. It must be live by 20 December 2026.',
      'Redesign our existing site. Most of the content is already there. Only bids with a mockup will be considered.',
      'We need a React web app with user accounts, file uploads, notifications and an admin panel. Hosting on AWS. Deadline 15/01/2027.',
      'Landing page for my course launch, deadline next Friday, budget $300, stock images are fine, I will provide the text.',
      'Need e-commerce store on Shopify or WooCommerce, around 50 products, maybe multiple languages later.',
      'No login. No payments. Just a one-page site with a contact form.',
      'Our school needs a clean, modern website built as soon as possible so we can share news and events. Key sections: About Us, News, Events, Staff, Gallery and Contact.',
      'Can you do it by Monday or Tuesday? Price negotiable.',
      ...SAMPLES.map((s) => s.text),
    ];
    expect(inputs.length).toBeGreaterThanOrEqual(15);
    for (const t of inputs) {
      const r = run(t);
      expectGrounded(r);
      const segs = highlightSegments(r.request, r.findings);
      expect(segs.map((s) => s.text).join('')).toBe(t);
      const draft = createDraft(r);
      for (const f of draft.fields) if (f.value === null) expect(briefPlainText(draft, r)).toContain(`${f.title}: ${TO_BE_CONFIRMED}`);
    }
    const empty = run('');
    expect(empty.isEmpty).toBe(true);
    expect(empty.questions).toHaveLength(0);
    expect(empty.readiness.confirmed).toBe(0);
  });

  it('8. a hedge applies to its own phrase only', () => {
    const r = run('We need a homepage and maybe a blog');
    // PLAN.md ruling: the homepage is confirmed; the blog stays open, so pages is partially open.
    expect(of(r, 'pages').some((f) => f.value === 'Home page' && f.label === 'confirmed')).toBe(true);
    const blog = r.findings.find((f) => /blog/i.test(f.value));
    expect(blog?.label).toBe('unclear');
    expect(blog?.spans[0]?.text).toBe('maybe a blog');
    expect(r.checklist.some((i) => !i.open && i.text === 'Home page')).toBe(true);
    expect(r.checklist.some((i) => !i.open && /blog/i.test(i.text))).toBe(false);
    expectGrounded(r);
  });

  it('9. a bare "or" makes an alternative', () => {
    const a = run('WordPress or Webflow');
    expect(label(a, 'platform')).toBe('unclear');
    expect(of(a, 'platform').filter((f) => f.label === 'confirmed')).toHaveLength(0);
    const b = run('3 or 4 pages');
    expect(label(b, 'pages')).toBe('unclear');
    expect(of(b, 'pages').filter((f) => f.label === 'confirmed')).toHaveLength(0);
    expectGrounded(a);
    expectGrounded(b);
  });

  it('10. two different dates: one Unclear deadline, no Confirmed date', () => {
    const r = run('Launch by 10 Dec ... end of January');
    const dl = of(r, 'deadline');
    expect(dl.filter((f) => f.label === 'confirmed')).toHaveLength(0);
    expect(dl.filter((f) => f.kind === 'conflict')).toHaveLength(1);
    expect(dl.find((f) => f.kind === 'conflict')!.spans.map((s) => s.text)).toEqual(['10 Dec', 'end of January']);
    expectGrounded(r);
  });

  it('11. chat speaker prefixes are speakers, not content', () => {
    const t = 'sarah: we need a website with a contact form\nSarah Chen: and online payments\nBudget: ₹20,000';
    const r = run(t);
    expect(r.speakers.map((s) => s.text)).toEqual(['sarah:', 'Sarah Chen:']);
    for (const f of r.findings) for (const s of f.spans) for (const sp of r.speakers) expect(s.start >= sp.end || s.end <= sp.start).toBe(true);
    expect(label(r, 'budget')).toBe('confirmed');
    expect(of(r, 'features').map((f) => f.value)).toEqual(expect.arrayContaining(['Contact form', 'Online payments']));
    expectGrounded(r);
  });

  it('12 (engine half). all open questions up to MAX_QUESTIONS are included up front', () => {
    expect(run('hello there').questions.length).toBe(12);
    expect(run('hello there').questions.length).toBeLessThanOrEqual(MAX_QUESTIONS);
    expect(run('Build a modern website quickly').questions.length).toBeLessThanOrEqual(MAX_QUESTIONS);
  });
});

describe('GATES.md private-window judge test (engine half)', () => {
  it('pottery studio: calendar kept, payments excluded, shop unclear, dates conflict', () => {
    const r = run('Build a website for our pottery studio. Include a workshop calendar. No online payments. Maybe add a shop later. Launch by 12 March. Our flyer says 19 March for launch.');
    const draft = createDraft(r);
    const items = draft.checklist.filter((c) => !c.open && c.kind !== 'exclusion').map((c) => c.text);
    expect(items).toEqual(expect.arrayContaining(['Website', 'Workshop calendar']));
    expect(items.some((t) => /\bshop\b/i.test(t))).toBe(false);
    expect(of(r, 'exclusions').some((f) => f.value === 'Online payments' && f.label === 'confirmed')).toBe(true);
    expect(r.findings.some((f) => /\bshop\b/i.test(f.value) && f.label === 'unclear' && f.spans[0]!.text === 'Maybe add a shop later')).toBe(true);
    const dl = of(r, 'deadline').find((f) => f.kind === 'conflict')!;
    expect(dl.spans.map((s) => s.text)).toEqual(['12 March', '19 March']);
    expect(r.brief.find((b) => b.key === 'deadline')!.value).toBeNull();
    expect(label(r, 'budget')).toBe('missing');
    expect(r.questions.some((q) => q.decision === 'deadline' && q.text.includes('"12 March"'))).toBe(true);
    let d2 = createDraft(r);
    const cal = d2.checklist.find((c) => c.text === 'Workshop calendar')!;
    d2 = { ...d2, checklist: d2.checklist.map((c) => (c.id === cal.id ? { ...c, text: 'Workshop calendar with Saturday classes', edited: true } : c)) };
    expect(briefMarkdown(d2, r)).toContain('Workshop calendar with Saturday classes');
    expect(r.request).toContain('workshop calendar');
    const second = run('Build a portfolio website for a photographer.');
    const md2 = briefMarkdown(createDraft(second), second);
    expect(md2).not.toMatch(/pottery|Saturday|12 March|19 March/);
    expectGrounded(r);
    expectGrounded(second);
  });
});

describe('edits and exports', () => {
  it('edits change the draft only; evidence stays intact', () => {
    const r = run('Build a modern website quickly');
    const before = JSON.stringify(r.findings);
    let d = createDraft(r);
    d = editField(d, 'deadline', '20 December 2026');
    expect(d.fields.find((f) => f.key === 'deadline')!.edited).toBe(true);
    expect(JSON.stringify(r.findings)).toBe(before);
    expect(briefMarkdown(d, r)).toContain('20 December 2026');
    d = editField(d, 'deadline', '');
    expect(briefPlainText(d, r)).toContain(`Deadline: ${TO_BE_CONFIRMED}`);
  });

  it('confirming a finding moves it into the brief, marked as confirmed by you', () => {
    const r = run('Probably 4-5 pages, maybe a blog later');
    const blog = r.findings.find((f) => f.value === 'Blog')!;
    const r2 = applyFindingChanges(r, [{ id: blog.id, userConfirmed: true }]);
    expect(r2.brief.find((b) => b.key === 'features')!.value).toContain('confirmed by you');
    expect(r2.findings.find((f) => f.id === blog.id)!.spans).toEqual(blog.spans);
  });

  it('rebaseDraft keeps user edits and updates title when a deliverable is confirmed', () => {
    const r = run('Probably 4-5 pages, maybe a blog later. Launch by 10 Jan.');
    let d = createDraft(r);
    expect(d.title).toBe('Project brief');
    d = editField(d, 'deadline', '10 Jan, soft launch');
    d = addQuestion(d, 'Do you have a domain?');
    d = toggleQuestion(d, d.questions[0]!.id);
    const blog = r.findings.find((f) => f.value === 'Blog')!;
    const r2 = applyFindingChanges(r, [{ id: blog.id, userConfirmed: true }]);
    const d2 = rebaseDraft(d, r2);
    expect(d2.fields.find((f) => f.key === 'deadline')!.value).toBe('10 Jan, soft launch');
    expect(d2.fields.find((f) => f.key === 'features')!.value).toContain('confirmed by you');
    expect(d2.questions.some((q) => q.added && q.text === 'Do you have a domain?')).toBe(true);
    expect(d2.questions.find((q) => q.id === d.questions[0]!.id)?.included).toBe(false);
    const dAfterRemove = removeQuestion(d2, d2.questions.find((q) => q.added)!.id);
    expect(dAfterRemove.questions.some((q) => q.added)).toBe(false);
  });

  it('escapes multi-line edits and leading list markers in Markdown and filters blank rows', () => {
    const r = run('Build a website');
    let d = createDraft(r);
    d = editField(d, 'deliverable', 'Website\n- injected item\n> quote');
    const md = briefMarkdown(d, r);
    const outsideFence = md.split(/```+text[\s\S]*?```+/).join('');
    expect(outsideFence).not.toMatch(/^\s*- injected item/m);
    expect(outsideFence).toContain('Website - injected item \\> quote');
    d = {
      ...d,
      checklist: [...d.checklist, { id: 'blank-c', kind: 'feature', text: '   ', original: '   ', open: false, done: false, edited: false, added: true }],
      questions: [...d.questions, { id: 'blank-q', decision: null, tier: null, text: '  ', original: ' ', included: true, edited: false, added: true }],
    };
    const pack = reviewPackMarkdown(d, r);
    expect(pack).not.toMatch(/^- \[ \] \s*$/m);
    expect(pack).not.toMatch(/^\d+\. \s*$/m);
  });

  it('parses [10:15] and Dr. speaker prefixes cleanly and runs 50k chars quickly', () => {
    const r = run('[10:15] Priya: hello\nDr. Priya Nair: build a website');
    expect(r.speakers.map((s) => s.text)).toEqual(['[10:15] Priya:', 'Dr. Priya Nair:']);
    const big = `${'Background studio context without requirements.\n'.repeat(1050)}Build a website with a contact form.`;
    const t0 = performance.now();
    const bigRes = run(big);
    const elapsed = performance.now() - t0;
    expect(bigRes.grounding.ok).toBe(true);
    expect(elapsed).toBeLessThan(1500);
  });

  it('questions message is ready to paste', () => {
    const r = run('Build a modern website quickly');
    const msg = questionsMessage(createDraft(r));
    expect(msg).toMatch(/^Hi, thanks/);
    expect(msg).toContain('1. ');
  });
});
