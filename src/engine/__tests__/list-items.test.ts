/**
 * Listed requirements no lexicon entry knows (Round 3: the largest group of silently dropped launch requirements on
 * dev set L). New wording only; the dev-set sentences are scored by gates/finals/score-phase.mjs, not tested here.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';
import { verifyGrounding } from '../build';
import type { Finding } from '../types';

const NOW = new Date('2026-12-11T10:00:00+05:30');
const run = (t: string) => analyze(t, { now: NOW });
const on = (f: Finding) => !f.dismissed && f.kind !== 'missing';
const values = (t: string, pred: (f: Finding) => boolean) => run(t).findings.filter((f) => on(f) && pred(f)).map((f) => f.value);

describe('requirement lists after a firm introducer', () => {
  it('"For the first release:" lists confirmed launch items, pages by their head word', () => {
    const text = 'Gym website. For the first release: membership card scanner, class waitlist, and a trainer rota page.';
    const r = run(text);
    const got = r.findings.filter((f) => on(f) && f.label === 'confirmed' && f.relation?.phase !== 'later');
    expect(got.map((f) => f.value)).toEqual(expect.arrayContaining(['Class waitlist', 'Trainer rota page']));
    expect(got.find((f) => f.value === 'Trainer rota page')!.decision).toBe('pages');
    expect(verifyGrounding(text, r.findings, r.brief).ok).toBe(true);
  });

  it('"Phase 2:" lists later items, not launch scope', () => {
    const r = run('Gym website with a class timetable. Phase 2: referral rewards, video library of workouts.');
    const f = r.findings.filter((x) => on(x) && /referral rewards|video library/i.test(x.value));
    expect(f.length).toBe(2);
    expect(f.every((x) => x.relation?.phase === 'later' || x.label !== 'confirmed')).toBe(true);
  });

  it('a negated list is excluded, never confirmed', () => {
    expect(values('Landing page for a homestay. We do not want: pop-up offers, auto-play music.', (f) => f.label === 'confirmed' && f.kind !== 'exclusion' && /pop-up|auto-play/i.test(f.value))).toEqual([]);
  });

  it('a hedged or someone else\'s list is not confirmed', () => {
    expect(values('Tuition site. We might want: a quiz for kids, printable worksheets.', (f) => f.label === 'confirmed' && /quiz|worksheets/i.test(f.value))).toEqual([]);
    expect(values('Tuition site. My cousin says we need: a doubt forum, weekly quizzes.', (f) => f.label === 'confirmed' && /forum|quizzes/i.test(f.value))).toEqual([]);
  });

  it('colours, deadlines, money and people are not list items', () => {
    const t = 'We need it by March, under 50k, and someone to maintain it. We want colours: blue, white and gold.';
    expect(values(t, (f) => f.decision === 'features' || f.decision === 'pages')).toEqual([]);
  });

  it('a 20-element dump is not read as requirements', () => {
    const t = `We need: ${Array.from({ length: 20 }, (_, i) => `sku code ${i + 1}`).join(', ')}.`;
    expect(values(t, (f) => /sku code/i.test(f.value))).toEqual([]);
  });

  it('an element whose tail is a known item keeps its own head ("donation box with UPI")', () => {
    expect(values('NGO site. Must have: donation box with UPI, volunteer hours tracker.', (f) => f.label === 'confirmed')).toEqual(
      expect.arrayContaining(['Volunteer hours tracker']),
    );
  });
});

describe('more list introducers (cross-model read-back; new wording)', () => {
  const confirmedValues = (t: string) => values(t, (f) => f.label === 'confirmed' && f.relation?.phase !== 'later');
  it('"For now just put A, B and a C"', () => {
    expect(confirmedValues('Swimming academy site. For now just put lane timings, coach profiles with medals, and a free assessment slot form.')).toEqual(
      expect.arrayContaining(['Lane timings', 'Coach profiles with medals', 'Free assessment slot form']));
  });
  it('"build a neat site with A, B and C": the list after "with"', () => {
    expect(confirmedValues('For now just build us a neat website with a saree swatch wall, a blouse measurement form, and a direct call button.')).toEqual(
      expect.arrayContaining(['Saree swatch wall', 'Blouse measurement form']));
  });
  it('"Launch website: A, B, C" and "v1 must ship: A, B"', () => {
    expect(confirmedValues('- Launch website: Home showreel, Client logos strip, Enquiry form.')).toEqual(expect.arrayContaining(['Home showreel', 'Client logos strip']));
    expect(confirmedValues('- v1 must ship: recorded Hindi grammar lessons, downloadable worksheet PDFs, and OTP login.')).toEqual(
      expect.arrayContaining(['Recorded Hindi grammar lessons', 'Downloadable worksheet PDFs']));
  });
  it('"Need A, B and C" at the start of a message', () => {
    expect(confirmedValues('Need a catalogue for our brass lamps, a bulk order form, and artisan story cards.')).toEqual(expect.arrayContaining(['Artisan story cards']));
  });
  it('"we have A, B and C" (what exists today) is not a list of requirements', () => {
    expect(values('We have product photos, a logo and old brochures.', (f) => /brochures/i.test(f.value) && f.decision === 'features')).toEqual([]);
  });
});
