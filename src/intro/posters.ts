/**
 * Poster art for the intro's poster wall. No network, no stock art: every poster is drawn here as a
 * film-style title card for a real kind of client request, in BriefReady's verdict language.
 *
 * The wall's camera uses the reference's aspect × 0.5, which shows each 27 × 40 poster twice as wide as
 * it is tall. Each cell is therefore drawn on a 2×-wide virtual canvas squeezed into a 27:40 cell, so the
 * art reads at its intended landscape proportions on screen.
 */

export interface PosterDesign {
  /** Big title, the client's words. */
  title: string;
  /** The client's line, small, under the title. */
  line: string;
  verdict: 'Unclear' | 'Confirmed' | 'Missing' | 'Conflict';
  /** Background gradient stops, top to bottom. */
  bg: [string, string];
  /** Title colour. */
  ink: string;
  /** Accent for the verdict mark. */
  mark: string;
}

/** Deliberately no green: inks, reds, blues, violets, ochres and neutrals. */
export const POSTERS: PosterDesign[] = [
  { title: 'QUICKLY.', line: 'Build a modern website quickly', verdict: 'Unclear', bg: ['#1a1a1a', '#000000'], ink: '#f5f5f0', mark: '#f2aa55' },
  { title: 'MODERN', line: 'something clean and modern pls', verdict: 'Unclear', bg: ['#2b1d5c', '#0c0820'], ink: '#efe9ff', mark: '#f2aa55' },
  { title: 'ASAP', line: 'budget around ₹25,000. need it ASAP', verdict: 'Unclear', bg: ['#7a1414', '#1c0505'], ink: '#fff1e6', mark: '#ffd166' },
  { title: 'NO LOGIN', line: 'online ordering with payments but no login', verdict: 'Confirmed', bg: ['#0f2a5c', '#050b1c'], ink: '#e8f0ff', mark: '#ffffff' },
  { title: '5 PAGES', line: 'Home, Projects, About, Team and Contact', verdict: 'Confirmed', bg: ['#e9e4d8', '#c9c0ad'], ink: '#0a0a0a', mark: '#0a0a0a' },
  { title: 'BY 10 DEC?', line: 'launch by 10 Dec. Actually end of January', verdict: 'Conflict', bg: ['#a4471a', '#2a1006'], ink: '#fff4ea', mark: '#ffd166' },
  { title: 'PREMIUM', line: 'need a logo that feels premium', verdict: 'Unclear', bg: ['#3a2f12', '#0e0b04'], ink: '#f3d98b', mark: '#f2aa55' },
  { title: 'THE SALON', line: 'a booking app for our salon', verdict: 'Missing', bg: ['#5c1a4a', '#160410'], ink: '#ffe6f6', mark: '#ff9bd6' },
  { title: 'THE BAKERY', line: 'we run a small bakery and want a website', verdict: 'Confirmed', bg: ['#f2c14e', '#b9821a'], ink: '#1a1104', mark: '#1a1104' },
  { title: 'PHOTOS?', line: 'our marketing person will provide all the text', verdict: 'Missing', bg: ['#30343b', '#0b0c0f'], ink: '#eef1f5', mark: '#9fb3c8' },
  { title: 'WORDPRESS OR WEBFLOW', line: 'whichever you recommend', verdict: 'Unclear', bg: ['#123c69', '#041020'], ink: '#dbeaff', mark: '#f2aa55' },
  { title: '4–5 PAGES', line: 'probably 4-5 pages, maybe a blog later', verdict: 'Unclear', bg: ['#4b2a1a', '#120904'], ink: '#ffe9d6', mark: '#f2aa55' },
  { title: 'THE VASE', line: 'I want the vase to turn as visitors scroll', verdict: 'Confirmed', bg: ['#d9d4ca', '#9e978a'], ink: '#0a0a0a', mark: '#0a0a0a' },
  { title: 'NO 3D MODEL', line: 'I have photos but no 3D model', verdict: 'Missing', bg: ['#222a44', '#080b16'], ink: '#e3e8ff', mark: '#9fb3c8' },
  { title: '₹40K-ISH', line: 'around 40k, flexible', verdict: 'Unclear', bg: ['#6b2f8f', '#1a0826'], ink: '#f6e8ff', mark: '#ffd166' },
  { title: 'STATIC.', line: 'I like their intro. Ours should be static', verdict: 'Confirmed', bg: ['#0a0a0a', '#000000'], ink: '#ffffff', mark: '#ffffff' },
];

export const CELL_W = 256;
export const CELL_H = Math.round((CELL_W * 40) / 27); // 379
export const ATLAS_COLS = 4;
export const ATLAS_ROWS = 4;

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width > max && line) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/** Draws one poster into a cell. Works in a 2×-wide virtual space (see the file header). */
function drawPoster(ctx: CanvasRenderingContext2D, d: PosterDesign, x: number, y: number, seed: number): void {
  const vw = CELL_W * 2;
  const vh = CELL_H;
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.rect(0, 0, CELL_W, CELL_H);
  ctx.clip();
  ctx.scale(0.5, 1);

  const g = ctx.createLinearGradient(0, 0, vw * 0.3, vh);
  g.addColorStop(0, d.bg[0]);
  g.addColorStop(1, d.bg[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, vw, vh);

  // Soft key light from the upper left, the depth a printed one-sheet gets from varnish.
  const glow = ctx.createRadialGradient(vw * 0.22, vh * 0.12, 0, vw * 0.22, vh * 0.12, vw * 0.9);
  glow.addColorStop(0, 'rgba(255,255,255,0.16)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, vw, vh);

  // Film grain: deterministic per poster so the atlas is identical on every load.
  let s = seed * 9301 + 49297;
  const rand = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
  ctx.globalAlpha = 0.06;
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = rand() > 0.5 ? '#ffffff' : '#000000';
    ctx.fillRect(rand() * vw, rand() * vh, 2, 2);
  }
  ctx.globalAlpha = 1;

  const pad = 34;
  // Title: heavy slab, sized to fit two lines at most.
  let size = 96;
  ctx.fillStyle = d.ink;
  ctx.textBaseline = 'top';
  let lines: string[] = [];
  do {
    ctx.font = `700 ${size}px "Zilla Slab", Georgia, serif`;
    lines = wrap(ctx, d.title, vw - pad * 2);
    size -= 4;
  } while ((lines.length > 2 || lines.some((l) => ctx.measureText(l).width > vw - pad * 2)) && size > 30);
  const lineH = size * 1.02;
  const titleTop = vh * 0.36 - (lines.length * lineH) / 2;
  lines.forEach((l, i) => ctx.fillText(l, pad, titleTop + i * lineH));

  // The verdict mark under the title: dashed for Unclear/Conflict, solid for Confirmed, open box for Missing.
  const markY = titleTop + lines.length * lineH + 10;
  ctx.strokeStyle = d.mark;
  ctx.lineWidth = 6;
  if (d.verdict === 'Missing') {
    ctx.setLineDash([]);
    ctx.strokeRect(pad, markY, 120, 22);
  } else {
    ctx.setLineDash(d.verdict === 'Confirmed' ? [] : [18, 12]);
    ctx.beginPath();
    ctx.moveTo(pad, markY + 8);
    ctx.lineTo(Math.min(vw - pad, pad + 360), markY + 8);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // The client's line, italic serif, like a tagline.
  ctx.font = 'italic 400 30px "Spectral", Georgia, serif';
  ctx.globalAlpha = 0.86;
  wrap(ctx, `“${d.line}”`, vw - pad * 2).slice(0, 2).forEach((l, i) => ctx.fillText(l, pad, vh * 0.66 + i * 38));
  ctx.globalAlpha = 1;

  // Billing block: verdict and studio credit.
  ctx.font = '500 22px "Libre Franklin", system-ui, sans-serif';
  ctx.fillStyle = d.mark;
  ctx.fillText(d.verdict.toUpperCase(), pad, vh - pad - 26);
  ctx.fillStyle = d.ink;
  ctx.globalAlpha = 0.6;
  const credit = 'A BRIEFREADY REVIEW';
  ctx.fillText(credit, vw - pad - ctx.measureText(credit).width, vh - pad - 26);
  ctx.globalAlpha = 1;
  ctx.restore();
}

/** Draws every poster into one atlas canvas. Returns null where canvas is unavailable (tests, old browsers). */
export function drawPosterAtlas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = CELL_W * ATLAS_COLS;
  canvas.height = CELL_H * ATLAS_ROWS;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  POSTERS.slice(0, ATLAS_COLS * ATLAS_ROWS).forEach((d, i) => {
    drawPoster(ctx, d, (i % ATLAS_COLS) * CELL_W, Math.floor(i / ATLAS_COLS) * CELL_H, i + 1);
  });
  return canvas;
}

/** UV rectangle of poster `i` in the atlas (WebGL v runs bottom to top). */
export function atlasCell(i: number): { u0: number; v0: number; u1: number; v1: number } {
  const n = ((i % POSTERS.length) + POSTERS.length) % POSTERS.length;
  const col = n % ATLAS_COLS;
  const row = Math.floor(n / ATLAS_COLS);
  return {
    u0: col / ATLAS_COLS,
    u1: (col + 1) / ATLAS_COLS,
    v0: 1 - (row + 1) / ATLAS_ROWS,
    v1: 1 - row / ATLAS_ROWS,
  };
}
