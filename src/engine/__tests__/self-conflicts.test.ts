/**
 * Round 3 · Improvement 3 (A20): a request that asks for something and also rules it out is one Unclear conflict
 * quoting both clauses, never a Confirmed item; consistent requests raise no conflict. Patterns found on the scored A3
 * set (no longer unseen); every test uses new wording.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../index';

const NOW = new Date('2026-12-12T12:00:00+05:30');

type Review = ReturnType<typeof analyze>;
type Finding = Review['findings'][number];

const live = (r: Review) => r.findings.filter((f) => !f.dismissed && f.kind !== 'missing');
const flags = (r: Review) => live(r).filter((f) => f.kind === 'conflict' || f.kind === 'tension');
const quotes = (text: string, f: Finding, phrase: string) => {
  const at = text.indexOf(phrase);
  return at >= 0 && f.spans.some((s) => s.start < at + phrase.length && s.end > at);
};

/** One conflict quotes both phrases, and nothing Confirmed quotes the asked one. */
function expectConflict(text: string, asked: string, ruledOut: string) {
  const r = analyze(text, { now: NOW });
  expect(flags(r).some((f) => quotes(text, f, asked) && quotes(text, f, ruledOut))).toBe(true);
  expect(live(r).some((f) => f.label === 'confirmed' && f.kind === 'item' && quotes(text, f, asked))).toBe(false);
}

describe('a request that asks for something and rules it out', () => {
  it('"keep the whole app free of user accounts" against "each coach must create a personal account"', () => {
    expectConflict(
      'We are building a directory of yoga coaches. Each coach must create a personal account to post their timings. Please keep the whole app free of user accounts, even for coaches.',
      'create a personal account', 'free of user accounts');
  });

  it('"leave session booking out of the app" against "members book sessions in the app"', () => {
    expectConflict(
      'I run a small climbing gym. Members need to book sessions directly in the app. Leave session booking out of the app entirely, because all bookings happen at the front desk.',
      'book sessions directly in the app', 'Leave session booking out of the app');
  });

  it('"upload a photo of the receipt" against "must not accept any file uploads"', () => {
    expectConflict(
      'We need a refund form for our shop. Customers must upload a photo of the receipt before they can submit. For audit reasons the form must not accept any file uploads at all.',
      'upload a photo of the receipt', 'must not accept any file uploads');
  });

  it('"automatically email patients a reminder" against "must never send automated emails to patients"', () => {
    expectConflict(
      'Our clinic is moving to online appointments. Please have the system automatically email patients a reminder the day before. For privacy reasons the system must never send automated emails to patients.',
      'automatically email patients', 'must never send automated emails');
  });

  it('"no user accounts at all" still rules out logging in', () => {
    expectConflict(
      'We need a members page for our choir. There should be no user accounts at all. Members should log in to see the rehearsal notes.',
      'log in', 'no user accounts');
  });
});

describe('consistent requests raise no conflict', () => {
  it('"no registration" leaves signing in with an existing card', () => {
    const text = 'We run a library with existing borrower cards. The app should let borrowers log in with their card number. New borrowers join at the desk, so the app has no registration.';
    const r = analyze(text, { now: NOW });
    expect(flags(r)).toEqual([]);
    expect(live(r).some((f) => f.kind === 'exclusion' && quotes(text, f, 'registration'))).toBe(true);
  });

  it('"no push notifications" leaves order confirmations by SMS', () => {
    const r = analyze('We need an order tracker for our bakery. Please send order confirmations by SMS. We do not want push notifications.', { now: NOW });
    expect(flags(r)).toEqual([]);
  });

  it('payment taken at the shop is not an online payment', () => {
    const text = 'We need an order page for our juice bar. We take payment in the shop when people pick up, so leave card payments out of the site.';
    const r = analyze(text, { now: NOW });
    expect(flags(r)).toEqual([]);
    expect(live(r).some((f) => f.value === 'Online payments' && f.label === 'confirmed' && f.kind === 'item')).toBe(false);
    expect(live(r).some((f) => f.kind === 'exclusion' && quotes(text, f, 'card payments'))).toBe(true);
  });

  it('a first sketch date is a milestone before the final artwork deadline', () => {
    const r = analyze('We need a poster for our dance recital. A first sketch by 3 March 2027 lets us give notes, and the final artwork is due on 10 March 2027.', { now: NOW });
    expect(flags(r)).toEqual([]);
    expect(live(r).some((f) => f.decision === 'deadline' && f.kind === 'item' && f.value.includes('2027-03-10'))).toBe(true);
  });

  it('the day a product hits the shelves is not a second deadline', () => {
    const r = analyze('Our spring candle range hits the shelves on 18 March 2027. For launch week we need eight product photos retouched. Send the final files by 11 March 2027.', { now: NOW });
    expect(flags(r)).toEqual([]);
    expect(live(r).some((f) => f.decision === 'deadline' && f.kind === 'item' && f.value.includes('2027-03-11'))).toBe(true);
  });

  it('"whenever" before someone the product serves names a trigger, not open timing', () => {
    const r = analyze('We need a simple help desk for our store. Please text the manager whenever a customer leaves a bad review.', { now: NOW });
    expect(live(r).some((f) => f.decision === 'deadline' && /whenever/i.test(f.value))).toBe(false);
    const open = analyze('We need a simple help desk for our store. Build it whenever you can.', { now: NOW });
    expect(live(open).some((f) => f.decision === 'deadline' && f.kind === 'vague' && /whenever/i.test(f.value))).toBe(true);
  });
});

describe('guards', () => {
  it('"free of charge" is not an exclusion', () => {
    const r = analyze('We need a landing page for our free workshop. Entry is free of charge for students.', { now: NOW });
    expect(r.findings.some((f) => f.kind === 'exclusion' && /charge/i.test(f.value))).toBe(false);
  });

  it('a client who will upload photos later does not ask for a file-upload feature', () => {
    const r = analyze('We need a gallery website for our studio. I will upload the photos to Google Drive later.', { now: NOW });
    expect(r.findings.some((f) => f.value === 'File uploads' && f.label === 'confirmed')).toBe(false);
  });

  it('a client who will create an account for the builder does not ask for user accounts', () => {
    const r = analyze('We need a portfolio website. I will create an account for you on our hosting.', { now: NOW });
    expect(r.findings.some((f) => f.value === 'User login and accounts' && f.label === 'confirmed')).toBe(false);
  });

  it('asking for automatic emails alone is a confirmed item, not a conflict', () => {
    const text = 'We need a booking site for our salon. Please automatically email customers a confirmation after they book.';
    const r = analyze(text, { now: NOW });
    expect(flags(r)).toEqual([]);
    expect(live(r).some((f) => f.label === 'confirmed' && f.kind === 'item' && quotes(text, f, 'automatically email customers'))).toBe(true);
  });
});
