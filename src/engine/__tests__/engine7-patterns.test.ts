/**
 * Patterns found overnight on 8 Dec 2026: by the upgraded adversarial sweep (I6 and I8, text pasted from
 * phones, WhatsApp and Word) and by the first run of blind Set 9 (gates/overnight/set9.json). Every sentence
 * here is new wording, not a Set 9 sentence, so each fix is tested as a pattern rather than as a remembered
 * input.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../index';
import type { DecisionKey, Finding, Review } from '../types';

const NOW = new Date('2026-12-08T10:00:00+05:30');
const run = (t: string) => analyze(t, { now: NOW });
const on = (f: Finding) => !f.dismissed && f.kind !== 'missing';
const quoted = (r: Review, words: string) => r.findings.filter((f) => on(f) && f.spans.some((s) => s.text.toLowerCase().includes(words.toLowerCase())));
const confirmedQuoting = (r: Review, words: string, decision?: DecisionKey) =>
  quoted(r, words).filter((f) => f.label === 'confirmed' && f.kind !== 'exclusion' && (!decision || f.decision === decision));
const excluded = (r: Review, words: string) => quoted(r, words).filter((f) => f.kind === 'exclusion' && f.label === 'confirmed');
const verbatim = (r: Review, text: string) => r.findings.every((f) => f.spans.every((s) => s.doc !== 'request' || text.slice(s.start, s.end) === s.text));

describe('text pasted from phones, WhatsApp and Word reads like typed text (sweep I6, I8)', () => {
  const ZWSP = '​';
  const LRM = '‎';
  const NBSP = ' ';

  it('a zero-width space after the first word does not hide a condition', () => {
    const text = `Need a website for my tailoring unit. If${ZWSP} there is money left, a chatbot.`;
    const r = run(text);
    expect(confirmedQuoting(r, 'chatbot')).toEqual([]);
    expect(verbatim(r, text)).toBe(true);
  });

  it('a direction mark does not hide that someone else had the idea', () => {
    const text = `We need a site for our pickle brand. My${LRM} uncle says we should add a forum.`;
    const r = run(text);
    expect(confirmedQuoting(r, 'forum')).toEqual([]);
  });

  it('a no-break space does not hide a budget condition', () => {
    const r = run(`Landing page for my driving school. If${NBSP}budget allows, add a booking system.`);
    expect(confirmedQuoting(r, 'booking')).toEqual([]);
  });

  it('an iPhone apostrophe ("don’t") still rules the thing out, and quotes stay verbatim', () => {
    const text = 'Website for our printing press, 4 pages. We don’t want a newsletter signup.';
    const r = run(text);
    expect(excluded(r, 'newsletter')).toHaveLength(1);
    expect(verbatim(r, text)).toBe(true);
  });

  it('a quote that spans a curly apostrophe keeps it exactly as the client typed it', () => {
    const text = 'Need a website for Lakshmi’s Tiffin Centre by 12 March.';
    const r = run(text);
    expect(verbatim(r, text)).toBe(true);
    expect(r.findings.some((f) => f.spans.some((s) => s.text.includes('’')))).toBe(r.findings.some((f) => f.spans.some((s) => s.start <= text.indexOf('’') && s.end > text.indexOf('’'))));
  });

  it('a zero-width space inside a negation still rules the thing out', () => {
    const r = run(`Catalogue site for our rice mill. No${ZWSP} forum please.`);
    expect(excluded(r, 'forum')).toHaveLength(1);
  });

  it('quotes never start or end on an invisible character', () => {
    const text = `Hi${ZWSP} I run a florist in Hubli and need a 3-page website${ZWSP} by 12 March.${LRM}`;
    const r = run(text);
    expect(verbatim(r, text)).toBe(true);
    for (const f of r.findings) for (const s of f.spans) {
      expect(s.text.startsWith(ZWSP) || s.text.startsWith(LRM)).toBe(false);
      expect(s.text.endsWith(ZWSP) || s.text.endsWith(LRM)).toBe(false);
    }
  });

  it('a sentence that starts with an emoji keeps its condition or its attribution', () => {
    const a = run('Please build a site for my dental clinic, live by 2nd June. 🔥 If budget allows, add a blog. ✅');
    expect(confirmedQuoting(a, 'blog')).toEqual([]);
    const b = run('We need a website for our steel trading firm. 👍 My co-founder says we should add an admin dashboard.');
    expect(confirmedQuoting(b, 'dashboard')).toEqual([]);
    const c = run('Need a landing page for my yoga studio 😊 no forum please');
    expect(excluded(c, 'forum')).toHaveLength(1);
  });

  it('emoji between sentences change nothing', () => {
    const plain = 'We need a website for our bakery. Maybe a blog later. No online shop.';
    const deco = 'We need a website for our bakery. 🙏 Maybe a blog later. 🔥 No online shop. 👍';
    const sig = (r: Review) => r.findings.filter(on).map((f) => `${f.decision}|${f.kind}|${f.label}`).sort().join(',');
    expect(sig(run(deco))).toBe(sig(run(plain)));
  });
});
