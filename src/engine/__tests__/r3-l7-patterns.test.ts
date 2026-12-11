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
