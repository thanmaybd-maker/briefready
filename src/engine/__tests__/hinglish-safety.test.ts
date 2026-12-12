/**
 * Critic audit C5 (12 Dec 2026): Hinglish negation, someone else's suggestion and "we'll see later" must never turn
 * into a Confirmed finding, and least of all into the opposite of what the client said.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';
import { verifyGrounding } from '../build';
import type { Finding, Review } from '../types';

const NOW = new Date('2026-12-12T10:00:00+05:30');
const run = (text: string) => analyze(text, { now: NOW });
const live = (r: Review) => r.findings.filter((f) => !f.dismissed);
const confirmed = (r: Review, decision: string, re: RegExp) =>
  live(r).filter((f) => f.label === 'confirmed' && f.decision === decision && f.kind !== 'exclusion' && re.test(f.value));
const exclusions = (r: Review, re: RegExp) => live(r).filter((f) => f.kind === 'exclusion' && f.label === 'confirmed' && re.test(f.value));
const tension = (r: Review, id: string) => live(r).find((f) => f.kind === 'tension' && f.dependency === id);
const quotes = (f: Finding | undefined) => (f ? f.spans.map((s) => s.text).join(' | ') : '');

const AUDIT_C5 =
  'Bhai website chahiye clinic ke liye. Mere cousin ne bola chatbot lagwa lo, dekh lenge baad mein. Budget abhi fix nahi hai, shayad 35k-45k ya kam. Payment gateway mat lagana. Patients apni purani prescriptions download kar sakein, lekin koi login ya account nahi hona chahiye.';

describe('Hinglish safety (critic audit C5)', () => {
  it.each(['Koi login nahi, please.', 'Patients apni purani prescriptions download kar sakein bina login ke.'])('does not demand a login that was ruled out: %s', line => {
    const r = run('Need a website. ' + line);
    expect(confirmed(r, 'features', /login|accounts/i)).toEqual([]);
    expect(exclusions(r, /login/i).length).toBeGreaterThan(0);
  });
  it('keeps a family suggestion tentative and a declined login out of scope', () => {
    const r = run('Clinic website chahiye. Meri behen ne bola chatbot laga do, baad mein dekhenge. Login nahi chahiye.');
    expect(confirmed(r, 'features', /chatbot|login|dekhenge/i)).toEqual([]);
    expect(exclusions(r, /login/i)).toHaveLength(1);
  });

  it('reads the audit request without confirming anything the client did not decide', () => {
    const r = run(AUDIT_C5);
    // "dekh lenge" means "we'll see": it is never a feature.
    expect(live(r).filter((f) => /dekh/i.test(f.value))).toEqual([]);
    // A cousin's suggestion followed by "we'll see later" is not the client's decision.
    expect(confirmed(r, 'features', /chatbot/i)).toEqual([]);
    expect(live(r).some((f) => /chatbot/i.test(f.value))).toBe(true);
    // "koi login ya account nahi hona chahiye" rules login out; it must never confirm it.
    expect(confirmed(r, 'features', /login|account/i)).toEqual([]);
    expect(exclusions(r, /login|account/i).length).toBeGreaterThanOrEqual(1);
    // "abhi fix nahi hai, shayad ..." is not a fixed budget.
    expect(live(r).filter((f) => f.decision === 'budget' && f.label === 'confirmed')).toEqual([]);
    // What already worked keeps working.
    expect(exclusions(r, /payment/i).length).toBe(1);
    // Downloading old prescriptions needs a way to know the patient, and the client ruled accounts out.
    const t = tension(r, 'accounts');
    expect(quotes(t)).toMatch(/prescriptions/);
    expect(quotes(t)).toMatch(/login/);
    expect(verifyGrounding(AUDIT_C5, r.findings, r.brief).ok).toBe(true);
  });

  it.each([
    ['nahi hona chahiye', 'Website chahiye, blog nahi hona chahiye.'],
    ['ki zaroorat nahi', 'Website chahiye. Blog ki zaroorat nahi.'],
    ['nahi banana', 'Website chahiye, blog nahi banana.'],
  ])('a Hinglish negation after the item rules it out (%s)', (_label, text) => {
    const r = run(text);
    expect(confirmed(r, 'features', /blog/i)).toEqual([]);
    expect(exclusions(r, /blog/i).length).toBe(1);
  });

  it('"X ne bola" is someone else\'s idea, not the client\'s decision', () => {
    const r = run('Website chahiye clinic ke liye. Papa ne kaha online booking bhi chahiye.');
    expect(confirmed(r, 'features', /booking/i)).toEqual([]);
    const b = live(r).find((f) => /booking/i.test(f.value));
    expect(b?.label).toBe('unclear');
  });

  it('"dekhte hain" after an item leaves it open and is never an item itself', () => {
    const r = run('Website chahiye with gallery. Chatbot ka dekhte hain baad mein.');
    expect(live(r).filter((f) => /dekh/i.test(f.value))).toEqual([]);
    expect(confirmed(r, 'features', /gallery/i).length).toBe(1);
    const chat = live(r).filter((f) => /chatbot/i.test(f.value));
    expect(chat.every((f) => f.label !== 'confirmed' || f.relation?.phase === 'later')).toBe(true);
  });

  it('"abhi fix nahi hai" leaves the budget open even without "shayad"', () => {
    const r = run('Website chahiye. Budget abhi fix nahi hai, 40k ke around.');
    expect(live(r).filter((f) => f.decision === 'budget' && f.label === 'confirmed')).toEqual([]);
  });

  it('"logo nahi hai" says the client has no logo: it never rules the logo out', () => {
    const r = run('Website chahiye bakery ke liye. Logo nahi hai, bana do.');
    expect(live(r).filter((f) => f.kind === 'exclusion' && /logo/i.test(f.value))).toEqual([]);
  });

  it('"X chahiye, Y aur Z nahi chahiye" keeps X as a request and rules out Y and Z', () => {
    const r = run('Website chahiye, blog aur shop nahi chahiye.');
    expect(live(r).filter((f) => /chahiye/i.test(f.value))).toEqual([]);
    expect(exclusions(r, /blog/i).length).toBe(1);
    expect(exclusions(r, /shop/i).length).toBe(1);
    expect(live(r).some((f) => f.decision === 'deliverable' && f.label === 'confirmed' && /website/i.test(f.value))).toBe(true);
  });

  it('a plain request with "nahi chahiye" keeps both sides right', () => {
    const r = run('Online booking chahiye, payment gateway nahi chahiye.');
    expect(confirmed(r, 'features', /booking/i).length).toBe(1);
    expect(exclusions(r, /payment/i).length).toBe(1);
  });
});
