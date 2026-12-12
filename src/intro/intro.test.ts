import { describe, expect, it } from 'vitest';
import { decideIntro, isClientShareLocation } from './show';
import { loopRows, POSTER, slotPoster } from './posterWall';
import { atlasCell, POSTERS } from './posters';
import { PHYS, softwareGl, stepDot } from './dotField';
import { cameraFor, TOUR_PALETTES } from './tour';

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
  it('skips the new-user intro when opened from a WhatsApp #client= or ?client= link', () => {
    expect(isClientShareLocation('#client=2_abc_2', '')).toBe(true);
    expect(isClientShareLocation('', '?client=2_abc_2')).toBe(true);
    expect(decideIntro({ ...base, hash: '#client=2_abc_2' })).toBe(false);
    expect(decideIntro({ ...base, search: '?client=2_abc_2' })).toBe(false);
    expect(decideIntro({ ...base, hash: '#client=2_abc_2', search: '?intro=1' })).toBe(true);
  });
});

describe('poster wall (port of the reference loop)', () => {
  const step = POSTER.h + POSTER.padding;
  const start = () => Array.from({ length: POSTER.rows }, (_, i) => (i + 1) * step);

  it('climbs until the group reaches 0, then shifts every row up and wraps the top row to the bottom while carrying excess motion', () => {
    const rows = start();
    const climbing = loopRows(-step, rows, 5);
    expect(climbing.groupY).toBe(-step + 5);
    expect(climbing.rowYs).toBe(rows);
    const wrapped = loopRows(0, rows, 5);
    expect(wrapped.groupY).toBe(-step + 5);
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

  it('has a unique poster for every slot on the wall: no title or line appears twice', () => {
    const slots = POSTER.cols * POSTER.rows;
    expect(POSTERS.length).toBeGreaterThanOrEqual(slots);
    expect(new Set(POSTERS.map((p) => p.title.toLowerCase())).size).toBe(POSTERS.length);
    expect(new Set(POSTERS.map((p) => p.line.toLowerCase())).size).toBe(POSTERS.length);
    const used = new Set<number>();
    for (let r = 0; r < POSTER.rows; r++) for (let c = 0; c < POSTER.cols; c++) used.add(slotPoster(r, c));
    expect(used.size).toBe(slots);
    for (const i of used) expect(i).toBeLessThan(POSTERS.length);
  });

  it('never puts the same look (palette and layout) side by side in a row', () => {
    for (let r = 0; r < POSTER.rows; r++) {
      for (let c = 1; c < POSTER.cols; c++) {
        const a = POSTERS[slotPoster(r, c - 1)]!;
        const b = POSTERS[slotPoster(r, c)]!;
        expect(`${a.bg.join()}|${a.layout}` === `${b.bg.join()}|${b.layout}`, `row ${r} col ${c}`).toBe(false);
      }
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

  it('pulls surrounding dots inward during hover aura and pulls strongly from far away in pressed gravity well (ZD-ANIM)', () => {
    const pHover = new Float32Array([150, 0, 0]);
    const vHover = new Float32Array(3);
    stepDot(pHover, vHover, new Float32Array([150, 0, 0]), 0, 1 / 120, false, { x: 0, y: 0, active: true, pressed: false });
    expect(vHover[0]!).toBeLessThan(0);
    expect(vHover[1]!).toBeGreaterThan(0);

    const pWell = new Float32Array([350, 0, 0]);
    const vWell = new Float32Array(3);
    stepDot(pWell, vWell, new Float32Array([350, 0, 0]), 0, 1 / 120, false, { x: 0, y: 0, active: true, pressed: true });
    expect(vWell[0]!).toBeLessThan(-1);
    expect(vWell[2]!).toBeGreaterThan(0);
  });

  it('marks Conflict posters without duplicating Confirmed initial C', () => {
    const conflicts = POSTERS.filter((p) => p.verdict === 'Conflict');
    expect(conflicts.length).toBeGreaterThan(0);
    expect(POSTERS.some((p) => p.line === 'our marketing person will provide all the text' && p.verdict === 'Missing')).toBe(false);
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

  it('keeps stops 1 and 2 in neutral studio tones: no orange, pink or blue', () => {
    for (const p of TOUR_PALETTES.slice(0, 2)) {
      for (const c of [p.bg, p.top, p.bottom, p.glow]) {
        const ch = [c >> 16, (c >> 8) & 255, c & 255];
        expect(Math.max(...ch) - Math.min(...ch)).toBeLessThanOrEqual(36);
      }
    }
  });

  it('frames all 4 tour scenes within a 375x812 mobile portrait viewport without horizontal clipping', () => {
    const aspect = 375 / 812;
    const minWidths = [16, 18, 21, 16];
    const tanH = Math.tan((42 * Math.PI) / 360);
    for (let i = 0; i < 4; i++) {
      const cam = cameraFor(i, true, aspect, 375);
      const dist = cam.pos.z - cam.look.z;
      const visibleWidth = 2 * dist * tanH * aspect;
      expect(visibleWidth).toBeGreaterThanOrEqual(minWidths[i]!);
      expect(cam.look.y).toBeLessThan(cam.pos.y);
    }
  });
});

describe('software GL tier', () => {
  const fake = (name: string | null) => ({
    getContext: () =>
      ({
        getExtension: () => (name === null ? null : { UNMASKED_RENDERER_WEBGL: 1 }),
        getParameter: () => name,
      }) as unknown as WebGLRenderingContext,
  });
  it('spots CPU rasterisers and leaves real GPUs alone', () => {
    expect(softwareGl(fake('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)'))).toBe(true);
    expect(softwareGl(fake('ANGLE (Mesa, Vulkan 1.4 (llvmpipe (LLVM 20.1.2 256 bits)), llvmpipe)'))).toBe(true);
    expect(softwareGl(fake('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0)'))).toBe(false);
    expect(softwareGl(fake('Apple M2'))).toBe(false);
    expect(softwareGl(fake(null))).toBe(false);
  });
});
