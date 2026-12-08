/**
 * Poster art for the intro's poster wall. No network, no stock art: every poster is drawn here as a
 * film-style title card for a real kind of client request, in BriefReady's verdict language.
 *
 * There is one unique poster for every slot on the 11 × 10 wall, so no title is ever seen twice.
 * Looks come from 22 palettes and 4 layouts, assigned so neighbours never share a look.
 *
 * The wall's camera uses the reference's aspect × 0.5, which shows each 27 × 40 poster twice as wide as
 * it is tall. Each cell is therefore drawn on a 2×-wide virtual canvas squeezed into a 27:40 cell, so the
 * art reads at its intended landscape proportions on screen.
 */

export type Verdict = 'Unclear' | 'Confirmed' | 'Missing' | 'Conflict';
export type PosterLayout = 'slab' | 'quote' | 'number' | 'frame';

export interface PosterDesign {
  /** Big title, the client's words. */
  title: string;
  /** The client's line, small, under the title. */
  line: string;
  verdict: Verdict;
  /** Background gradient stops, top to bottom. */
  bg: [string, string];
  /** Title colour. */
  ink: string;
  /** Accent for the verdict mark. */
  mark: string;
  layout: PosterLayout;
}

/** Deliberately no green: inks, reds, corals, blues, violets, ochres and neutrals. [bg top, bg bottom, ink, mark] */
const PALETTES: [string, string, string, string][] = [
  ['#1a1a1a', '#000000', '#f5f5f0', '#f2aa55'],
  ['#2b1d5c', '#0c0820', '#efe9ff', '#f2aa55'],
  ['#7a1414', '#1c0505', '#fff1e6', '#ffd166'],
  ['#0f2a5c', '#050b1c', '#e8f0ff', '#ffffff'],
  ['#e9e4d8', '#c9c0ad', '#0a0a0a', '#0a0a0a'],
  ['#a4471a', '#2a1006', '#fff4ea', '#ffd166'],
  ['#3a2f12', '#0e0b04', '#f3d98b', '#f2aa55'],
  ['#5c1a4a', '#160410', '#ffe6f6', '#ff9bd6'],
  ['#f2c14e', '#b9821a', '#1a1104', '#1a1104'],
  ['#30343b', '#0b0c0f', '#eef1f5', '#9fb3c8'],
  ['#123c69', '#041020', '#dbeaff', '#f2aa55'],
  ['#4b2a1a', '#120904', '#ffe9d6', '#f2aa55'],
  ['#d9d4ca', '#9e978a', '#0a0a0a', '#7a1414'],
  ['#222a44', '#080b16', '#e3e8ff', '#9fb3c8'],
  ['#6b2f8f', '#1a0826', '#f6e8ff', '#ffd166'],
  ['#ff7a59', '#c2410c', '#1a0a04', '#1a0a04'],
  ['#e8d5ff', '#b49be0', '#1b0b33', '#5b21b6'],
  ['#ffd6c9', '#f4a58a', '#2a0f06', '#9a3412'],
  ['#0b0d26', '#000000', '#e7e9ff', '#8fd3ff'],
  ['#b91c4b', '#4a0a1e', '#ffe4ec', '#ffd166'],
  ['#c7d2fe', '#818cf8', '#0b0f3a', '#1e1b4b'],
  ['#fde68a', '#f59e0b', '#1f1300', '#7c2d12'],
];
const LAYOUTS: PosterLayout[] = ['slab', 'quote', 'number', 'frame'];
const V: Record<string, Verdict> = { U: 'Unclear', C: 'Confirmed', M: 'Missing', X: 'Conflict' };

/** [title, the client's line, verdict]. Every title and every line is unique. */
const REQUESTS: [string, string, string][] = [
  ['QUICKLY.', 'Build a modern website quickly', 'U'],
  ['MODERN', 'something clean and modern pls', 'U'],
  ['ASAP', 'budget around ₹25,000. need it ASAP', 'U'],
  ['NO LOGIN', 'online ordering with payments but no login', 'C'],
  ['5 PAGES', 'Home, Projects, About, Team and Contact', 'C'],
  ['BY 10 DEC?', 'launch by 10 Dec. Actually end of January', 'X'],
  ['PREMIUM', 'need a logo that feels premium', 'U'],
  ['THE SALON', 'a booking app for our salon', 'M'],
  ['THE BAKERY', 'we run a small bakery and want a website', 'C'],
  ['WHO WRITES IT?', 'we have not figured out who writes the copy yet', 'M'],
  ['WORDPRESS OR WEBFLOW', 'whichever you recommend', 'U'],
  ['4–5 PAGES', 'probably 4-5 pages, maybe a blog later', 'U'],
  ['THE VASE', 'I want the vase to turn as visitors scroll', 'C'],
  ['NO 3D MODEL', 'I have photos but no 3D model', 'M'],
  ['₹40K-ISH', 'around 40k, flexible', 'U'],
  ['STATIC.', 'I like their intro. Ours should be static', 'C'],
  ['LIKE APPLE', 'make it look like Apple but cheaper', 'U'],
  ['GO VIRAL', 'we want the launch video to go viral', 'U'],
  ['SOMETIME SOON', 'sometime soon, no rush but soon', 'U'],
  ['THE GYM', 'members should book classes from their phone', 'C'],
  ['DARK MODE?', 'maybe dark mode, not sure yet', 'U'],
  ['HINDI TOO', 'English site, Hindi version later', 'C'],
  ['WHATSAPP', 'customers should message us on WhatsApp', 'C'],
  ['THE CLINIC', 'patients book slots, doctors see the list', 'C'],
  ['NO BUDGET YET', 'we will talk money once we see a design', 'M'],
  ['FIRST ON GOOGLE', 'it must be first on Google', 'U'],
  ['THE CAFÉ', 'menu, hours and a map, that is all', 'C'],
  ['FOR GEN Z', 'it should feel young, for Gen Z', 'U'],
  ['BEFORE DIWALI', 'live before Diwali, or maybe after', 'X'],
  ['RAZORPAY', 'take payments with Razorpay', 'C'],
  ['THE PODCAST', 'episode pages with a player and transcripts', 'C'],
  ['JUST A LANDING', 'one landing page, nothing fancy', 'C'],
  ['AND AN APP', 'website first, and then an app as well', 'U'],
  ['WHO HOSTS?', 'no idea about domain or hosting', 'M'],
  ['LOGO LATER', 'the logo is being redone, use the old one for now', 'X'],
  ['3 WEEKS', 'three weeks, but I am travelling for one of them', 'X'],
  ['LIKE NETFLIX', 'rows of videos, like Netflix', 'U'],
  ['CHATBOT', 'add an AI chatbot that answers everything', 'U'],
  ['THE CA FIRM', 'a simple site for our accounting firm', 'C'],
  ['CONTACT FORM', 'a contact form that emails me', 'C'],
  ['MOBILE FIRST', 'most of our visitors are on phones', 'C'],
  ['FAST + FANCY', 'lots of animations but it must load fast', 'X'],
  ['THE WEDDING', 'an RSVP page for 300 guests', 'C'],
  ['MAX ₹15K', 'hard limit, fifteen thousand', 'C'],
  ['COPY?', 'not sure who writes the text', 'M'],
  ['LIKE STRIPE', 'that Stripe kind of gradient feel', 'U'],
  ['THE SHOP', 'sell 40 products, maybe 400 later', 'U'],
  ['INSTAGRAM FEED', 'show our latest Instagram posts', 'C'],
  ['THE SCHOOL', 'notices, admissions and fee payment', 'C'],
  ['EDIT IT OURSELVES', 'we want to change the text ourselves', 'U'],
  ['EASY TO USE', 'easy enough for my parents to use', 'U'],
  ['THE TRUST', 'donations with an 80G receipt', 'C'],
  ['TWO LANGUAGES', 'Kannada and English, switch at the top', 'C'],
  ['A BLOG, MAYBE', 'a blog if there is time', 'U'],
  ['FREE HOSTING?', 'can it be hosted for free?', 'M'],
  ['NEXT MONTH', 'launch next month, mid-ish', 'U'],
  ['THE BAND', 'tour dates and a merch store', 'C'],
  ['COOL', 'just make it cool', 'U'],
  ['DELIVERY AREA', 'check if we deliver to your pincode', 'C'],
  ['NO COOKIES', 'no tracking, no cookie banner', 'C'],
  ['LOGIN + NO LOGIN', 'guests can order, members get points', 'X'],
  ['REAL ESTATE', 'listings with filters and a map', 'C'],
  ['LIKE AIRBNB', 'photos, calendar and reviews, like Airbnb', 'U'],
  ['SUPER FAST', 'it has to be super fast', 'U'],
  ['THE NGO', 'volunteers sign up for weekend drives', 'C'],
  ['NO PHOTOS YET', 'we do not have any photos yet', 'M'],
  ['BY MONDAY', 'just need it by Monday', 'U'],
  ['ADMIN PANEL', 'a dashboard to see every order', 'C'],
  ['THE TUTOR', 'parents book a free trial class', 'C'],
  ['FUN BUT SERIOUS', 'playful but serious, you know?', 'X'],
  ['PDF MENU', 'upload the menu as a PDF', 'C'],
  ['GST INVOICES', 'send GST invoices automatically', 'C'],
  ['10 PAGES MAX', 'not more than ten pages', 'C'],
  ['BRAND COLOURS?', 'use our colours, we will send them', 'M'],
  ['THE ARCHIVE', '2,000 scanned prints, searchable', 'C'],
  ['FULLY CUSTOM', 'fully custom, no templates', 'U'],
  ['TEMPLATE OK', 'a template is fine if it looks good', 'C'],
  ['PAY ON LAUNCH', 'we pay when it is live, no advance', 'C'],
  ['GOOGLE REVIEWS', 'show our Google reviews on the home page', 'C'],
  ['THE STUDIO', 'a portfolio with big images, like a magazine', 'C'],
  ['REFERENCES?', 'I will send some sites I like', 'M'],
  ['SUBSCRIPTIONS', 'monthly boxes that renew automatically', 'C'],
  ['HANDOVER', 'train my team to update it', 'C'],
  ['LIVE CHAT', 'live chat from 9 to 6', 'C'],
  ['THE TEMPLE', 'timings, events and online seva booking', 'C'],
  ['VIDEO HERO', 'a video on the very first screen', 'C'],
  ['CHEAP BUT GOOD', 'cheap but good quality', 'X'],
  ['SIGN-OFF?', 'not sure who approves the design', 'M'],
  ['2 WEEKS FLAT', 'two weeks, no extensions', 'C'],
  ['MAINTENANCE?', 'will you maintain it after launch?', 'M'],
  ['QR MENU', 'tables scan a QR code to order', 'C'],
  ['THE FARM', 'sell mangoes when they are in season', 'C'],
  ['STOCK PHOTOS', 'use stock photos for now', 'C'],
  ['LIKE CANVA', 'let customers design their own card', 'U'],
  ['NEWSLETTER', 'a newsletter signup at the bottom', 'C'],
  ['THE LAW FIRM', 'sober, trustworthy, nothing flashy', 'U'],
  ['VISITOR COUNT', 'see how many people visit', 'C'],
  ['SCREEN READERS', 'it must work with screen readers', 'C'],
  ['THE HOSTEL', 'rooms, prices and a booking form', 'C'],
  ['SOON-ISH', 'soon-ish, after the funding round', 'U'],
  ['50 PRODUCTS', 'fifty products, each in three sizes', 'C'],
  ['RETURNS?', 'we have not decided a returns policy', 'M'],
  ['OUR DOMAIN', 'we already own the .in domain', 'C'],
  ['THE BOUTIQUE', 'a lookbook first, then a shop', 'C'],
  ['LIKE LINKEDIN', 'member profiles and a feed', 'U'],
  ['NO APP', 'no app, just the website', 'C'],
  ['THE EVENT', 'tickets for a one-day conference', 'C'],
  ['DATE TBD', 'the date depends on the venue', 'M'],
  ['PIXEL PERFECT', 'match the Figma file exactly', 'C'],
  ['THE KITCHEN', 'recipes with a shopping list', 'C'],
];

export const POSTERS: PosterDesign[] = REQUESTS.map(([title, line, v], i) => {
  const [b0, b1, ink, mark] = PALETTES[(i * 5) % PALETTES.length]!;
  return { title, line, verdict: V[v]!, bg: [b0, b1], ink, mark, layout: LAYOUTS[(i * 3 + Math.floor(i / 11)) % LAYOUTS.length]! };
});

export const CELL_W = 192;
export const CELL_H = Math.round((CELL_W * 40) / 27); // 284
export const ATLAS_COLS = 11;
export const ATLAS_ROWS = Math.ceil(POSTERS.length / ATLAS_COLS);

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

/** Largest title size (≤ max) that fits in `lines` lines across `width`. */
function fitTitle(ctx: CanvasRenderingContext2D, title: string, width: number, max: number, maxLines: number): { size: number; lines: string[] } {
  let size = max;
  let lines: string[] = [];
  do {
    ctx.font = `700 ${size}px "Zilla Slab", Georgia, serif`;
    lines = wrap(ctx, title, width);
    size -= 3;
  } while ((lines.length > maxLines || lines.some((l) => ctx.measureText(l).width > width)) && size > 20);
  return { size: size + 3, lines };
}

function verdictMark(ctx: CanvasRenderingContext2D, d: PosterDesign, x: number, y: number, len: number): void {
  ctx.strokeStyle = d.mark;
  ctx.lineWidth = 5;
  if (d.verdict === 'Missing') {
    ctx.setLineDash([]);
    ctx.strokeRect(x, y, 90, 16);
  } else {
    ctx.setLineDash(d.verdict === 'Confirmed' ? [] : [13, 9]);
    ctx.beginPath();
    ctx.moveTo(x, y + 6);
    ctx.lineTo(x + len, y + 6);
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

/** Draws one poster into a cell. Works in a 2×-wide virtual space (see the file header). */
function drawPoster(ctx: CanvasRenderingContext2D, d: PosterDesign, x: number, y: number): void {
  const vw = CELL_W * 2;
  const vh = CELL_H;
  const pad = 26;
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

  // Soft key light from the upper left and a subtle diagonal sheen (fast on mobile CPUs).
  const glow = ctx.createRadialGradient(vw * 0.22, vh * 0.12, 0, vw * 0.22, vh * 0.12, vw * 0.9);
  glow.addColorStop(0, 'rgba(255,255,255,0.16)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, vw, vh);

  const sheen = ctx.createLinearGradient(0, 0, vw, vh);
  sheen.addColorStop(0, 'rgba(255,255,255,0.05)');
  sheen.addColorStop(0.55, 'rgba(255,255,255,0)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.08)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, vw, vh);
  ctx.textBaseline = 'top';
  const quote = `“${d.line}”`;

  if (d.layout === 'quote') {
    // A big quotation mark, the client's line as the headline, the title as the credit.
    ctx.fillStyle = d.mark;
    ctx.font = '700 120px "Zilla Slab", Georgia, serif';
    ctx.fillText('“', pad - 6, 6);
    ctx.fillStyle = d.ink;
    ctx.font = 'italic 400 30px "Spectral", Georgia, serif';
    wrap(ctx, d.line, vw - pad * 2).slice(0, 4).forEach((l, i) => ctx.fillText(l, pad, 104 + i * 36));
    ctx.font = '700 26px "Zilla Slab", Georgia, serif';
    ctx.fillText(d.title, pad, vh - pad - 64);
    verdictMark(ctx, d, pad, vh - pad - 34, 150);
  } else if (d.layout === 'number') {
    // The title alone, as big as it will go.
    const { size, lines } = fitTitle(ctx, d.title, vw - pad * 2, 132, 2);
    const lh = size * 0.98;
    const top = vh * 0.42 - (lines.length * lh) / 2;
    ctx.fillStyle = d.ink;
    lines.forEach((l, i) => ctx.fillText(l, pad, top + i * lh));
    verdictMark(ctx, d, pad, top + lines.length * lh + 6, Math.min(vw - pad * 2, 280));
    ctx.font = 'italic 400 21px "Spectral", Georgia, serif';
    ctx.globalAlpha = 0.85;
    wrap(ctx, quote, vw - pad * 2).slice(0, 1).forEach((l) => ctx.fillText(l, pad, vh - pad - 62));
    ctx.globalAlpha = 1;
  } else if (d.layout === 'frame') {
    // An inset frame with a round verdict stamp, like a festival one-sheet.
    ctx.strokeStyle = d.ink;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 3;
    ctx.strokeRect(14, 14, vw - 28, vh - 28);
    ctx.globalAlpha = 1;
    const { size, lines } = fitTitle(ctx, d.title, vw - pad * 2 - 70, 64, 2);
    ctx.fillStyle = d.ink;
    lines.forEach((l, i) => ctx.fillText(l, pad + 6, 40 + i * size));
    ctx.beginPath();
    ctx.arc(vw - pad - 30, 62, 28, 0, Math.PI * 2);
    ctx.strokeStyle = d.mark;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = d.mark;
    ctx.font = '700 28px "Zilla Slab", Georgia, serif';
    const letter = d.verdict === 'Conflict' ? '!' : d.verdict[0]!;
    ctx.fillText(letter, vw - pad - 30 - ctx.measureText(letter).width / 2, 48);
    ctx.fillStyle = d.ink;
    ctx.font = 'italic 400 24px "Spectral", Georgia, serif';
    ctx.globalAlpha = 0.9;
    const quoteTop = Math.max(vh * 0.5, 40 + lines.length * size + 14);
    wrap(ctx, quote, vw - pad * 2 - 12).slice(0, quoteTop > vh * 0.56 ? 2 : 3).forEach((l, i) => ctx.fillText(l, pad + 6, quoteTop + i * 30));
    ctx.globalAlpha = 1;
  } else {
    // Slab: heavy title in the upper half, the mark, then the client's line as a tagline.
    const { size, lines } = fitTitle(ctx, d.title, vw - pad * 2, 72, 2);
    const lh = size * 1.02;
    const top = vh * 0.36 - (lines.length * lh) / 2;
    ctx.fillStyle = d.ink;
    lines.forEach((l, i) => ctx.fillText(l, pad, top + i * lh));
    verdictMark(ctx, d, pad, top + lines.length * lh + 8, Math.min(vw - pad * 2, 270));
    ctx.font = 'italic 400 23px "Spectral", Georgia, serif';
    ctx.globalAlpha = 0.86;
    wrap(ctx, quote, vw - pad * 2).slice(0, 2).forEach((l, i) => ctx.fillText(l, pad, vh * 0.66 + i * 28));
    ctx.globalAlpha = 1;
  }

  // Billing block: verdict and studio credit.
  ctx.font = '500 16px "Libre Franklin", system-ui, sans-serif';
  ctx.fillStyle = d.mark;
  ctx.fillText(d.verdict.toUpperCase(), pad, vh - pad - 16);
  ctx.fillStyle = d.ink;
  ctx.globalAlpha = 0.6;
  const credit = 'A BRIEFREADY REVIEW';
  ctx.fillText(credit, vw - pad - ctx.measureText(credit).width, vh - pad - 16);
  ctx.globalAlpha = 1;
  ctx.restore();
}

/** Draws every poster into one atlas canvas. Returns null where canvas is unavailable (tests, old browsers). */
export function drawPosterAtlas(opts?: { scale?: number }): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const scale = Math.max(0.25, Math.min(1, opts?.scale ?? 1));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(CELL_W * ATLAS_COLS * scale);
  canvas.height = Math.round(CELL_H * ATLAS_ROWS * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (scale !== 1) ctx.scale(scale, scale);
  POSTERS.forEach((d, i) => {
    drawPoster(ctx, d, (i % ATLAS_COLS) * CELL_W, Math.floor(i / ATLAS_COLS) * CELL_H);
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
