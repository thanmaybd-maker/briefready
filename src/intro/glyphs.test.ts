import { describe, expect, it } from 'vitest';
import { assignWordSlots, FILL_TEXT, GLYPH_COLS, GLYPH_ROWS, glyphIndex, onEdge, printText, sampleMask } from './glyphs';

describe('glyph atlas indices', () => {
  it('gives every printable character its own cell, in two typefaces, inside the atlas', () => {
    const chars = 'Build a modern website quickly. “₹40K” — 1 of 12'.replace(/ /g, '');
    const mono = new Set([...chars].map((c) => glyphIndex(c, 0)));
    const sans = [...chars].map((c) => glyphIndex(c, 1));
    expect(mono.size).toBe(new Set(chars).size);
    for (const i of [...mono, ...sans]) {
      expect(i).toBeGreaterThanOrEqual(0);
      expect(i).toBeLessThan(GLYPH_COLS * GLYPH_ROWS);
    }
    expect(glyphIndex('a', 1)).not.toBe(glyphIndex('a', 0));
  });

  it('falls back to a middle dot for characters outside the set, and skips spaces', () => {
    expect(glyphIndex('漢', 0)).toBe(glyphIndex('·', 0));
    expect(glyphIndex(' ', 0)).toBe(-1);
  });

  it('fills the window with real brief text, not random noise', () => {
    expect(FILL_TEXT).toMatch(/Deliverable/);
    expect(FILL_TEXT.length).toBeGreaterThan(200);
  });
});

describe('wordmark sampling', () => {
  it('samples a grid point wherever the mask is opaque', () => {
    const w = 20;
    const h = 10;
    const alpha = new Uint8ClampedArray(w * h * 4);
    for (let y = 2; y < 8; y++) for (let x = 4; x < 16; x++) alpha[(y * w + x) * 4 + 3] = 255;
    const pts = sampleMask(alpha, w, h, 2);
    expect(pts.length).toBe(18); // x 5,7,...,15 (6) × y 3,5,7 (3)
    for (const p of pts) {
      expect(p.x).toBeGreaterThanOrEqual(4);
      expect(p.x).toBeLessThan(16);
    }
  });
});

describe('word slot assignment', () => {
  it('fills every slot exactly once when there are more particles than slots; the rest stay free', () => {
    const slots = assignWordSlots(500, 120, () => 0.42);
    const used = [...slots].filter((s) => s >= 0);
    expect(used.length).toBe(120);
    expect(new Set(used).size).toBe(120);
  });

  it('gives each particle a different slot when slots outnumber particles', () => {
    const slots = assignWordSlots(50, 400, Math.random);
    expect([...slots].every((s) => s >= 0 && s < 400)).toBe(true);
    expect(new Set(slots).size).toBe(50);
  });
});

describe('the title in text', () => {
  it('prints the title in the brief, in reading order, skipping spaces so the letters fill solid', () => {
    const { glyph } = printText(12, FILL_TEXT);
    const expected = 'Buildamodern'.split('').map((c) => glyphIndex(c, 0));
    expect(Array.from(glyph)).toEqual(expected);
    expect(Array.from(glyph).every((g) => g >= 0)).toBe(true);
  });

  it('keeps the amber of an Unclear mark on the glyphs of Unclear words only', () => {
    const { amber } = printText(26, FILL_TEXT);
    // "Build a modern website quickly" without spaces: Build·a·modern·website·quickly
    const flags = Array.from(amber).join('');
    expect(flags).toBe('0000' + '0' + '0' + '111111' + '0000000' + '1111111');
  });

  it('wraps around the text when the title needs more glyphs than it has', () => {
    const n = FILL_TEXT.replace(/\s/g, '').length + 3;
    const { glyph } = printText(n, FILL_TEXT);
    expect(glyph[n - 3]).toBe(glyphIndex('B', 0));
  });

  it('marks the edge of a letter so it can sit forward and read brightest', () => {
    const w = 20;
    const h = 20;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 5; y < 15; y++) for (let x = 5; x < 15; x++) rgba[(y * w + x) * 4 + 3] = 255;
    expect(onEdge(rgba, w, h, 10, 10, 2)).toBe(false);
    expect(onEdge(rgba, w, h, 6, 10, 2)).toBe(true);
  });
});
