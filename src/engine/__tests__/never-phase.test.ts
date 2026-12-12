/**
 * "never" and phase-2 exclusions (critic audit C4, 12 Dec, inside the Round 3 window). "We never want a blog" was
 * confirmed as a requested blog, the opposite of what the client said, and "never ... even in phase 2" put the blog
 * in the later list too. A thing the client rules out is an exclusion, at launch and later.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';
import { createDraft } from '../draft';
import { laterEntries } from '../phase';
import type { Finding, Review } from '../types';

const NOW = new Date('2026-12-12T09:00:00+05:30');
const on = (f: Finding) => !f.dismissed && f.kind !== 'missing';
const blogConfirmed = (r: Review) => r.findings.some((f) => on(f) && f.label === 'confirmed' && f.kind !== 'exclusion' && f.spans.some((s) => /blog/i.test(s.text)));
const blogExcluded = (r: Review) => r.findings.some((f) => on(f) && f.kind === 'exclusion' && f.spans.some((s) => /blog/i.test(s.text)));

it('separates an explicit permanent exclusion from the language version in a phase list', () => {
  const text = 'For v1 just Home, About, Contact and WhatsApp button. Phase 2 after we raise funds: Razorpay checkout, Hindi version, and customer portal. Definitely never want a blog even in phase 2.';
  const r = analyze(text, { now: NOW });
  const later = laterEntries(createDraft(r), r).map(item => item.value).join(' ');
  expect(later).toMatch(/Hindi/i);
  expect(later).not.toMatch(/blog/i);
  expect(blogExcluded(r)).toBe(true);
  expect(blogConfirmed(r)).toBe(false);
});

it('keeps a hyphenated Phase-2 heading out of the speaker list', () => {
  const r = analyze('I want a website. Phase-2: Hindi version, customer portal.', { now: NOW });
  const later = laterEntries(createDraft(r), r).map(item => item.value).join(' ');
  expect(later).toMatch(/Hindi/i);
  expect(later).toMatch(/portal|web app/i);
});

describe('never rules a thing out', () => {
  it.each([
    'We never want a blog.',
    'Never add a blog.',
    'We will never need a blog.',
    "We don't ever want a blog.",
    'Definitely never want a blog even in phase 2.',
    'We never want a blog, not even in phase 2.',
  ])('%s', (t) => {
    const r = analyze(t, { now: NOW });
    expect(blogConfirmed(r)).toBe(false);
    expect(blogExcluded(r)).toBe(true);
    expect(laterEntries(createDraft(r), r).some((e) => /blog/i.test(JSON.stringify(e)))).toBe(false);
  });

  it('a blog the client does want is still confirmed', () => {
    expect(blogConfirmed(analyze('We want a blog. Never late with posts, we hope!', { now: NOW }))).toBe(true);
  });

  it('a phase-2 list keeps its items as later work', () => {
    const r = analyze('For v1 just Home, About and Contact. Phase 2 after we raise funds: Razorpay checkout and customer portal. Definitely never want a blog even in phase 2.', { now: NOW });
    expect(blogExcluded(r)).toBe(true);
    expect(laterEntries(createDraft(r), r).length).toBeGreaterThanOrEqual(2);
  });
});

describe('a language version is content, and a qualified phase-2 list is still read (critic audit C4)', () => {
  const quotes = (r: Review, re: RegExp) => r.findings.some((f) => on(f) && f.label === 'confirmed' && f.spans.some((s) => re.test(s.text)));

  it('a Hindi version is a content requirement', () => {
    expect(quotes(analyze('We need a Hindi version of the site.', { now: NOW }), /hindi version/i)).toBe(true);
    expect(quotes(analyze('Later we want the site in Hindi too.', { now: NOW }), /hindi/i)).toBe(true);
  });

  it('an English version mentioned as a reference is not a requirement', () => {
    expect(quotes(analyze('The English version of our menu is attached.', { now: NOW }), /english version/i)).toBe(false);
  });

  it('"Phase 2 after we raise funds:" still lists its items as later work', () => {
    const r = analyze('For v1 just Home, About and Contact. Phase 2 after we raise funds: Razorpay checkout, Hindi version, and customer portal.', { now: NOW });
    expect(quotes(r, /hindi version/i)).toBe(true);
    expect(laterEntries(createDraft(r), r).some((e) => /hindi|multiple languages/i.test(e.value))).toBe(true);
  });
});
