import { describe, expect, it } from 'vitest';
import { analyze } from './index';

// Defects found by reading the live site's output for a real small-studio request (7 Dec).
const POTTERY = 'Hi! We run a small pottery studio in Mysuru. We want a website with a workshop booking calendar and a gallery. Make the hero vase rotate as I scroll, like their Three.js intro. I have photos but no 3D model. Price list in rupees please. No online shop for now. Budget around 40k. Launch by 12 March.';

const live = (text: string) => analyze(text).findings.filter((f) => f.kind !== 'missing');

describe('one ruled-out thing appears once', () => {
  it('"No online shop" gives one exclusion, not "Online store" and "Online shop"', () => {
    const ex = live(POTTERY).filter((f) => f.kind === 'exclusion' && f.label === 'confirmed');
    expect(ex).toHaveLength(1);
    expect(ex[0]!.spans[0]!.text).toBe('online shop');
  });

  it('still keeps two separate exclusions', () => {
    const ex = live('Build a website. No online shop and no blog.').filter((f) => f.kind === 'exclusion' && f.label === 'confirmed');
    expect(ex).toHaveLength(2);
    expect(ex.map((f) => f.spans[0]!.text.toLowerCase()).join(' | ')).toMatch(/online shop.*blog/);
  });
});

describe('features a small business names in passing', () => {
  it('confirms a bare gallery as a feature, and keeps a page list as pages', () => {
    expect(live(POTTERY).some((f) => f.label === 'confirmed' && f.value === 'Photo gallery')).toBe(true);
    const pages = live('Pages: Home, Gallery, Contact.');
    expect(pages.some((f) => f.decision === 'pages' && f.value === 'Gallery page')).toBe(true);
    expect(pages.some((f) => f.value === 'Photo gallery')).toBe(false);
  });

  it('leaves a named gallery with its own name and a hedged one tentative', () => {
    const g = live('Maybe add a glaze gallery later.').find((f) => /gallery/i.test(f.value));
    expect(g?.value).toBe('Glaze gallery');
    expect(g?.label).toBe('unclear');
  });

  it('confirms a price list with its currency instead of asking what it means', () => {
    const f = live(POTTERY).find((x) => /price list/i.test(x.value));
    expect(f).toMatchObject({ label: 'confirmed', decision: 'features', value: 'Price list in rupees' });
    expect(live(POTTERY).some((x) => x.kind === 'review')).toBe(false);
    expect(live('We need a rate card.').some((x) => x.label === 'confirmed' && /rate card/i.test(x.value))).toBe(true);
  });
});

describe('reasons and questions match what they are about', () => {
  it('explains an approximate budget as approximate, not as "not needed at launch"', () => {
    const b = live(POTTERY).find((f) => f.decision === 'budget');
    expect(b?.label).toBe('unclear');
    expect(b?.reason).toMatch(/approximate/i);
    expect(b?.reason).not.toMatch(/launch/i);
  });

  it('asks about the missing 3D model, not about logos', () => {
    const q = analyze(POTTERY).questions.find((x) => x.decision === 'assets');
    expect(q?.text).toMatch(/3D model/);
    expect(q?.text).not.toMatch(/logo/i);
  });

  it('words an unmapped request as a plain question', () => {
    const q = analyze('Build a website. Loyalty stamps for regulars please.').questions.find((x) => /loyalty stamps/i.test(x.text));
    expect(q?.text ?? '').toMatch(/^You mentioned ".+"\. What should it include, and do you need it at launch\?$/);
  });
});
