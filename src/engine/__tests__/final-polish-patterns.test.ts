/**
 * Final polish regression tests closing remaining open items from gates/qa-judge/QA_JUDGE.md:
 * - KF-60a: unpunctuated Hinglish chat lines ending in Hindi/Hinglish verbs stay separate lines
 * - KF-60b: bare v2: headings and Stretch goal for v2: route items to Later rather than Unclear
 * - Wishlist feature vs wishlist heading/bullet classification
 * - Zero unbounded lookbehinds across src/engine/*.ts
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';
import { verifyGrounding } from '../build';
import { createDraft } from '../draft';
import { laterEntries } from '../phase';
import type { Finding, Review } from '../types';

const NOW = new Date('2026-12-13T10:00:00+05:30');
const run = (t: string) => analyze(t, { now: NOW });
const on = (f: Finding) => !f.dismissed && f.kind !== 'missing';
const quoting = (r: Review, words: string) =>
  r.findings.filter((f) => on(f) && f.spans.some((s) => s.text.toLowerCase().includes(words.toLowerCase())));
const launchConfirmed = (r: Review, words: string) =>
  quoting(r, words).some((f) => f.label === 'confirmed' && f.kind !== 'exclusion' && f.relation?.phase !== 'later');
const excluded = (r: Review, words: string) =>
  quoting(r, words).some((f) => f.label === 'confirmed' && f.kind === 'exclusion');
const laterValues = (r: Review) => laterEntries(createDraft(r), r).map((e) => e.value.toLowerCase());
const grounded = (t: string, r: Review) => {
  expect(verifyGrounding(t, r.findings, r.brief).ok).toBe(true);
  for (const f of r.findings) {
    for (const s of f.spans) {
      expect(t.slice(s.start, s.end)).toBe(s.text);
    }
  }
};

describe('KF-60a: unpunctuated Hinglish chat lines without timestamps', () => {
  const lf = [
    'bhai website pe menu aur table booking chahiye abhi',
    'online delivery baad mein karenge',
    'app nahi chahiye',
    'shayad ek blog bhi',
  ].join('\n');

  it.each([
    ['LF', lf],
    ['CRLF', lf.replace(/\n/g, '\r\n')],
  ])('keeps Launch vs Later separate across %s line breaks', (_label, text) => {
    const r = run(text);
    const later = laterValues(r);

    expect(launchConfirmed(r, 'booking')).toBe(true);
    expect(later.some((v) => v.includes('booking'))).toBe(false);

    expect(launchConfirmed(r, 'online delivery')).toBe(false);
    expect(later.some((v) => v.includes('online delivery'))).toBe(true);

    expect(excluded(r, 'app')).toBe(true);

    const blogFindings = quoting(r, 'blog');
    expect(blogFindings.some((f) => f.label === 'unclear' && f.kind === 'hedge')).toBe(true);
    expect(launchConfirmed(r, 'blog')).toBe(false);

    grounded(text, r);
  });
});

describe('KF-60b & wishlist: Launch feature vs v2/Later headings', () => {
  it('confirms wishlist and gift cards as Launch features when requested for an online store', () => {
    const t = 'Must have: online store, wishlist, gift cards.';
    const r = run(t);
    const later = laterValues(r);

    expect(launchConfirmed(r, 'online store')).toBe(true);
    expect(launchConfirmed(r, 'wishlist')).toBe(true);
    expect(launchConfirmed(r, 'gift cards')).toBe(true);
    expect(later).toHaveLength(0);
    grounded(t, r);
  });

  it('routes bulleted items under bare "v2:" to Later (including "- wishlist")', () => {
    const t = 'For the MVP we need: product listing, a shopping cart.\nv2:\n- wishlist\n- gift cards';
    const r = run(t);
    const later = laterValues(r);

    expect(launchConfirmed(r, 'wishlist')).toBe(false);
    expect(launchConfirmed(r, 'gift cards')).toBe(false);
    expect(later).toContain('wishlist');
    expect(later).toContain('gift cards');
    grounded(t, r);
  });

  it('routes inline "v2: wishlist and gift cards." to Later', () => {
    const t = 'For the MVP we need: product listing.\nv2: wishlist and gift cards.';
    const r = run(t);
    const later = laterValues(r);

    expect(launchConfirmed(r, 'wishlist')).toBe(false);
    expect(launchConfirmed(r, 'gift cards')).toBe(false);
    expect(later).toContain('wishlist');
    expect(later).toContain('gift cards');
    grounded(t, r);
  });

  it('routes "Stretch goal for v2: wishlist and gift cards." to Later (QL-01)', () => {
    const t =
      'Hi there,\n\nFor the MVP we need: product listing, a shopping cart and Razorpay checkout.\nStretch goal for v2: wishlist and gift cards.\nWe definitely don\'t want a chatbot.\n\nThanks,\nAnita';
    const r = run(t);
    const later = laterValues(r);

    expect(launchConfirmed(r, 'product listing')).toBe(true);
    expect(launchConfirmed(r, 'shopping cart')).toBe(true);
    expect(launchConfirmed(r, 'Razorpay')).toBe(true);
    expect(excluded(r, 'chatbot')).toBe(true);
    expect(later).toContain('wishlist');
    expect(later).toContain('gift cards');
    grounded(t, r);
  });

  it('keeps "Wishlist:" heading, KF-46 uncertain future phrases, and bare "Stretch goal:" guards intact', () => {
    const wishlistHeading = 'Wishlist:\n- blog\n- gift cards';
    const rHead = run(wishlistHeading);
    const laterHead = laterValues(rHead);
    expect(laterHead).toContain('blog');
    expect(laterHead).toContain('gift cards');

    const kf46 = 'For the MVP we need: product listing.\nMaybe in future we can add a blog.';
    const rKf46 = run(kf46);
    expect(quoting(rKf46, 'blog').some((f) => f.label === 'unclear')).toBe(true);
    expect(laterValues(rKf46)).not.toContain('blog');

    const bareStretch = 'For the MVP we need: product listing.\nStretch goal: blog.';
    const rStretch = run(bareStretch);
    expect(quoting(rStretch, 'blog').some((f) => f.label === 'unclear')).toBe(true);
    expect(laterValues(rStretch)).not.toContain('blog');

    const wishItems = 'Our wish list items: blog and gallery.';
    const rWish = run(wishItems);
    expect(launchConfirmed(rWish, 'blog')).toBe(false);
    expect(launchConfirmed(rWish, 'gallery')).toBe(false);
  });
});

describe('ReDoS guard: zero unbounded lookbehinds in src/engine', () => {
  it('has no lookbehind containing +, *, or {n,}', () => {
    const engineDir = join(__dirname, '..');
    const unbounded: string[] = [];

    for (const f of readdirSync(engineDir).filter((n) => n.endsWith('.ts') && !n.endsWith('.test.ts'))) {
      const lines = readFileSync(join(engineDir, f), 'utf8').split('\n');
      lines.forEach((line, i) => {
        let at = 0;
        while ((at = line.indexOf('(?<', at)) !== -1) {
          if (line[at + 3] !== '=' && line[at + 3] !== '!') {
            at += 3;
            continue;
          }
          let depth = 0;
          let j = at;
          let esc = false;
          let cls = false;
          for (; j < line.length; j++) {
            const c = line[j];
            if (esc) {
              esc = false;
              continue;
            }
            if (c === '\\') {
              esc = true;
              continue;
            }
            if (cls) {
              if (c === ']') cls = false;
              continue;
            }
            if (c === '[') {
              cls = true;
              continue;
            }
            if (c === '(') depth++;
            if (c === ')') {
              depth--;
              if (depth === 0) break;
            }
          }
          const body = line.slice(at, j + 1);
          if (/(?<!\\)[+*]|\{\d+,\}/.test(body.replace(/\\./g, 'x').replace(/\[[^\]]*\]/g, 'x'))) {
            unbounded.push(`${f}:${i + 1}  ${body}`);
          }
          at = j;
        }
      });
    }

    expect(unbounded).toEqual([]);
  });
});
