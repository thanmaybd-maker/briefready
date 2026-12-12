/**
 * Round 3 · Improvement 3 (A23, KF-50): a tentative or relayed exclusion ("Legal says the system must never send
 * automated emails") against a request for the same thing is a conflict to ask about, not a Confirmed request next
 * to an Unclear exclusion. Tests use new wording.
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

describe('a relayed or tentative exclusion against a request for the same thing', () => {
  it('"our lawyer says the app must never send automated emails" against "automatically email members"', () => {
    const text = 'We need a members app for our gym. Please have it automatically email members a receipt after each visit. Our lawyer says the app must never send automated emails to members.';
    const r = analyze(text, { now: NOW });
    expect(flags(r).some((f) => quotes(text, f, 'automatically email members') && quotes(text, f, 'never send automated emails'))).toBe(true);
    expect(live(r).some((f) => f.label === 'confirmed' && f.kind === 'item' && quotes(text, f, 'automatically email members'))).toBe(false);
  });

  it('"maybe no login" against "members log in to see their plans"', () => {
    const text = 'We need a small site for our gym. Maybe no login for now. Members should log in to see their workout plans.';
    const r = analyze(text, { now: NOW });
    expect(flags(r).some((f) => quotes(text, f, 'log in') && quotes(text, f, 'no login'))).toBe(true);
  });
});

describe('guards', () => {
  it('a tentative exclusion alone raises nothing', () => {
    const r = analyze('We need a recipe website. Maybe we do not need a blog.', { now: NOW });
    expect(flags(r)).toEqual([]);
  });

  it('a tentative exclusion next to an unrelated request raises nothing', () => {
    const r = analyze('We need a recipe website with a photo gallery. Maybe we do not need a blog.', { now: NOW });
    expect(flags(r)).toEqual([]);
  });
});
