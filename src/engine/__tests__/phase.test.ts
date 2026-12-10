/**
 * Round 3 · Improvement 2: launch scope versus later phases. Each test states a pattern (a cue family, a
 * trap, a layout), not one remembered sentence, and checks the engine's answer for it: the item lands in
 * Later or in the launch scope, a trap never becomes Later, and every quote is still exact.
 */
import { describe, expect, it } from 'vitest';
import { analyze, createDraft, laterEntries, moveChecklistItem, scopeOf, verifyGrounding } from '../index';
import { segment } from '../segment';
import type { DecisionKey, Review } from '../types';

const NOW = new Date('2026-12-10T12:00:00+05:30');
const run = (t: string) => analyze(t, { now: NOW });
const laterOf = (r: Review, key?: DecisionKey) =>
  r.brief.flatMap((b) => (!key || b.key === key ? (b.later ?? []).map((l) => l.value) : []));
const launchItems = (r: Review) => r.checklist.filter((c) => !c.open && c.phase !== 'later' && c.kind !== 'exclusion').map((c) => c.text);
const laterItems = (r: Review) => r.checklist.filter((c) => !c.open && c.phase === 'later').map((c) => c.text);
const has = (xs: string[], w: string) => xs.some((x) => x.toLowerCase().includes(w.toLowerCase()));
const launchValue = (r: Review, key: DecisionKey) => r.brief.find((b) => b.key === key)?.value ?? '';

describe('later cues: each family puts the item in Later and keeps it out of the launch scope', () => {
  const cases: [string, string, string][] = [
    ['phase 2', 'Need a website. A blog in phase 2.', 'blog'],
    ['phase two', 'Need a website. A shop in phase two.', 'shop'],
    ['v2', 'Need a website. Blog: v2. Booking at launch.', 'blog'],
    ['second phase', 'Need a website. A blog in the second phase.', 'blog'],
    ['next phase', 'Need a website. Booking for now, a shop in the next phase.', 'shop'],
    ['after launch', 'Need a website. Newsletter signup after launch.', 'newsletter'],
    ['post-launch', 'Need a website. A shop would be post-launch.', 'shop'],
    ['down the line', 'Need a website. A shop down the line.', 'shop'],
    ['eventually', 'Need a website. A shop eventually.', 'shop'],
    ['in future', 'Need a website. A blog in future.', 'blog'],
    ['next year', 'Need a website. A members area next year.', 'login'],
    ['in a few months', 'Need a website. A chatbot in a few months.', 'chatbot'],
    ['not for now', 'Need a website. A shop, not for now.', 'shop'],
    ['not in the first version', 'Need a website. A blog, not in the first version.', 'blog'],
    ['can wait', 'Need a website. Search can wait.', 'search'],
    ['a plain later', 'Website with booking now, and a blog later on.', 'blog'],
  ];
  for (const [name, text, word] of cases) {
    it(`"${name}"`, () => {
      const r = run(text);
      expect(has(laterOf(r), word)).toBe(true);
      expect(has(launchItems(r), word)).toBe(false);
      expect(has(laterItems(r), word)).toBe(true);
      expect(r.grounding.ok).toBe(true);
    });
  }
});

describe('a list governed by one cue keeps one item per entry', () => {
  it('"A and B in phase 2" lists both', () => {
    const r = run('Need a website. A loyalty programme and a blog in phase 2.');
    expect(has(laterOf(r), 'loyalty') && has(laterOf(r), 'blog')).toBe(true);
  });
  it('"A, B and C in phase 2" lists all three, after a launch item', () => {
    const r = run('Need a website. Booking now. A shop, a blog and a chatbot in phase 2.');
    expect(has(launchItems(r), 'booking')).toBe(true);
    for (const w of ['shop', 'blog', 'chatbot']) expect(has(laterOf(r), w)).toBe(true);
    for (const w of ['shop', 'blog', 'chatbot']) expect(has(launchItems(r), w)).toBe(false);
  });
  it('a leading article is not part of a listed value', () => {
    const r = run('Need a website. A loyalty programme and a blog in phase 2.');
    expect(laterOf(r).some((v) => /^(?:a|an|the)\s/i.test(v))).toBe(false);
  });
});

describe('launch cues keep an item in the launch scope', () => {
  it('"at launch" and "for now" stay launch while the other item goes later', () => {
    const r = run('Need a website. Booking at launch, shop later.');
    expect(has(launchItems(r), 'booking')).toBe(true);
    expect(has(laterOf(r), 'shop')).toBe(true);
    expect(has(laterOf(r), 'booking')).toBe(false);
  });
  it('"for now" is launch', () => {
    const r = run('Need a website. Booking for now, a shop in the next phase.');
    expect(has(launchItems(r), 'booking')).toBe(true);
  });
  it('"must have" and "nice to have" split a sentence', () => {
    const r = run('Need a website. Booking is a must have; blog is a nice to have.');
    expect(has(launchItems(r), 'booking')).toBe(true);
    expect(has(launchItems(r), 'blog')).toBe(false);
  });
});

describe('sequences: the first thing is launch, the next thing is later', () => {
  it('"launch with X, then add Y"', () => {
    const r = run('Launch with a booking form, then add a blog.');
    expect(has(launchItems(r), 'booking')).toBe(true);
    expect(has(laterOf(r), 'blog')).toBe(true);
    expect(has(launchItems(r), 'blog')).toBe(false);
  });
  it('"X first, Y later"', () => {
    const r = run('Need a website, booking first, blog later.');
    expect(has(launchItems(r), 'booking')).toBe(true);
    expect(has(laterOf(r), 'blog')).toBe(true);
  });
  it('"start with X and add Y next year"', () => {
    const r = run('Start with a website and add a members area next year.');
    expect(has(launchItems(r), 'website')).toBe(true);
    expect(has(laterOf(r), 'login')).toBe(true);
  });
  it('a longer chain keeps the first step in the launch', () => {
    const r = run('Launch with booking, then blog, then a shop.');
    expect(has(launchItems(r), 'booking')).toBe(true);
    expect(has(laterOf(r), 'blog') && has(laterOf(r), 'shop')).toBe(true);
  });
});

describe('section headings carry scope to the lines under them', () => {
  it('Phase 1 and Phase 2 lists', () => {
    const r = run('Phase 1:\n- Home page\n- Contact form\n\nPhase 2:\n- Blog\n- Shop');
    expect(has(launchItems(r), 'home page') && has(launchItems(r), 'contact form')).toBe(true);
    expect(has(laterOf(r), 'blog') && has(laterOf(r), 'shop')).toBe(true);
    expect(has(launchItems(r), 'blog')).toBe(false);
  });
  it('a blank line ends the section', () => {
    const r = run('Phase 2:\n- Blog\n\nContact form needed.');
    expect(has(laterOf(r), 'blog')).toBe(true);
    expect(has(launchItems(r), 'contact form')).toBe(true);
    expect(has(laterOf(r), 'contact form')).toBe(false);
  });
  it('the next heading ends the section', () => {
    const r = run('Nice to have:\n- Blog\nMust have:\n- Booking');
    expect(has(launchItems(r), 'booking')).toBe(true);
    expect(has(launchItems(r), 'blog')).toBe(false);
  });
  it('Wishlist and Future headings are later', () => {
    expect(has(laterOf(run('Wishlist:\n- Chatbot\n- Blog')), 'chatbot')).toBe(true);
    expect(has(laterOf(run('MVP:\n- Home page\n- Booking\n\nFuture:\n- Blog')), 'blog')).toBe(true);
  });
  it('an MVP list is launch', () => {
    const r = run('MVP:\n- Home page\n- Booking\n\nFuture:\n- Blog');
    expect(has(launchItems(r), 'booking')).toBe(true);
  });
  it('CRLF input gives the same answer as LF', () => {
    const lf = run('Need a website.\nPhase 1:\n- Home page\n- Contact form\n\nPhase 2:\n- Blog\n- Shop\n');
    const crlf = run('Need a website.\r\nPhase 1:\r\n- Home page\r\n- Contact form\r\n\r\nPhase 2:\r\n- Blog\r\n- Shop\r\n');
    expect(laterOf(crlf).sort()).toEqual(laterOf(lf).sort());
    expect(launchItems(crlf).sort()).toEqual(launchItems(lf).sort());
    expect(crlf.grounding.ok).toBe(true);
    for (const f of crlf.findings.filter((x) => x.kind !== 'missing')) {
      for (const s of f.spans) expect(crlf.request.slice(s.start, s.end)).toBe(s.text);
    }
  });
});

describe('traps: these uses of "later" never move an item to Later', () => {
  const traps: [string, string][] = [
    ['"no later than" a date', 'Need a website for the clinic, launch by no later than 20 Dec.'],
    ['"later than the 5th"', 'Need a website. Later than the 5th is too late for launch.'],
    ['an asset to follow later', 'Need a website. Photos to follow later.'],
    ['we will send the logo later', 'Need a website. We will send the logo later.'],
    ['a visitor edits later', 'Need a website. Customers can edit their booking later.'],
    ['save for later', 'Need a website. Customers can save products for later and add a wishlist.'],
    ['a pay later option', 'Need a website with a pay later option.'],
    ['see the later section', 'Need a website. See the later section for pricing.'],
    ['later is fine for the invoice', 'Need a website. Later is fine for the invoice.'],
    ['more on this later in this email', 'Need a website. More on this later in this email.'],
  ];
  for (const [name, text] of traps) {
    it(name, () => {
      const r = run(text);
      expect(laterOf(r)).toEqual([]);
      expect(laterItems(r)).toEqual([]);
      expect(has(launchItems(r), 'website')).toBe(true);
    });
  }
  it('a deadline with "no later than" stays a deadline', () => {
    const r = run('Need a website for the clinic, launch by no later than 20 Dec.');
    expect(launchValue(r, 'deadline')).toContain('20 Dec');
  });
  it('past tense is history, not a plan', () => {
    const r = run('Need a website. We added a blog later on.');
    expect(laterOf(r)).toEqual([]);
    expect(has(launchItems(r), 'blog')).toBe(false);
    expect(r.findings.some((f) => /blog/i.test(f.value) && f.label === 'confirmed' && f.kind === 'item')).toBe(false);
  });
});

describe('field labels are never speakers', () => {
  for (const label of ['Maybe', 'TBD', 'Later', 'Phase 2', 'Nice to have', 'Must have']) {
    it(`"${label}:" at line start is a label`, () => {
      const st = segment(`${label}: a blog`);
      expect(st.speakers.length).toBe(0);
    });
  }
  it('a list of labelled lines scopes each line on its own', () => {
    const r = run('Later: blog\nMaybe: shop\nNice to have: gallery\nMust have: booking');
    expect(has(laterOf(r), 'blog')).toBe(true);
    expect(has(launchItems(r), 'booking')).toBe(true);
    expect(has(launchItems(r), 'shop')).toBe(false);
    expect(has(launchItems(r), 'gallery')).toBe(false);
  });
});

describe('doubt stays doubt: a hedged later is a question, not Later', () => {
  it('"maybe later we add a blog" is unclear with a launch-or-later question', () => {
    const r = run('Need a website. Maybe later we add a blog.');
    expect(laterOf(r)).toEqual([]);
    expect(r.findings.some((f) => /blog/i.test(f.value) && f.label === 'unclear')).toBe(true);
    expect(r.questions.some((q) => /launch/i.test(q.text) && /later/i.test(q.text))).toBe(true);
  });
  it('"not sure if the app is now or later" confirms nothing and lists nothing as Later', () => {
    const r = run('Need a website. Not sure if the app is now or later.');
    expect(laterOf(r)).toEqual([]);
    expect(has(launchItems(r), 'app')).toBe(false);
  });
  it('a nice to have with no firm cue is a question', () => {
    const r = run('Need a website. A blog would be a nice to have.');
    expect(laterOf(r)).toEqual([]);
    expect(r.questions.some((q) => /blog/i.test(q.text))).toBe(true);
  });
  it('a condition on budget is doubt, not a firm phase', () => {
    const r = run('Need a website. Blog if there is budget.');
    expect(laterOf(r)).toEqual([]);
    expect(has(launchItems(r), 'blog')).toBe(false);
  });
});

describe('what later items do to the brief and the readiness', () => {
  it('a later item is not in the launch value or counted in the launch finding ids', () => {
    const r = run('Need a website with booking at launch. A shop and a blog in phase 2.');
    const features = r.brief.find((b) => b.key === 'features')!;
    expect(features.value ?? '').not.toMatch(/shop|blog/i);
    const laterIds = (features.later ?? []).flatMap((l) => l.findingIds);
    expect(laterIds.length).toBeGreaterThan(0);
    for (const id of laterIds) expect(features.findingIds).not.toContain(id);
  });
  it('a decision with later-only evidence stays Missing or Unclear for the launch', () => {
    const r = run('Need a website. A shop in phase 2.');
    const features = r.brief.find((b) => b.key === 'features')!;
    expect(features.value ?? '').toBe('');
    expect(features.value ?? '').toBe('');
    expect(has(laterOf(r, 'features'), 'shop')).toBe(true);
  });
  it('later items do not raise the readiness count', () => {
    const base = run('Need a website with booking at launch.');
    const withLater = run('Need a website with booking at launch. A shop, a blog and a chatbot in phase 2.');
    expect(withLater.readiness.confirmed).toBe(base.readiness.confirmed);
    expect(withLater.readiness.total ?? 12).toBe(base.readiness.total ?? 12);
  });
  it('the same items without any phase wording are counted for the launch', () => {
    const r = run('Need a website with booking, a shop and a blog.');
    expect(has(launchItems(r), 'shop') && has(launchItems(r), 'blog')).toBe(true);
    expect(laterOf(r)).toEqual([]);
  });
  it('exclusions stay exclusions: "no app" is Not included, never Later', () => {
    const r = run('Need a website. No app. A blog in phase 2.');
    expect(has(laterOf(r), 'app')).toBe(false);
    expect(r.checklist.some((c) => c.kind === 'exclusion' && /app/i.test(c.text))).toBe(true);
  });
});

describe('grounding for later items', () => {
  const texts = [
    'Need a website. A blog in phase 2. Newsletter signup after launch.',
    'Phase 1:\n- Home page\n\nPhase 2:\n- Blog\n- Shop',
    'Launch with a booking form, then add a blog.',
    'Need a website with Stripe now and WhatsApp chat in v2.',
  ];
  for (const t of texts) {
    it(`every later item quotes the request exactly: ${JSON.stringify(t).slice(0, 40)}`, () => {
      const r = run(t);
      expect(verifyGrounding(r.request, r.findings, r.brief).ok).toBe(true);
      expect(r.grounding.invented).toBe(0);
      const ids = new Set(r.brief.flatMap((b) => (b.later ?? []).flatMap((l) => l.findingIds)));
      expect(ids.size).toBeGreaterThan(0);
      for (const id of ids) {
        const f = r.findings.find((x) => x.id === id)!;
        expect(f.spans.length).toBeGreaterThan(0);
        for (const s of f.spans) expect(r.request.slice(s.start, s.end)).toBe(s.text);
      }
    });
  }
  it('AI never creates a later item: only rule findings reach brief.later', () => {
    const r = run('Need a website. A blog in phase 2.');
    for (const l of r.brief.flatMap((b) => b.later ?? [])) {
      for (const id of l.findingIds) expect(r.findings.find((f) => f.id === id)?.label).toBe('confirmed');
    }
  });
});

describe('laterEntries and the draft', () => {
  const text = 'Need a website with booking at launch. A shop and a blog in phase 2.';
  it('lists the review later values by decision', () => {
    const r = run(text);
    const e = laterEntries(createDraft(r), r);
    expect(e.map((x) => x.value.toLowerCase()).some((v) => v.includes('shop'))).toBe(true);
    expect(e.every((x) => x.findingIds.length > 0)).toBe(true);
  });
  it('a person moving an item to later adds it; moving it back removes it', () => {
    const r = run('Need a website with booking and a blog.');
    let d = createDraft(r);
    const blog = d.checklist.find((c) => /blog/i.test(c.text))!;
    d = moveChecklistItem(d, blog.id, 'later');
    expect(scopeOf(d.checklist.find((c) => c.id === blog.id)!)).toBe('later');
    expect(laterEntries(d, r).some((e) => /blog/i.test(e.value))).toBe(true);
    d = moveChecklistItem(d, blog.id, 'launch');
    expect(laterEntries(d, r).some((e) => /blog/i.test(e.value))).toBe(false);
  });
  it('moving a review-later item back to launch drops it from the list', () => {
    const r = run(text);
    let d = createDraft(r);
    const shop = d.checklist.find((c) => /shop/i.test(c.text) && c.phase === 'later')!;
    expect(shop).toBeTruthy();
    d = moveChecklistItem(d, shop.id, 'launch');
    expect(laterEntries(d, r).some((e) => /shop/i.test(e.value))).toBe(false);
    expect(laterEntries(d, r).some((e) => /blog/i.test(e.value))).toBe(true);
  });
  it('without a review it falls back to the draft later items', () => {
    const r = run(text);
    const d = createDraft(r);
    expect(laterEntries(d).some((e) => /shop/i.test(e.value))).toBe(true);
  });
  it('no later wording means no later entries', () => {
    const r = run('Need a website with booking and a blog.');
    expect(laterEntries(createDraft(r), r)).toEqual([]);
  });
});

describe('a contrast ends a later cue: "eventually Y, but first X" keeps X in the launch scope', () => {
  const cases: [string, string, string, string][] = [
    ['eventually … but first', 'Eventually we want an app but first the website with a contact page.', 'app', 'website'],
    ['eventually (after the item) … but first', 'We want a mobile app eventually, but first a website with booking.', 'app', 'website'],
    ['down the line … however', 'Down the line an online shop; however we need a website with a gallery first.', 'online', 'website'],
    ['later … but for now', "Later we'd like a blog, but for now only a website with a contact form.", 'blog', 'website'],
  ];
  for (const [name, text, laterWord, launchWord] of cases) {
    it(`"${name}"`, () => {
      const r = run(text);
      expect(has(laterOf(r), laterWord)).toBe(true);
      expect(has(laterOf(r), launchWord)).toBe(false);
      expect(has(launchItems(r), launchWord)).toBe(true);
      expect(r.grounding.ok).toBe(true);
    });
  }

  it('a semicolon list under a later heading still carries the cue to its first item', () => {
    const r = run('Need a website with booking.\nPhase 2: a shop; a blog later too.');
    expect(has(laterOf(r), 'shop')).toBe(true);
    expect(has(launchItems(r), 'shop')).toBe(false);
  });
});
