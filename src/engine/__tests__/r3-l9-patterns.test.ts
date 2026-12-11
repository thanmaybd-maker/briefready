/**
 * Patterns from reading the first run of the cross-model blind sets (gates/finals/GEMINI_RESULTS.md, 11 Dec 2026).
 * New wording only: no Gemini sentence is used here.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';
import { verifyGrounding } from '../build';
import type { Finding, Review } from '../types';

const NOW = new Date('2026-12-11T10:00:00+05:30');
const run = (t: string) => analyze(t, { now: NOW });
const on = (f: Finding) => !f.dismissed && f.kind !== 'missing';
const tensions = (r: Review, id?: string) => r.findings.filter((f) => f.kind === 'tension' && f.dependency && !f.dismissed && (!id || f.dependency === id));
const quoting = (r: Review, words: string) => r.findings.filter((f) => on(f) && f.spans.some((s) => s.text.toLowerCase().includes(words.toLowerCase())));

describe('implied conflicts the rules did not know', () => {
  it('alerts sent to people whose number or email the site may not collect', () => {
    const t = 'Parents should get an SMS reminder the evening before every fee due date. For privacy, the enquiry form must not collect any mobile number or email address.';
    const r = run(t);
    expect(tensions(r, 'contact-alerts')).toHaveLength(1);
    expect(verifyGrounding(t, r.findings, r.brief).ok).toBe(true);
  });

  it('alerts through a group people join themselves need no collected numbers', () => {
    expect(tensions(run('Members get match reminders in a WhatsApp group they join themselves. The site must not collect any phone numbers.'), 'contact-alerts')).toEqual([]);
  });

  it('live prices updating automatically against an app that must run fully offline', () => {
    const r = run('Traders must see live wholesale onion rates updating automatically all day. The app has to work 100% offline in the market yard.');
    expect(tensions(r, 'offline-live')).toHaveLength(1);
  });

  it('embedded videos and a map against "zero third-party scripts, no external iframes"', () => {
    const r = run('On the projects page, embed our YouTube site-visit videos and an interactive Google Maps pin. Security rule: zero third-party scripts and no external iframes.');
    expect(tensions(r, 'third-party-script')).toHaveLength(1);
  });

  it('a date locked for every visitor against state kept only in each visitor\'s browser', () => {
    const r = run('When a customer reserves the banquet hall for a date, that date must be locked for every other visitor so nobody can double-book it. Do not set up any database or server; keep bookings in each visitor\'s own browser storage.');
    expect(tensions(r, 'shared-state')).toHaveLength(1);
  });
});

describe('clean near-misses stay quiet', () => {
  it('languages offered on the phone are not site content', () => {
    expect(tensions(run('Keep the whole site in English only. Add a line in the footer saying Kannada and Tamil help is available on phone.'), 'second-language')).toEqual([]);
  });
});

describe('routing from the read-back', () => {
  it('a microsite is the deliverable', () => {
    expect(run('We are commissioning a small product microsite for our new pressure cooker.').findings.some((f) => on(f) && f.decision === 'deliverable')).toBe(true);
  });

  it('a CRM pipeline by brand is an integration', () => {
    expect(quoting(run('Every enquiry from the site must land in our Pipedrive sales pipeline automatically.'), 'Pipedrive').some((f) => f.decision === 'integrations')).toBe(true);
  });

  it('"Zero X or Y anywhere" rules them out', () => {
    const r = run('Clean catalogue site. Zero cart buttons or public price tags anywhere.');
    expect(r.findings.some((f) => on(f) && f.label === 'confirmed' && f.kind !== 'exclusion' && /cart/i.test(f.value))).toBe(false);
  });

  it('photo shots and a vector emblem handed over are assets', () => {
    const r = run('Our photographer has put 25 product shots in a Drive folder along with the vector emblem file.');
    expect(r.findings.some((f) => on(f) && f.decision === 'assets')).toBe(true);
  });

  it('someone typing the text by a date is a content handover, not the launch deadline', () => {
    const r = run('Website for our tuition centre. Mehta Sir will type all the chapter summaries in Google Docs by Friday. Must be live before 20 January.');
    expect(r.findings.filter((f) => on(f) && f.decision === 'deadline' && f.kind === 'conflict')).toEqual([]);
    expect(r.findings.some((f) => on(f) && f.decision === 'content')).toBe(true);
  });
});

describe('chat headers with the business in brackets', () => {
  it('"[date] Name (Business):" is a speaker prefix, never quoted as a requirement', () => {
    const t = "[10/12/26, 5:15 pm] Revathi Ma'am (Swara Music School): Namaste, we want a website with batch timings.\n[10/12/26, 5:16 pm] Revathi Ma'am (Swara Music School): No online fee payment.";
    const r = run(t);
    expect(r.findings.filter((f) => on(f) && f.spans.some((s) => /Swara Music School\)/.test(s.text)))).toEqual([]);
    expect(verifyGrounding(t, r.findings, r.brief).ok).toBe(true);
  });

  it('a field label with a bracket is still a label', () => {
    expect(run('Website for a gym.\nBudget (approx): 50k').findings.some((f) => on(f) && f.decision === 'budget')).toBe(true);
  });
});
