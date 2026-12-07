import { describe, expect, it } from 'vitest';
import { decideIntro } from './show';
import { loopRows, POSTER } from './posterWall';
import { atlasCell, POSTERS } from './posters';
import { classify, PHYS, stepDot } from './dotField';
import { TOUR_PALETTES } from './tour';

describe('decideIntro', () => {
  const base = { search: '', webdriver: false, seen: false };
  it('plays on a first visit and not after it was seen', () => {
    expect(decideIntro(base)).toBe(true);
    expect(decideIntro({ ...base, seen: true })).toBe(false);
  });
  it('stays out of automated browsers unless forced', () => {
    expect(decideIntro({ ...base, webdriver: true })).toBe(false);
    expect(decideIntro({ ...base, webdriver: true, search: '?intro=1' })).toBe(true);
  });
  it('honours ?intro=0 and ?intro=1', () => {
    expect(decideIntro({ ...base, search: '?intro=0' })).toBe(false);
    expect(decideIntro({ ...base, seen: true, search: '?x=2&intro=1' })).toBe(true);
  });
});

describe('poster wall (port of the reference loop)', () => {
  const step = POSTER.h + POSTER.padding;
  const start = () => Array.from({ length: POSTER.rows }, (_, i) => (i + 1) * step);

  it('climbs until the group reaches 0, then shifts every row up and wraps the top row to the bottom', () => {
    const rows = start();
    const climbing = loopRows(-step, rows, 5);
    expect(climbing.groupY).toBe(-step + 5);
    expect(climbing.rowYs).toBe(rows);
    const wrapped = loopRows(0, rows, 5);
    expect(wrapped.groupY).toBe(-step);
    expect(wrapped.rowYs[POSTER.rows - 1]).toBe(step); // the top row is now the bottom row
    expect(wrapped.rowYs[0]).toBe(2 * step);
  });

  it('never loses or duplicates a row over many loops', () => {
    let rows = start();
    let y = -step;
    for (let i = 0; i < 500; i++) {
      const next = loopRows(y, rows, 7);
      y = next.groupY;
      rows = next.rowYs;
    }
    expect([...rows].sort((a, b) => a - b)).toEqual(start());
  });

  it('draws every poster from a distinct atlas cell inside the texture', () => {
    const cells = POSTERS.map((_, i) => atlasCell(i));
    expect(new Set(cells.map((c) => `${c.u0},${c.v0}`)).size).toBe(POSTERS.length);
    for (const c of cells) {
      expect(c.u0).toBeGreaterThanOrEqual(0);
      expect(c.u1).toBeLessThanOrEqual(1);
      expect(c.v0).toBeGreaterThanOrEqual(0);
      expect(c.v1).toBeLessThanOrEqual(1);
    }
  });

  it('uses no green in any poster', () => {
    for (const p of POSTERS) {
      for (const hex of [...p.bg, p.ink, p.mark]) {
        const n = parseInt(hex.slice(1), 16);
        const r = n >> 16;
        const g = (n >> 8) & 255;
        const b = n & 255;
        expect(g > r + 24 && g > b + 24, `${p.title} ${hex}`).toBe(false);
      }
    }
  });
});

describe('dot field physics', () => {
  const still = { x: 0, y: 0, active: false, pressed: false };

  it('springs a displaced dot back home and comes to rest', () => {
    const p = new Float32Array([120, -80, 40]);
    const v = new Float32Array(3);
    const home = new Float32Array([0, 0, 0]);
    for (let i = 0; i < 1200; i++) stepDot(p, v, home, 0, 1 / 120, false, still);
    expect(Math.hypot(p[0]!, p[1]!, p[2]!)).toBeLessThan(1);
    expect(Math.hypot(v[0]!, v[1]!, v[2]!)).toBeLessThan(5);
  });

  it('falls under gravity before it lands', () => {
    const p = new Float32Array([0, 500, 0]);
    const v = new Float32Array(3);
    stepDot(p, v, new Float32Array(3), 0, 1 / 60, true, still);
    expect(v[1]!).toBeLessThan(0);
  });

  it('is pushed away by a hovering pointer and pulled in (and toward the camera) by a pressed one', () => {
    const home = new Float32Array([40, 0, 0]);
    const p1 = new Float32Array([40, 0, 0]);
    const v1 = new Float32Array(3);
    stepDot(p1, v1, home, 0, 1 / 120, false, { x: 0, y: 0, active: true, pressed: false });
    expect(v1[0]!).toBeGreaterThan(0);
    const p2 = new Float32Array([40, 0, 0]);
    const v2 = new Float32Array(3);
    stepDot(p2, v2, home, 0, 1 / 120, false, { x: 0, y: 0, active: true, pressed: true });
    expect(v2[0]!).toBeLessThan(0);
    expect(v2[2]!).toBeGreaterThan(0);
  });

  it('caps speed so no dot can fly off', () => {
    const p = new Float32Array([1, 0, 0]);
    const v = new Float32Array([1e6, 0, 0]);
    stepDot(p, v, new Float32Array(3), 0, 1 / 120, false, still);
    expect(Math.hypot(v[0]!, v[1]!, v[2]!)).toBeLessThanOrEqual(PHYS.maxSpeed + 1e-3);
  });

  it('classifies marks before text before the frame', () => {
    const rects = [
      { x: 0, y: 0, w: 100, h: 100, kind: 'frame' as const },
      { x: 10, y: 10, w: 50, h: 10, kind: 'text' as const },
      { x: 20, y: 10, w: 10, h: 10, kind: 'unclear' as const },
    ];
    expect(classify(25, 15, rects)).toBe('unclear');
    expect(classify(12, 15, rects)).toBe('text');
    expect(classify(80, 80, rects)).toBe('frame');
    expect(classify(200, 200, rects)).toBeNull();
  });
});

describe('tour palettes', () => {
  it('gives every scene its own background and uses no green', () => {
    expect(new Set(TOUR_PALETTES.map((p) => p.bg)).size).toBe(TOUR_PALETTES.length);
    for (const { bg } of TOUR_PALETTES) {
      const r = bg >> 16;
      const g = (bg >> 8) & 255;
      const b = bg & 255;
      expect(g > r + 24 && g > b + 24).toBe(false);
    }
  });
});
