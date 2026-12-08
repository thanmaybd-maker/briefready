/**
 * Glyphs for the intro's dot matrix: every "dot" is a character, so the matrix is made of text, the way
 * the burrow page draws its word out of its own config file. One canvas atlas holds the character set in
 * four typefaces: a monospace for the brief text that fills the window and the wordmark, and the app's
 * three faces (Libre Franklin, Zilla Slab, Spectral) so each line of the window sits on its real
 * character positions in its real face.
 */

const CHARSET =
  ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~“”‘’—–…·₹';
export const GLYPH_COLS = 16;
/** mono (the text the title is printed in) and sans (Libre Franklin). */
export type GlyphFace = 0 | 1;
const FACES = [
  '700 54px ui-monospace, "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace',
  '500 54px "Libre Franklin", system-ui, sans-serif',
];
/** Rows per typeface; the atlas stacks the typefaces. */
const ROWS_PER_FACE = Math.ceil(CHARSET.length / GLYPH_COLS);
export const GLYPH_ROWS = ROWS_PER_FACE * FACES.length;
export const GLYPH_CELL = 64;
/** The glyph's font size inside a cell; a point sprite of size S shows a glyph about S × this ratio tall. */
/** Glyphs fill most of their cell, so each sprite can be small: less overdraw, steadier frame rate. */
export const GLYPH_FONT_RATIO = 54 / GLYPH_CELL;

const INDEX = new Map<string, number>([...CHARSET].map((c, i) => [c, i]));
const DOT = INDEX.get('·')!;

/** Atlas cell of `ch` in typeface `face`. Spaces are -1: they have no particle. */
export function glyphIndex(ch: string, face: GlyphFace): number {
  if (ch === ' ' || ch === '\n' || ch === '\t') return -1;
  const i = INDEX.get(ch) ?? DOT;
  return face * ROWS_PER_FACE * GLYPH_COLS + i;
}

/** Draws the character atlas: white glyphs on transparent. Null where canvas is unavailable. */
export function drawGlyphAtlas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = GLYPH_COLS * GLYPH_CELL;
  canvas.height = GLYPH_ROWS * GLYPH_CELL;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  FACES.forEach((font, face) => {
    ctx.font = font;
    [...CHARSET].forEach((c, i) => {
      if (c === ' ') return;
      const col = i % GLYPH_COLS;
      const row = face * ROWS_PER_FACE + Math.floor(i / GLYPH_COLS);
      ctx.fillText(c, col * GLYPH_CELL + GLYPH_CELL / 2, row * GLYPH_CELL + GLYPH_CELL / 2 + 2);
    });
  });
  return canvas;
}

/** The brief that fills the product window, line by line, like the burrow word's config text. */
export const FILL_TEXT =
  'Build a modern website quickly. Deliverable: website. Deadline: to be confirmed with the client. Pages: Home, About, Services, Contact. ' +
  'Core features: contact form, gallery. Budget: around ₹40,000, confirm the ceiling. Style: clean, modern, ' +
  'plenty of white space. Content: the client writes and sends all text. Hosting: set up hosting and a domain. ' +
  'Acceptance: the client approves the final version in writing. Out of scope: anything not listed here. ' +
  'Ask the client: What date should the website go live? Which pages do you need at launch? ';

/** Grid points (spacing `step`, cell centres) where the RGBA mask's alpha is at least `threshold`. */
export function sampleMask(rgba: Uint8ClampedArray, w: number, h: number, step: number, threshold = 128, stepX = step): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let y = step / 2; y < h; y += step) {
    for (let x = stepX / 2; x < w; x += stepX) {
      const a = rgba[(Math.floor(y) * w + Math.floor(x)) * 4 + 3] ?? 0;
      if (a >= threshold) out.push({ x, y });
    }
  }
  return out;
}

/**
 * Gives `slots` word slots to `n` particles: every slot is filled exactly once when there are enough
 * particles (the rest get -1 and drift as dust); with fewer particles each gets its own slot.
 */
export function assignWordSlots(n: number, slots: number, rand: () => number): Int32Array {
  const out = new Int32Array(n).fill(-1);
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1)) % (i + 1);
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  const slotOrder = Array.from({ length: slots }, (_, i) => i);
  if (slots > n) {
    for (let i = slots - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1)) % (i + 1);
      [slotOrder[i], slotOrder[j]] = [slotOrder[j]!, slotOrder[i]!];
    }
  }
  const k = Math.min(n, slots);
  for (let i = 0; i < k; i++) out[order[i]!] = slotOrder[i]!;
  return out;
}

/** Renders the wordmark into an offscreen mask the size of the stage. Two lines on narrow screens. */
export interface WordmarkMask {
  /** The solid title, white on transparent, at `scale` × CSS px: the clean end state of the glyphs. */
  canvas: HTMLCanvasElement;
  data: Uint8ClampedArray;
  /** Canvas size in device px. */
  cw: number;
  ch: number;
  scale: number;
}

/**
 * "BriefReady" in Zilla Slab, centred a little above the middle (two lines on narrow screens), drawn at
 * `scale` so the solid title stays sharp on high-density screens.
 */
export function wordmarkMask(w: number, h: number, scale = 1): WordmarkMask | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.floor(w * scale));
  c.height = Math.max(1, Math.floor(h * scale));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.scale(scale, scale);
  const lines = w < 720 ? ['Brief', 'Ready'] : ['BriefReady'];
  // The title leaves room round it for the sheet it is printed on.
  const maxW = Math.min(w * (lines.length > 1 ? 0.76 : 0.74), 1180);
  let size = 400;
  ctx.font = `700 ${size}px "Zilla Slab", Georgia, serif`;
  const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
  size = Math.min(size * (maxW / widest), (h * 0.5) / lines.length);
  ctx.font = `700 ${size}px "Zilla Slab", Georgia, serif`;
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lh = size * 0.92;
  const top = h * 0.42 - ((lines.length - 1) * lh) / 2;
  lines.forEach((l, i) => ctx.fillText(l, w / 2, top + i * lh));
  return { canvas: c, data: ctx.getImageData(0, 0, c.width, c.height).data, cw: c.width, ch: c.height, scale };
}

/** Words that would be flagged Unclear in a brief; their glyphs keep the amber of an Unclear mark. */
const UNCLEAR_WORDS = new Set(['modern', 'quickly', 'around', 'clean', 'asap', 'premium', 'soon']);

/**
 * The text the title is printed in: `n` glyphs walked from `text` in reading order (spaces skipped, so
 * the letters fill solid), each flagged amber when it belongs to an Unclear word.
 */
export function printText(n: number, text: string): { glyph: Int32Array; amber: Uint8Array } {
  const glyph = new Int32Array(n);
  const amber = new Uint8Array(n);
  const flags = new Uint8Array(text.length);
  for (const m of text.matchAll(/[A-Za-z₹]+/g)) {
    if (UNCLEAR_WORDS.has(m[0].toLowerCase())) flags.fill(1, m.index!, m.index! + m[0].length);
  }
  let k = 0;
  for (let i = 0; i < n; i++) {
    let guard = 0;
    while (text[k % text.length]!.trim() === '' && guard++ < text.length) k++;
    const at = k % text.length;
    glyph[i] = glyphIndex(text[at]!, 0);
    amber[i] = flags[at]!;
    k++;
  }
  return { glyph, amber };
}

/** True when a grid point sits on the edge of the mask (a neighbour one step away is empty). */
export function onEdge(rgba: Uint8ClampedArray, w: number, h: number, x: number, y: number, step: number, threshold = 128): boolean {
  const at = (px: number, py: number) => {
    if (px < 0 || py < 0 || px >= w || py >= h) return 0;
    return rgba[(Math.floor(py) * w + Math.floor(px)) * 4 + 3] ?? 0;
  };
  return at(x - step, y) < threshold || at(x + step, y) < threshold || at(x, y - step) < threshold || at(x, y + step) < threshold;
}
