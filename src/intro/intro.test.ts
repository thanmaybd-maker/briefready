import { describe, expect, it } from 'vitest';
import { decideIntro } from './show';
import { buildScene, makeGeo, panelOpacity, planeVisible, xForZ } from './house';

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

describe('walk-through geometry', () => {
  const g = makeGeo(1440, 900);

  it('rests at x = 0 in every room and passes each back wall through its doorway', () => {
    for (let i = 0; i < 4; i++) {
      expect(xForZ(g, i * g.D)).toBeCloseTo(0, 6);
      const cross = i * g.D + g.B + g.p;
      expect(xForZ(g, cross)).toBe(-g.doorX);
      // At the crossing the viewer (world x = -camX) is inside the door opening.
      const viewerX = -xForZ(g, cross);
      expect(viewerX).toBeGreaterThan(g.doorX - g.doorW / 2);
      expect(viewerX).toBeLessThan(g.doorX + g.doorW / 2);
    }
    expect(xForZ(g, -800)).toBe(0);
  });

  it('keeps the phone window around eye level so the fly-in passes through the glass', () => {
    const phone = makeGeo(390, 844);
    const product = buildScene(phone, 4, 350, 430).find((s) => s.kind === 'product');
    expect(product).toBeDefined();
    expect(Math.abs(product?.y ?? 0)).toBeLessThan(430 / 2 - 40);
  });

  it('keeps the doorway taller than eye level and clear of the panel on desktop', () => {
    expect(g.floorY - g.doorH).toBeLessThan(0);
    expect(g.panelX + g.panelW / 2).toBeLessThan((g.doorX - g.doorW / 2) * (g.p / (g.p + g.B)));
  });

  it('shows the active panel fully and hides the next one until you approach', () => {
    expect(panelOpacity(0)).toBe(1);
    expect(panelOpacity(-g.D)).toBe(0);
    expect(panelOpacity(400)).toBe(0);
  });

  it('culls planes behind the viewer and rooms beyond the next one', () => {
    const scene = buildScene(g, 4, 700, 420);
    const at = (z: number) => scene.filter((s) => planeVisible(s, z, g, true)).map((s) => s.room);
    const inRoom1 = at(g.D);
    expect(scene.filter((s) => s.room === 3 && s.kind !== 'back' && s.kind !== 'frame').some((s) => planeVisible(s, g.D, g, true))).toBe(false);
    expect(inRoom1).toContain(2);
    expect(scene.filter((s) => s.room === 0 && s.kind === 'back').every((s) => !planeVisible(s, g.D, g, true))).toBe(true);
    expect(scene.filter((s) => s.room >= 0).every((s) => !planeVisible(s, -g.frontZ, g, false))).toBe(true);
  });
});
