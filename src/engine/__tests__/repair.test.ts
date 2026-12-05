/**
 * Engine repair regressions (docs/repair/START-HERE.md, Claude rows). Written 5 Dec 2026
 * inside the Round 2 window. Each probe states the facts a person would expect before the
 * engine runs; a quote existing in the request is not enough, the fact must survive into
 * the confirmed brief or checklist.
 */
import { describe, expect, it } from 'vitest';
import {
  analyze, briefMarkdown, briefPlainText, createDraft, editChecklistItem, rebaseDraft, type Finding, type Review,
} from '../index';

const NOW = new Date('2026-12-05T12:00:00+05:30');
const run = (text: string) => analyze(text, { now: NOW });

const confirmedValues = (r: Review) => [
  ...r.brief.map((b) => b.value ?? ''),
  ...r.checklist.filter((c) => !c.open && c.kind !== 'exclusion').map((c) => c.text),
].filter(Boolean);
const confirmedChecklist = (r: Review) => r.checklist.filter((c) => !c.open && c.kind !== 'exclusion').map((c) => c.text);
const live = (r: Review) => r.findings.filter((f) => f.kind !== 'missing');
const status = (r: Review, key: string) => r.decisions.find((d) => d.key === key)!.label;
const spansExact = (r: Review) => live(r).every((f) => f.spans.every((s) => r.request.slice(s.start, s.end) === s.text));

describe('pottery studio: reservation with duration, exclusion, later idea', () => {
  const text = 'We need a website for our pottery studio. Visitors must be able to reserve a wheel for two hours. No online payments. Maybe add a glaze gallery later. Our budget is ₹45,000.';
  const r = run(text);

  it('confirms the reservation with its two-hour duration and traces the whole requirement', () => {
    const f = live(r).find((x) => x.decision === 'features' && x.label === 'confirmed' && /reserve a wheel for two hours/i.test(x.value));
    expect(f).toBeDefined();
    expect(f!.spans.map((s) => s.text).join(' ')).toMatch(/Visitors must be able to reserve a wheel for two hours/);
    expect(confirmedChecklist(r).some((t) => /reserve a wheel for two hours/i.test(t))).toBe(true);
  });

  it('keeps online payments excluded and the gallery out of launch scope', () => {
    expect(live(r).some((f) => f.kind === 'exclusion' && f.label === 'confirmed' && f.value === 'Online payments')).toBe(true);
    expect(confirmedValues(r).some((v) => /gallery/i.test(v))).toBe(false);
    const gallery = live(r).find((f) => /glaze gallery/i.test(f.value));
    expect(gallery?.label).toBe('unclear');
    expect(gallery?.spans[0]?.text).toBe('Maybe add a glaze gallery later');
  });

  it('asks whether the gallery belongs in this release', () => {
    expect(r.questions.some((q) => /glaze gallery/i.test(q.text) && /launch|later|release/i.test(q.text))).toBe(true);
  });

  it('keeps every span exact and the budget confirmed', () => {
    expect(spansExact(r)).toBe(true);
    expect(r.grounding.ok).toBe(true);
    expect(r.brief.find((b) => b.key === 'budget')!.value).toBe('₹45,000');
  });
});

describe('captioned film with a reference website', () => {
  const r = run('Deliver a 75-second film with captions in 1080p. The existing website is for reference only.');

  it('makes the film the deliverable and keeps duration, captions and format', () => {
    const d = r.brief.find((b) => b.key === 'deliverable')!.value ?? '';
    expect(d).toMatch(/75-second film/);
    expect(d).toMatch(/captions/);
    expect(d).toMatch(/1080p/);
  });

  it('treats the reference website as context, not scope', () => {
    expect(confirmedValues(r).some((v) => /^website$/i.test(v))).toBe(false);
    expect(live(r).some((f) => f.decision === 'deliverable' && f.value === 'Website')).toBe(false);
    expect(r.clauses?.find((c) => /for reference only/.test(c.text))?.role).toBe('context');
  });

  it('asks about the film first and drops web-only prompts', () => {
    expect(r.questions[0]!.text).toMatch(/film/);
    expect(r.questions.some((q) => /\bpages?\b|domain|hosting|WordPress|Webflow/i.test(q.text))).toBe(false);
  });
});

describe('warehouse workbook: unfamiliar deliverable and actor ability', () => {
  const r = run('Create an Excel workbook for our warehouse. Each aisle manager must be able to flag damaged cartons.');

  it('confirms the workbook and the flagging requirement', () => {
    expect(r.brief.find((b) => b.key === 'deliverable')!.value).toMatch(/Excel workbook/);
    expect(confirmedChecklist(r).some((t) => /aisle manager/i.test(t) && /flag damaged cartons/i.test(t))).toBe(true);
  });
});

describe('handoff facts: owner and date, approver and condition, strict limit', () => {
  const text = 'Build a website. Mira supplies the product photos by 12 March. Dev signs off after the contact form emails a receipt. Each uploaded photo must be under 2 MB. Launch by 20 March.';
  const r = run(text);

  it('binds Mira, the photos and 12 March as one confirmed responsibility', () => {
    const assets = r.brief.find((b) => b.key === 'assets')!;
    expect(assets.value).toBe('Mira supplies the product photos by 12 March');
    expect(status(r, 'assets')).toBe('confirmed');
    expect(r.checklist.some((c) => c.kind === 'responsibility' && /Mira supplies the product photos by 12 March/.test(c.text))).toBe(true);
  });

  it('keeps the photo date out of the launch deadline', () => {
    expect(r.brief.find((b) => b.key === 'deadline')!.value).toMatch(/^20 March/);
    expect(status(r, 'deadline')).toBe('confirmed');
  });

  it('keeps Dev and the observable sign-off condition together', () => {
    expect(r.brief.find((b) => b.key === 'acceptance')!.value).toMatch(/Dev signs off after the contact form emails a receipt/);
  });

  it('keeps the limit with its object, comparator, value and unit; under excludes exactly 2 MB', () => {
    const f = live(r).find((x) => x.facet === 'constraint')!;
    expect(f.label).toBe('confirmed');
    expect(f.value).toBe('Each uploaded photo must be under 2 MB');
    expect(f.constraint).toEqual({ object: 'uploaded photo', comparator: '<', value: 2, unit: 'MB' });
    expect(r.checklist.some((c) => c.kind === 'constraint' && c.text === 'Each uploaded photo must be under 2 MB')).toBe(true);
  });

  it('carries all three facts into the copied brief', () => {
    const d = createDraft(r);
    for (const out of [briefMarkdown(d, r), briefPlainText(d, r)]) {
      const brief = out.slice(out.search(/## Brief|\nBRIEF\n/));
      expect(brief).toMatch(/Mira supplies the product photos by 12 March/);
      expect(brief).toMatch(/Dev signs off after the contact form emails a receipt/);
      expect(brief).toMatch(/Each uploaded photo must be under 2 MB/);
    }
  });
});

describe('second handoff run: names, dates and limit removed', () => {
  const r = run('Build a website. The product photos will be supplied. Someone signs off after the contact form emails a receipt. Each uploaded photo must be small. Launch soon.');

  it('confirms only stated facts and keeps the rest To be confirmed', () => {
    expect(status(r, 'assets')).toBe('unclear');
    expect(r.brief.find((b) => b.key === 'assets')!.value).toBeNull();
    expect(r.brief.find((b) => b.key === 'deadline')!.value).toBeNull();
    expect(status(r, 'acceptance')).toBe('unclear');
    expect(confirmedValues(r).some((v) => /small|Someone|supplied/i.test(v))).toBe(false);
  });

  it('never drops the vague limit and asks targeted questions', () => {
    const small = live(r).find((f) => /small/.test(f.spans.map((s) => s.text).join(' ')));
    expect(small?.label).toBe('unclear');
    expect(r.questions.some((q) => /photos/i.test(q.text))).toBe(true);
    expect(r.questions.some((q) => /sign/i.test(q.text))).toBe(true);
  });
});

describe('clause roles', () => {
  const r = run('We need a website for our pottery studio. No online payments. Maybe add a glaze gallery later. Is ₹50,000 enough? Our current site is on Wix. The kiosk must sync every night. Our usual handover process must be followed.');
  const role = (re: RegExp) => r.clauses?.find((c) => re.test(c.text))?.role;

  it('labels what each clause is doing', () => {
    expect(role(/We need a website/)).toBe('request');
    expect(role(/No online payments/)).toBe('exclusion');
    expect(role(/glaze gallery/)).toBe('tentative');
    expect(role(/enough/)).toBe('question');
    expect(role(/current site/)).toBe('context');
  });

  it('never lets a definite request with an unfamiliar object disappear', () => {
    // A stated behaviour of the work is kept verbatim as a requirement.
    const kiosk = live(r).find((x) => x.spans.some((s) => s.text === 'The kiosk must sync every night'));
    expect(kiosk?.label).toBe('confirmed');
    expect(kiosk?.value).toBe('The kiosk must sync every night');
    // A definite request the rules cannot map is quoted for review, never dropped.
    const f = live(r).find((x) => x.spans.some((s) => s.text === 'Our usual handover process must be followed'));
    expect(f).toBeDefined();
    expect(f!.label).toBe('unclear');
    expect(f!.kind).toBe('review');
    expect(role(/handover/)).toBe('unresolved');
  });

  it('keeps clause ranges exact', () => {
    for (const c of r.clauses ?? []) expect(r.request.slice(c.start, c.end)).toBe(c.text);
  });
});

describe('ability wording edge cases', () => {
  it('keeps a prohibition negative instead of inverting it', () => {
    const r = run('Build a booking app. Guests must not be able to delete other bookings.');
    const values = live(r).map((f) => f.value);
    expect(values.some((v) => /Guests cannot delete other bookings/.test(v))).toBe(true);
    expect(values.some((v) => /Guests can delete/.test(v))).toBe(false);
  });

  it('splits independent coordinated actions into separate rows', () => {
    const r = run('Build a website for our gym. Members must be able to rent a locker and pay a deposit.');
    const rows = confirmedChecklist(r);
    expect(rows.some((t) => /rent a locker/.test(t) && !/deposit/.test(t))).toBe(true);
    expect(rows.some((t) => /pay a deposit/.test(t))).toBe(true);
  });

  it('demotes a tentative ability to Unclear', () => {
    const r = run('We need a website. Visitors might be able to reserve a wheel.');
    const f = live(r).find((x) => /reserve a wheel/.test(x.value));
    expect(f?.label).toBe('unclear');
  });
});

describe('constraint comparators', () => {
  const c = (t: string): Finding['constraint'] => run(`Build a website. ${t}`).findings.find((f) => f.facet === 'constraint')?.constraint;
  it('maps boundary words to strict or inclusive comparators', () => {
    expect(c('Each photo must be under 2 MB.')?.comparator).toBe('<');
    expect(c('Each photo must be at most 2 MB.')?.comparator).toBe('<=');
    expect(c('Each video should be no more than 90 seconds.')).toEqual({ object: 'video', comparator: '<=', value: 90, unit: 'seconds' });
    expect(c('Every page must load in under 3 seconds.')?.comparator).toBe('<');
    expect(c('Product images must be at least 1200 px wide.')).toMatchObject({ comparator: '>=', value: 1200, unit: 'px' });
  });
  it('does not turn a launch window or a page count into a constraint', () => {
    expect(c('Deliver within 2 weeks.')).toBeUndefined();
    expect(c('No more than 5 pages.')).toBeUndefined();
  });
});

describe('bookstore control stays settled', () => {
  const r = run('We need a four-page website for our bookstore: Home, Catalogue, Events and Contact. Customers should be able to reserve a book for pickup. No online payments. We will provide all text and photos. Launch by 15 February 2027. Budget is ₹50,000.');
  it('settles at least the seven baseline decisions and keeps the pickup reservation', () => {
    expect(r.readiness.confirmed).toBeGreaterThanOrEqual(7);
    for (const k of ['deliverable', 'pages', 'exclusions', 'content', 'assets', 'deadline', 'budget']) expect(status(r, k)).toBe('confirmed');
    expect(confirmedChecklist(r).some((t) => /reserve a book for pickup/.test(t))).toBe(true);
  });
});

describe('original example is unchanged', () => {
  const r = run('Build a modern website quickly');
  it('keeps Website, both vague words, and deadline then pages first', () => {
    expect(r.readiness.confirmed).toBe(1);
    expect(r.questions[0]!.decision).toBe('deadline');
    expect(r.questions[1]!.decision).toBe('pages');
    expect(r.clauses?.[0]?.role).toBe('request');
  });
});

describe('draft edits stay attached to the right item after reanalysis', () => {
  it('does not move an edit onto a different item when the request changes', () => {
    const a = run('Build a website with a contact form.');
    const item = a.checklist.find((c) => c.text === 'Contact form')!;
    const edited = editChecklistItem(createDraft(a), item.id, 'Contact form with file attachment');
    // Same request: the edit is kept.
    expect(rebaseDraft(edited, a).checklist.find((c) => c.id === item.id)!.text).toBe('Contact form with file attachment');
    // Changed request: positions shift and a different item could reuse the id; the edit must not land on it.
    const b = run('Build a website with a blog and a contact form.');
    const rebased = rebaseDraft(edited, b);
    expect(rebased.checklist.find((c) => c.original === 'Blog')!.text).toBe('Blog');
    expect(rebased.checklist.find((c) => c.original === 'Contact form')!.text).toBe('Contact form with file attachment');
  });
});

describe('fixes found by the first independent request set', () => {
  it('splits an exclusion into the things actually ruled out', () => {
    const r = run('I need an Excel sheet for my flats. Please don\'t add any macros or GST calculations. No membership prices in it please.');
    const ex = live(r).filter((f) => f.kind === 'exclusion' && f.label === 'confirmed').map((f) => f.value);
    expect(ex).toEqual(expect.arrayContaining(['Macros', 'GST calculations', 'Membership prices']));
    const inScope = [...r.brief.filter((b) => b.key !== 'exclusions').map((b) => b.value ?? ''), ...confirmedChecklist(r)];
    expect(inScope.some((v) => /macros|GST|membership/i.test(v))).toBe(false);
  });

  it('keeps "No online payments" as the known lexicon value', () => {
    const r = run('Build a website. No online payments.');
    expect(live(r).find((f) => f.kind === 'exclusion')?.value).toBe('Online payments');
  });

  it('keeps a sign-off and the condition split off by "but" together', () => {
    const r = run('We need a mobile app. Dr. Rao will approve the final design, but only after the booking flow is tested on 5 real phones.');
    expect(r.brief.find((b) => b.key === 'acceptance')!.value).toBe('Dr. Rao will approve the final design, but only after the booking flow is tested on 5 real phones');
  });

  it('reads owners named with a team or a title, and an object that is both text and images', () => {
    const a = run('We need a 60 second explainer video. Rajesh from our sales team will share the script and logo files by 20 December.');
    expect(status(a, 'content')).toBe('confirmed');
    expect(status(a, 'assets')).toBe('confirmed');
    const b = run('We require a training deck of 25 slides. HR manager Meena will give the safety photos by 3 February.');
    expect(b.brief.find((x) => x.key === 'assets')!.value).toBe('HR manager Meena will give the safety photos by 3 February');
  });

  it('reads the work as subject: parts it must include and behaviour it must have', () => {
    const r = run('I need an Excel sheet. It should have one tab per flat and a summary tab with the total rent collected.');
    expect(confirmedChecklist(r)).toEqual(expect.arrayContaining(['One tab per flat', 'Summary tab with the total rent collected']));
    const app = run('We need a mobile app. The app should send a reminder message the evening before.');
    expect(confirmedChecklist(app)).toContain('The app should send a reminder message the evening before');
    expect(app.brief.find((x) => x.key === 'deadline')!.value).toBeNull();
  });

  it('reads "for patients to ..." and "where customers can ..." abilities and keeps an offset out of the deadline', () => {
    const r = run('We need a mobile app for patients to book appointments and cancel them up to 2 hours before the slot.');
    expect(confirmedChecklist(r).some((t) => /cancel them up to 2 hours before the slot/.test(t))).toBe(true);
    expect(r.brief.find((x) => x.key === 'deadline')!.value).toBeNull();
    const w = run('We need a website where customers can place pre-orders for cakes online.');
    expect(confirmedChecklist(w).some((t) => /Customers can place pre-orders for cakes online/.test(t))).toBe(true);
  });

  it('treats "our current one" as context so its page count does not conflict', () => {
    const r = run('We need a printed brochure. A5 size, 8 pages. Our current one is 4 pages, just so you know.');
    expect(r.brief.find((x) => x.key === 'pages')!.value).toBe('8 pages');
    expect(status(r, 'pages')).toBe('confirmed');
  });

  it('never turns "let me" or "us" into an actor', () => {
    const r = run('We need a brochure. Let me ask Karan.');
    expect(live(r).some((f) => /^(?:Me|Us) can/.test(f.value))).toBe(false);
  });

  it('reads a rate as a rate, not a date', () => {
    const r = run('Build an app. Farmers must be able to book a tractor by the hour.');
    expect(r.brief.find((x) => x.key === 'deadline')!.value).toBeNull();
  });
});

describe('fixes found by the second independent request set', () => {
  it('never turns a handoff date into the launch deadline', () => {
    for (const t of [
      'Chef Marco gives the dish descriptions by 3 March.',
      'Meera from the studio will send the jingle file by 9 Nov.',
      'Dev from our IT team will send the export by 2 Dec.',
      'Ms. Kavita Rao (Finance) shall supply the audited financial tables by 20 February 2027.',
    ]) {
      const r = run(`We need a menu card. ${t}`);
      expect(r.brief.find((b) => b.key === 'deadline')!.value, t).toBeNull();
      expect(r.checklist.some((c) => c.kind === 'responsibility'), t).toBe(true);
    }
    const both = run('Please build a website. Photos will be shared by 20 Dec and the site must be live by 10 Jan.');
    expect(both.brief.find((b) => b.key === 'deadline')!.value).toMatch(/^10 Jan/);
  });

  it('reads exclusions written as "are excluded from the scope" and in Hinglish', () => {
    const a = run('Typeset our annual report. Photography and translation are excluded from the scope of this tender.');
    const ex = live(a).filter((f) => f.kind === 'exclusion' && f.label === 'confirmed').map((f) => f.spans[0]!.text);
    expect(ex).toEqual(expect.arrayContaining(['Photography', 'translation']));
    expect(live(a).some((f) => f.value === 'Multiple languages' && f.label === 'confirmed' && f.kind !== 'exclusion')).toBe(false);
    const b = run('We want a mobile app. online payment nahi chahiye.');
    expect(live(b).some((f) => f.kind === 'exclusion' && f.value === 'Online payments')).toBe(true);
  });

  it('keeps a partner\'s "I still think we should add" tentative', () => {
    const r = run('We need the website redesigned. I still think we should add a client login portal.');
    expect(live(r).some((f) => f.value === 'User login and accounts' && f.label === 'confirmed')).toBe(false);
  });

  it('does not confirm familiar features named in a reference clause', () => {
    const r = run('We want a mobile app. Our old WhatsApp catalogue is running, that is just for reference. Our CRM export has 48,000 rows.');
    expect(live(r).some((f) => /WhatsApp|CRM/.test(f.value) && f.label === 'confirmed')).toBe(false);
  });

  it('splits task instructions into rows and ignores messages to the builder', () => {
    const r = run('Please dedupe on email and standardise phone numbers to +91 format. Send me a quote. Email me if you have questions.');
    expect(confirmedChecklist(r)).toEqual(expect.arrayContaining(['Dedupe on email', 'Standardise phone numbers to +91 format']));
    expect(confirmedValues(r).some((v) => /quote|questions/i.test(v))).toBe(false);
  });

  it('reads limits without a modal, listed deliverables, a delivery format and "X only"', () => {
    const a = run('Need a landing page for my gym. max 5 sections.');
    expect(live(a).find((f) => f.facet === 'constraint')?.constraint).toMatchObject({ comparator: '<=', value: 5, unit: 'sections' });
    const b = run('Menu card for our cafe. 40 dishes max, English only.');
    expect(live(b).find((f) => f.facet === 'constraint')?.constraint).toMatchObject({ comparator: '<=', value: 40 });
    expect(confirmedChecklist(b)).toContain('English only');
    const c = run('Typeset our annual report. Deliverables shall be a print-ready PDF and the editable InDesign files.');
    expect(c.brief.find((x) => x.key === 'deliverable')!.value).toMatch(/Print-ready PDF.*Editable InDesign files/);
    const d = run('Edit my 6 podcast episodes. Deliver as MP3 at 320 kbps.');
    expect(confirmedChecklist(d)).toContain('Deliver as MP3 at 320 kbps');
  });

  it('keeps the actor across a list split by a comma', () => {
    const r = run('We want a mobile app. Customer should be able to browse items, add to cart and order for home delivery.');
    expect(confirmedChecklist(r)).toEqual(expect.arrayContaining(['Customer can browse items', 'Customer can order for home delivery']));
  });
});
