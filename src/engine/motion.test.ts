import { describe, expect, it } from 'vitest';
import { analyze } from './index';

const confirmed = (text: string) =>
  analyze(text).findings.filter((f) => f.label === 'confirmed' && f.kind !== 'missing').map((f) => [f.decision, f.value, f.spans.map((s) => s.text).join(' | ')]);
const any = (text: string) => analyze(text).findings.filter((f) => f.kind !== 'missing').map((f) => [f.label, f.decision, f.value]);

describe('motion and 3D requests', () => {
  it('confirms a scroll-driven effect however it is phrased', () => {
    expect(confirmed('Make the hero vase rotate as I scroll.')).toContainEqual(['features', 'Scroll-driven animation', 'rotate as I scroll']);
    expect(confirmed('I would like the vase to spin as visitors scroll down.')).toContainEqual(['features', 'Scroll-driven animation', 'spin as visitors scroll down']);
    expect(confirmed('Add parallax scrolling.')).toContainEqual(['features', 'Scroll-driven animation', 'parallax scrolling']);
    expect(confirmed('We need scroll-triggered animations on the timeline.')).toContainEqual(['features', 'Scroll-driven animation', 'scroll-triggered animations']);
  });

  it('confirms Three.js, its "3.js" misspelling, WebGL and 3D viewers as features', () => {
    expect(confirmed('Create a 3.js animation of a rotating print block.')).toContainEqual(['features', '3D animation (Three.js or WebGL)', '3.js']);
    expect(confirmed('We want a Three.js hero and a 3D product viewer.')).toEqual(expect.arrayContaining([
      ['features', '3D animation (Three.js or WebGL)', 'Three.js'],
      ['features', '3D model viewer', '3D product viewer'],
    ]));
    expect(confirmed('The landing page should use WebGL.').some(([d, , q]) => d === 'features' && q === 'WebGL')).toBe(true);
  });

  it('treats a library named as someone else\'s example as a reference, not the build', () => {
    const ref = 'I like their Three.js intro. Ours should be static.';
    expect(confirmed(ref).some(([, v]) => /3D|Three/.test(v as string))).toBe(false);
    // The definite instruction the rules cannot map is kept for review, not dropped.
    expect(any(ref)).toContainEqual(['unclear', 'features', 'Ours should be static']);
    expect(confirmed('Inspired by Apple\'s 360 degree viewer, but we just need photos.')).toEqual([]);
    // A wish with "like" is still a request.
    expect(confirmed('We\'d like the Three.js version of the intro.')).toContainEqual(['features', '3D animation (Three.js or WebGL)', 'Three.js']);
  });

  it('keeps the effect from a mixed sentence and drops the reference half', () => {
    const f = confirmed('Make the hero vase rotate as I scroll, like their Three.js intro.');
    expect(f).toContainEqual(['features', 'Scroll-driven animation', 'rotate as I scroll']);
    expect(f.some(([, v]) => v === '3D animation (Three.js or WebGL)')).toBe(false);
  });

  it('does not confirm a hedged 3D wish', () => {
    expect(any('Build a website. Maybe a WebGL intro later if budget allows.')).toContainEqual(['unclear', 'features', '3D animation (Three.js or WebGL)']);
  });

  it('does not invent motion from unrelated words', () => {
    expect(confirmed('Please turn the menu into a PDF. We scroll through it at the counter.').some(([, v]) => v === 'Scroll-driven animation')).toBe(false);
    expect(confirmed('The 3D printer shop needs a website.').some(([d]) => d === 'features')).toBe(false);
    expect(confirmed('Our printing shop needs a website.').some(([, v]) => v === 'Online shop')).toBe(false);
  });
});

describe('3D assets', () => {
  it('records a missing 3D model as an open asset question', () => {
    const f = analyze('I have photos but no 3D model.').findings.filter((x) => x.decision === 'assets' && x.kind !== 'missing');
    expect(f.some((x) => x.label === 'unclear' && x.spans.some((s) => s.text === 'no 3D model'))).toBe(true);
    expect(analyze('We don\'t have a 3D model yet.').findings.some((x) => x.decision === 'assets' && x.label === 'unclear')).toBe(true);
  });

  it('does not flag a model the client already has', () => {
    expect(analyze('We have a 3D model ready.').findings.some((x) => x.decision === 'assets' && /no 3D/i.test(x.value))).toBe(false);
  });
});

describe('list destinations', () => {
  it('keeps "to the portfolio" out of the item names', () => {
    const f = confirmed('Add a contact form and a blog to the portfolio.');
    expect(f).toEqual(expect.arrayContaining([['features', 'Contact form', 'contact form'], ['features', 'Blog', 'blog']]));
  });

  it('still keeps detail that describes the item', () => {
    expect(confirmed('Add a contact form that emails both of us.')[0]?.[1]).toBe('Contact form that emails both of us');
  });
});
