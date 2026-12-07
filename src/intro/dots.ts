/**
 * Dot-matrix reveal. A full-screen field of dim dots ignites in a ripple from the product window;
 * dots inside the window take the shape of its real layout (text lines, marks, the button), then
 * grow into a solid mosaic that matches the window's colours while the real window sharpens in.
 */

export type DotKind = 'frame' | 'text' | 'confirmed' | 'unclear' | 'accent';

export interface DotRect {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: DotKind;
}

const KINDS: DotKind[] = ['frame', 'text', 'confirmed', 'unclear', 'accent'];
/** Classification order: the first matching rect wins. */
const PRIORITY: DotKind[] = ['confirmed', 'unclear', 'accent', 'text', 'frame'];

type Rgb = [number, number, number];
const GLOW: Record<DotKind, Rgb> = {
  frame: [245, 245, 240],
  text: [245, 245, 240],
  confirmed: [70, 204, 164],
  unclear: [242, 170, 85],
  accent: [70, 204, 164],
};
const GLOW_ALPHA: Record<DotKind, number> = { frame: 0.2, text: 0.95, confirmed: 1, unclear: 1, accent: 1 };
/** Mosaic colours, sampled by eye from the real window so the cross-fade lands on it. */
const FINAL: Record<DotKind, Rgb> = {
  frame: [252, 252, 249],
  text: [60, 78, 76],
  confirmed: [196, 226, 214],
  unclear: [246, 214, 180],
  accent: [18, 100, 84],
};

const T_SHARP = 1500;
const T_SHARP_LEN = 850;
const T_END = T_SHARP + T_SHARP_LEN + 200;

function isDotKind(v: string | undefined): v is DotKind {
  return v !== undefined && (KINDS as string[]).includes(v);
}

/** Reads the product window's real layout: the frame, each text line, each mark and the button. */
export function collectDotRects(root: HTMLElement): DotRect[] {
  const out: DotRect[] = [];
  const r = root.getBoundingClientRect();
  out.push({ x: r.left, y: r.top, w: r.width, h: r.height, kind: 'frame' });
  root.querySelectorAll<HTMLElement>('[data-dot]').forEach((el) => {
    const kind = el.dataset.dot;
    if (!isDotKind(kind)) return;
    if (kind === 'text') {
      const range = document.createRange();
      range.selectNodeContents(el);
      for (const b of Array.from(range.getClientRects())) {
        if (b.width < 2) continue;
        out.push({ x: b.left, y: b.top + b.height * 0.22, w: b.width, h: b.height * 0.56, kind });
      }
      range.detach();
    } else {
      const b = el.getBoundingClientRect();
      out.push({ x: b.left, y: b.top, w: b.width, h: b.height, kind });
    }
  });
  return out;
}

function sprite(rgb: Rgb): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 48;
  const g = c.getContext('2d');
  if (!g) return c;
  const grad = g.createRadialGradient(24, 24, 0, 24, 24, 24);
  const [r, gr, b] = rgb;
  grad.addColorStop(0, `rgba(${r},${gr},${b},1)`);
  grad.addColorStop(0.09, `rgba(${r},${gr},${b},1)`);
  grad.addColorStop(0.16, `rgba(${r},${gr},${b},0.42)`);
  grad.addColorStop(0.45, `rgba(${r},${gr},${b},0.1)`);
  grad.addColorStop(1, `rgba(${r},${gr},${b},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 48, 48);
  return c;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (v: number) => {
  const t = v < 0 ? 0 : v > 1 ? 1 : v;
  return t * t * (3 - 2 * t);
};

export interface DotOptions {
  spacing: number;
  onSharpen: () => void;
  onDone: () => void;
}

/** Plays the reveal on `canvas`. Returns a cancel function. */
export function playDotMatrix(canvas: HTMLCanvasElement, rects: DotRect[], opts: DotOptions): () => void {
  const ctx = canvas.getContext('2d');
  const W = canvas.clientWidth;
  const H = canvas.clientHeight;
  if (!ctx || W === 0 || H === 0 || rects.length === 0) {
    opts.onSharpen();
    opts.onDone();
    return () => {};
  }
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const s = opts.spacing;
  const frame = rects[0]!;
  const cx = frame.x + frame.w / 2;
  const cy = frame.y + frame.h / 2;
  const maxD = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy));
  const byPriority = PRIORITY.map((k) => rects.filter((r) => r.kind === k));

  /** Background field dots and product dots: position, ignition delay and kind index. */
  const field: { x: number; y: number; d: number }[] = [];
  const prod: { x: number; y: number; d: number; k: number }[] = [];

  for (let y = s / 2; y < H; y += s) {
    for (let x = s / 2; x < W; x += s) {
      const dist = Math.hypot(x - cx, y - cy) / maxD;
      let kind = -1;
      byPriority.forEach((list, p) => {
        if (kind >= 0) return;
        if (list.some((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h)) {
          kind = KINDS.indexOf(PRIORITY[p]!);
        }
      });
      if (kind < 0) field.push({ x, y, d: dist * 760 + Math.random() * 160 });
      else prod.push({ x, y, d: dist * 900 + Math.random() * 140, k: kind });
    }
  }

  const sprites = KINDS.map((k) => sprite(GLOW[k]));
  const glowAlpha = KINDS.map((k) => GLOW_ALPHA[k]);
  const t0 = performance.now();
  let raf = 0;
  let sharpened = false;
  let finished = false;

  const draw = (now: number) => {
    const t = now - t0;
    ctx.clearRect(0, 0, W, H);

    // Background field, batched into 8 brightness steps.
    const fieldFade = 1 - smooth((t - T_SHARP) / 520);
    if (fieldFade > 0) {
      ctx.fillStyle = 'rgb(245,245,240)';
      for (let b = 1; b <= 8; b++) {
        ctx.beginPath();
        let any = false;
        for (const f of field) {
          const ign = Math.min(1, Math.max(0, (t - f.d) / 260));
          if (Math.ceil(ign * 8) !== b) continue;
          ctx.rect(f.x - 0.8, f.y - 0.8, 1.6, 1.6);
          any = true;
        }
        if (any) {
          ctx.globalAlpha = 0.16 * (b / 8) * fieldFade;
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }

    const sharp = smooth((t - T_SHARP) / T_SHARP_LEN);

    if (sharp < 1) {
      ctx.globalCompositeOperation = 'lighter';
      const g = s * 2.6;
      for (const dot of prod) {
        const local = t - dot.d;
        if (local <= 0) continue;
        const ign = Math.min(1, local / 200);
        const flash = local < 340 ? 1 + 0.9 * Math.sin((Math.PI * local) / 340) : 1;
        const a = (glowAlpha[dot.k] ?? 1) * ign * flash * (1 - sharp);
        const img = sprites[dot.k];
        if (a <= 0.01 || !img) continue;
        ctx.globalAlpha = Math.min(1, a);
        ctx.drawImage(img, dot.x - g / 2, dot.y - g / 2, g, g);
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }

    if (sharp > 0) {
      KINDS.forEach((kind, k) => {
        const from = GLOW[kind];
        const to = FINAL[kind];
        ctx.fillStyle = `rgb(${Math.round(lerp(from[0], to[0], sharp))},${Math.round(lerp(from[1], to[1], sharp))},${Math.round(lerp(from[2], to[2], sharp))})`;
        ctx.beginPath();
        for (const dot of prod) {
          if (dot.k !== k) continue;
          const local = smooth((t - T_SHARP - dot.d * 0.25) / (T_SHARP_LEN * 0.8));
          const size = lerp(1.6, s + 0.7, local);
          ctx.rect(dot.x - size / 2, dot.y - size / 2, size, size);
        }
        ctx.globalAlpha = Math.min(1, sharp * 1.4);
        ctx.fill();
      });
      ctx.globalAlpha = 1;
    }

    canvas.style.opacity = String(1 - smooth((t - T_SHARP - 520) / 560));

    if (!sharpened && t >= T_SHARP + 200) {
      sharpened = true;
      opts.onSharpen();
    }
    if (t >= T_END) {
      finished = true;
      ctx.clearRect(0, 0, W, H);
      opts.onDone();
      return;
    }
    raf = requestAnimationFrame(draw);
  };
  raf = requestAnimationFrame(draw);

  return () => {
    cancelAnimationFrame(raf);
    if (!finished) ctx.clearRect(0, 0, W, H);
  };
}
