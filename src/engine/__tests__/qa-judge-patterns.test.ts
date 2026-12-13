/**
 * Patterns from the 13 Dec judge QA pass (gates/qa-judge, unseen synthetic briefs).
 * The sentences here are variants, not the set's own wording, so the fix is tested as a pattern.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';
import { verifyGrounding } from '../build';
import type { Finding, Review } from '../types';

const NOW = new Date('2026-12-13T10:00:00+05:30');
const run = (t: string) => analyze(t, { now: NOW });
const on = (f: Finding) => !f.dismissed && f.kind !== 'missing';
const quoting = (r: Review, words: string) => r.findings.filter((f) => on(f) && f.spans.some((s) => s.text.toLowerCase().includes(words.toLowerCase())));
const launchConfirmed = (r: Review, words: string) => quoting(r, words).some((f) => f.label === 'confirmed' && f.kind !== 'exclusion' && f.relation?.phase !== 'later');
const excluded = (r: Review, words: string) => quoting(r, words).some((f) => f.label === 'confirmed' && f.kind === 'exclusion');
const laterIds = (r: Review) => new Set([
  ...r.checklist.filter((x) => x.phase === 'later').flatMap((x) => x.findingIds),
  ...r.brief.flatMap((b) => (b.later ?? []).flatMap((l) => l.findingIds)),
]);
const grounded = (t: string, r: Review) => expect(verifyGrounding(t, r.findings, r.brief).ok).toBe(true);

describe('a "No" in a markdown table column', () => {
  it('rules the row out instead of confirming it', () => {
    const t = '| Item          | Wanted? |\n|---------------|---------|\n| Contact form  | Yes     |\n| Admin login   | No      |\n| Live chat     | Not needed |';
    const r = run(t);
    expect(launchConfirmed(r, 'login')).toBe(false);
    expect(excluded(r, 'login')).toBe(true);
    expect(excluded(r, 'Live chat')).toBe(true);
    expect(launchConfirmed(r, 'Contact form')).toBe(true);
    grounded(t, r);
  });

  it('keeps a doubtful cell open and shows no pipes in the item name', () => {
    const t = '| Feature   | Status |\n| Blog      | Maybe  |\n| Gallery   | Later  |';
    const r = run(t);
    expect(launchConfirmed(r, 'Blog')).toBe(false);
    expect(r.findings.every((f) => !f.value.includes('|'))).toBe(true);
    grounded(t, r);
  });
});

describe('MoSCoW headings without a colon', () => {
  it('"Won\'t have" rules out the bullets under it', () => {
    const t = '__Must have__\n- Event listings\n\n__Won\'t have__\n- Member forum\n- Live chat';
    const r = run(t);
    expect(launchConfirmed(r, 'forum')).toBe(false);
    expect(excluded(r, 'forum')).toBe(true);
    expect(excluded(r, 'Live chat')).toBe(true);
    grounded(t, r);
  });

  it('"Could have" bullets are not launch scope', () => {
    const t = '**Must have**\n- Contact form\n\n**Could have**\n- Blog';
    const r = run(t);
    expect(launchConfirmed(r, 'Blog')).toBe(false);
    expect(launchConfirmed(r, 'Contact form')).toBe(true);
  });
});

describe('after-launch wording in a clause', () => {
  it.each([
    ['Need a site with a class schedule. After we go live, add a members area.', 'members area'],
    ['Need a site with a class schedule. Once the site is live we want a blog.', 'blog'],
    ['Need a site with a class schedule. A shop is not part of the first release.', 'shop'],
    ['NEED A SITE WITH A CLASS SCHEDULE. PHOTO GALLERY LATER ON.', 'GALLERY'],
  ])('%s', (t, item) => {
    const r = run(t);
    expect(launchConfirmed(r, item)).toBe(false);
    expect(quoting(r, item).some((f) => laterIds(r).has(f.id) || f.relation?.phase === 'later')).toBe(true);
    grounded(t, r);
  });

  it('a title-case name ending in "Later" is still a name', () => {
    const r = run('We run a cafe called Dinner Later and need a menu page.');
    expect(r.findings.some((f) => on(f) && f.relation?.phase === 'later')).toBe(false);
  });
});

describe('a quoted earlier email under a new message', () => {
  it('keeps what only the quoted history asked for open', () => {
    const t = 'Change of plan: a simple site with our address and phone number is enough.\n\nOn Mon, 7 Dec 2026, Sam wrote:\n> We want an online store with a cart and a blog.';
    const r = run(t);
    expect(launchConfirmed(r, 'online store')).toBe(false);
    expect(launchConfirmed(r, 'blog')).toBe(false);
    expect(quoting(r, 'blog').length).toBeGreaterThan(0);
    grounded(t, r);
  });

  it('leaves a forwarded email alone when nothing new was written', () => {
    const r = run('> We want an online store with a cart and a blog.');
    expect(launchConfirmed(r, 'blog')).toBe(true);
  });
});

describe('requirements no lexicon entry knows', () => {
  it('reads every bullet under a heading line', () => {
    const t = 'Scope:\n- Recipe swap board\n- Chef interview series\n- Contact form';
    const r = run(t);
    expect(launchConfirmed(r, 'Recipe swap board')).toBe(true);
    expect(launchConfirmed(r, 'Chef interview series')).toBe(true);
    grounded(t, r);
  });

  it.each([
    ['We need volunteer rostering.', 'volunteer rostering'],
    ['The app needs route planning and an FAQ.', 'route planning'],
    ['Open on 3 March with seat selection and a menu page.', 'seat selection'],
    ['MUST HAVE PARTS FINDER AND A CALL BUTTON.', 'PARTS FINDER'],
  ])('reads the one thing asked for: %s', (t, item) => {
    const r = run(t);
    expect(launchConfirmed(r, item)).toBe(true);
    grounded(t, r);
  });

  it.each([
    'We need more customers.',
    'I want a quote first.',
    'We need it live before Diwali.',
    'We want people to find us on Google.',
  ])('does not turn an outcome into a feature: %s', (t) => {
    const r = run(t);
    expect(r.findings.some((f) => on(f) && f.decision === 'features' && f.label === 'confirmed' && /customers|quote|people/i.test(f.value))).toBe(false);
  });

  it('a Hinglish line that names the thing first and the timing after', () => {
    const t = '[12/12/26, 9:10 am] Asha: website pe gallery chahiye\n[12/12/26, 9:11 am] Asha: home delivery baad mein karenge';
    const r = run(t);
    expect(launchConfirmed(r, 'home delivery')).toBe(false);
    expect(quoting(r, 'home delivery').some((f) => laterIds(r).has(f.id) || f.relation?.phase === 'later')).toBe(true);
    grounded(t, r);
  });
});

describe('a dated addition after the launch date', () => {
  it('is later scope and not a second deadline', () => {
    const t = 'Go live on 5 February with the class timetable. In April we would like to add a video library.';
    const r = run(t);
    expect(launchConfirmed(r, 'video library')).toBe(false);
    expect(r.findings.some((f) => on(f) && f.decision === 'deadline' && f.kind === 'conflict')).toBe(false);
    expect(r.findings.some((f) => on(f) && f.decision === 'deadline' && f.label === 'confirmed' && /February/.test(f.value))).toBe(true);
    grounded(t, r);
  });
});

describe('conflicts between groups and between dates', () => {
  it('ruling login out for guests while the owner logs in is not a conflict', () => {
    const t = 'No login needed for guests. The owner will log in to change the menu.';
    const r = run(t);
    expect(r.findings.some((f) => on(f) && f.kind === 'conflict')).toBe(false);
    grounded(t, r);
  });

  it('the same thing ruled out and asked for by the same group is still a conflict', () => {
    const t = 'We don\'t want customer accounts or logins. Customers must log in to see their past orders.';
    const r = run(t);
    expect(r.findings.some((f) => on(f) && (f.kind === 'conflict' || f.kind === 'tension'))).toBe(true);
  });

  it('an event date the site must be ready for is compared with the stated go-live date', () => {
    const t = 'Please have the site live by 12 March. Our opening party is on 8 March and the site must be ready for the party.';
    const r = run(t);
    expect(r.findings.some((f) => on(f) && f.decision === 'deadline' && f.kind === 'conflict')).toBe(true);
    grounded(t, r);
  });

  it('a launch party date alone is still not a deadline', () => {
    const r = run('We need a portfolio site. Our launch party is on 9 April.');
    expect(r.findings.some((f) => on(f) && f.decision === 'deadline' && f.label === 'confirmed')).toBe(false);
  });
});

describe('a plain login ruled out and asked for under another name', () => {
  it('"No member logins" against "members must sign in to book" is a conflict', () => {
    const t = 'No member logins please. Members must sign in to book a court.';
    const r = run(t);
    expect(r.findings.filter((f) => on(f) && f.kind === 'conflict')).toHaveLength(1);
    grounded(t, r);
  });

  it.each([
    'Guests should be able to change their booking later without creating a login.',
    'The default is no account. We lose donors when forced to sign up.',
    'No social login. Customers must log in with their email.',
  ])('is not raised when nobody asks to log in: %s', (t) => {
    const r = run(t);
    expect(r.findings.some((f) => on(f) && f.kind === 'conflict' && /login|account/i.test(f.value))).toBe(false);
  });
});
