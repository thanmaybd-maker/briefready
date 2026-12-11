/**
 * Patterns found by reading the first run of blind set A2 (gates/finals/A2_RESULTS.md, 11 Dec 2026). Every
 * sentence here is new wording, not an A2 sentence, so each fix is tested as a pattern.
 *  - Negation scope: in "I do not want patients writing anything directly on our website", the website is where
 *    the unwanted thing would happen, not the thing ruled out.
 *  - Qualified exclusions: "do not build a custom booking engine" rules out one way of building booking, not
 *    booking, so it must not raise a conflict with an embedded booking tool.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../index';
import { verifyGrounding } from '../build';
import type { Finding, Review } from '../types';

const NOW = new Date('2026-12-11T10:00:00+05:30');
const run = (t: string) => analyze(t, { now: NOW });
const on = (f: Finding) => !f.dismissed && f.kind !== 'missing';
const quoting = (r: Review, words: string) => r.findings.filter((f) => on(f) && f.spans.some((s) => s.text.toLowerCase().includes(words.toLowerCase())));
const excludedQuoting = (r: Review, words: string) =>
  quoting(r, words).filter((f) => f.kind === 'exclusion' && f.label === 'confirmed' && f.value.toLowerCase().includes(words.toLowerCase()));
const conflicts = (r: Review) => r.findings.filter((f) => on(f) && f.kind === 'conflict');

describe('a place named after a negation is not what is ruled out', () => {
  it('"no comments on our website" rules out comments, not the website', () => {
    const r = run('We need a website for our yoga studio with class timings and a contact form. I do not want strangers leaving comments on our website.');
    expect(excludedQuoting(r, 'website')).toEqual([]);
    expect(conflicts(r).filter((f) => /website/i.test(f.value))).toEqual([]);
  });

  it('"nothing shown across the site" keeps the site in scope', () => {
    const r = run('A small site for my bakery with the menu and opening hours. Please do not put my mobile number anywhere across the site.');
    expect(excludedQuoting(r, 'site')).toEqual([]);
  });

  it('"no login for the app" rules out the login, not the app', () => {
    const r = run('Build an app where parents see the school bus location. No login for the app, a shared link per bus is fine.');
    const ruledOut = r.findings.filter((f) => on(f) && f.kind === 'exclusion').map((f) => f.value);
    expect(ruledOut.some((v) => /^login/i.test(v))).toBe(true);
    expect(ruledOut.filter((v) => /^(?:the\s+)?app\b/i.test(v))).toEqual([]);
  });

  it('a plain refusal of the deliverable is still an exclusion', () => {
    const r = run('We are not looking for a website, just a printable menu card for the restaurant.');
    expect(quoting(r, 'website').some((f) => f.kind === 'exclusion')).toBe(true);
  });
});

describe('an exclusion qualified by how it is built does not conflict with the thing itself', () => {
  it('"do not build any custom booking engine" beside an embedded booking tool raises no conflict', () => {
    const text = 'Students book trial classes by paying a small fee. Our last developer wrote a booking engine that kept crashing, so please do not build any custom booking engine this time. Use an existing tool like SimplyBook and embed it on the Book page.';
    const r = run(text);
    expect(conflicts(r).filter((f) => /booking/i.test(f.value))).toEqual([]);
    const x = r.findings.find((f) => on(f) && f.kind === 'exclusion' && /booking/i.test(f.value));
    expect(x?.value).toBe('Custom booking engine');
    expect(verifyGrounding(text, r.findings, r.brief).ok).toBe(true);
  });

  it('"do not build a bespoke booking system" keeps the client\'s words as the exclusion', () => {
    const r = run('Patients book appointments online. Do not build a bespoke booking system for us; we already pay for Practo and you can embed its widget.');
    expect(conflicts(r).filter((f) => /booking/i.test(f.value))).toEqual([]);
  });

  it('"not our own payment gateway" beside online payment links raises no conflict', () => {
    const r = run('Customers pay online through Razorpay payment links. We do not want our own payment gateway.');
    expect(conflicts(r).filter((f) => /payment/i.test(f.value))).toEqual([]);
  });

  it('an unqualified change of mind still raises the conflict', () => {
    const r = run('We want online booking for the salon. Actually, no online booking, people should just call.');
    expect(conflicts(r).length + r.findings.filter((f) => on(f) && f.kind === 'exclusion' && /booking/i.test(f.value)).length).toBeGreaterThan(0);
  });
});

describe('noise the on-device AI used to fill: festival deadlines and visitor posts (A2 clean-case read-back)', () => {
  it('a deadline named by a festival the list did not know is read as the deadline', () => {
    for (const fest of ['Akshaya Tritiya', 'Dhanteras', 'Vishu', 'Guru Nanak Jayanti']) {
      const r = run(`Jewellery catalogue site with weight and price for each piece. Must be live before ${fest}.`);
      // Festival dates move every year, so the deadline is quoted and kept Unclear (as for Diwali) until confirmed.
      const d = r.findings.filter((f) => on(f) && f.decision === 'deadline');
      expect(d.map((f) => f.spans.map((s) => s.text).join(' ')).join(' | '), fest).toContain(fest);
    }
  });

  it('"Need by Diwali" with no subject is the launch deadline; "photos needed by Diwali" is not', () => {
    const r = run('Catalogue website for our ornaments. Need by Diwali.');
    expect(r.findings.filter((f) => on(f) && f.decision === 'deadline').map((f) => f.spans[0]?.text)).toEqual(['by Diwali']);
    const p = run('Catalogue website for our ornaments. Photos needed by Diwali from the shoot.');
    expect(p.findings.filter((f) => on(f) && f.decision === 'deadline' && f.spans.some((s) => /Diwali/.test(s.text)) && f.relation?.milestoneRole === 'launch')).toEqual([]);
  });

  it('"no one posting on our site" is an exclusion the rules state themselves', () => {
    const r = run('Website for our CA firm with services and a contact form. We do not want visitors posting comments or questions publicly.');
    const x = r.findings.filter((f) => on(f) && f.kind === 'exclusion' && f.value === 'Visitor posts and comments');
    expect(x).toHaveLength(1);
  });

  it('visitors posting, wanted, is a feature', () => {
    const r = run('Temple trust site with event photos. Members posting their own stories from the festival would be lovely to have.');
    expect(r.findings.some((f) => on(f) && f.value === 'Visitor posts and comments' && f.kind !== 'exclusion')).toBe(true);
  });
});

describe('critic review C1-C2 (11 Dec): the place guard and build qualifiers stay narrow', () => {
  it('"Do not build it on WordPress" still rules WordPress out', () => {
    for (const p of ['WordPress', 'Wix', 'Shopify']) {
      const r = run(`We need a bakery site. Do not build it on ${p}.`);
      expect(r.findings.some((f) => on(f) && f.kind === 'exclusion' && f.value === p), p).toBe(true);
      expect(r.findings.some((f) => on(f) && f.kind !== 'exclusion' && f.label === 'confirmed' && f.value === p), p).toBe(false);
    }
  });

  it('"our own photos and no blog" is not a qualified exclusion', () => {
    const r = run('We need a website with a blog. Use our own photos and no blog.');
    expect(r.findings.some((f) => on(f) && f.kind === 'exclusion' && /photos and no/i.test(f.value))).toBe(false);
    expect(r.findings.some((f) => on(f) && f.kind === 'conflict' && /blog/i.test(f.value))).toBe(true);
  });
});
