/**
 * The dot sheet (round 5, Thanmay's brief): the earlier field's sheet, a dotted product window that rains
 * in under gravity and lands with a spring bounce, now with "BriefReady" printed inside it in thousands of
 * characters of a real brief (the Terminal reference: a picture made of its own text) instead of nameless
 * dots. Unclear words in that text keep the amber of an Unclear mark. A deep field of round stars sits
 * around the sheet; the sheet sits behind the letters so the camera lean shows the depth between them.
 *
 * Interaction: the pointer pushes the letters and the sheet away as it moves; pressing opens a gravity well
 * that pulls them in, swirling and rising toward the camera; letting go springs them home in a ripple.
 * Works with mouse, pen and touch.
 *
 * resolve() pulls every glyph onto its exact letter cell and crossfades it into the solid title (the same
 * mask the glyphs were sampled from, so they line up) while the sheet fades; exit() pushes the title through.
 *
 * Physics runs on the CPU in typed arrays (semi-implicit Euler, fixed 1/120 s substeps); WebGL only draws.
 */
import * as THREE from 'three';
import { drawGlyphAtlas, FILL_TEXT, GLYPH_COLS, GLYPH_ROWS, onEdge, printText, sampleMask, wordmarkMask } from './glyphs';

export const PHYS = {
  gravity: 2600,
  spring: 42,
  damping: 7.2,
  repelRadius: 85,
  repelForce: 62000,
  hoverPullRadius: 320,
  hoverPullForce: 120000,
  hoverSwirl: 0.42,
  wellForce: 9.2e6,
  wellRange: 640,
  wellFarForce: 1100,
  wellSwirl: 0.82,
  maxSpeed: 3400,
} as const;

/** One physics substep for glyph `i`. Exported for tests. */
export function stepDot(
  p: Float32Array,
  v: Float32Array,
  home: Float32Array,
  i: number,
  dt: number,
  falling: boolean,
  pointer: { x: number; y: number; active: boolean; pressed: boolean },
): void {
  const o = i * 3;
  let ax = 0;
  let ay = 0;
  let az = 0;
  if (falling) {
    ay -= PHYS.gravity;
  } else {
    ax += (home[o]! - p[o]!) * PHYS.spring;
    ay += (home[o + 1]! - p[o + 1]!) * PHYS.spring;
    az += (home[o + 2]! - p[o + 2]!) * PHYS.spring;
    ax -= v[o]! * PHYS.damping;
    ay -= v[o + 1]! * PHYS.damping;
    az -= v[o + 2]! * PHYS.damping;
  }
  if (pointer.active) {
    const dx = p[o]! - pointer.x;
    const dy = p[o + 1]! - pointer.y;
    const d2 = dx * dx + dy * dy + 1;
    const d = Math.sqrt(d2);
    if (pointer.pressed) {
      // Strong magnetic gravity well: pulls nearby AND far dots in, swirls tangentially, and lifts toward camera.
      const nearF = PHYS.wellForce / (d2 + 1400);
      const farF = d < PHYS.wellRange ? (1 - d / PHYS.wellRange) * PHYS.wellFarForce : 0;
      const f = nearF + farF;
      ax -= (dx / d) * f;
      ay -= (dy / d) * f;
      ax += (-dy / d) * f * PHYS.wellSwirl;
      ay += (dx / d) * f * PHYS.wellSwirl;
      az += f * 0.45;
    } else if (d < PHYS.repelRadius) {
      // Gentle close-cursor deflection so text stays readable right under the pointer tip.
      const f = (1 - d / PHYS.repelRadius) * PHYS.repelForce * 0.02;
      ax += (dx / d) * f;
      ay += (dy / d) * f;
      az += f * 0.15;
    } else if (d < PHYS.hoverPullRadius) {
      // Outer magnetic aura: hovering pulls surrounding letters and sheet dots inward toward the pointer.
      const t = 1 - (d - PHYS.repelRadius) / (PHYS.hoverPullRadius - PHYS.repelRadius);
      const f = (t * PHYS.hoverPullForce) / (d + 80);
      ax -= (dx / d) * f;
      ay -= (dy / d) * f;
      ax += (-dy / d) * f * PHYS.hoverSwirl;
      ay += (dx / d) * f * PHYS.hoverSwirl;
      az += f * 0.18;
    }
  }
  v[o] = v[o]! + ax * dt;
  v[o + 1] = v[o + 1]! + ay * dt;
  v[o + 2] = v[o + 2]! + az * dt;
  const sp = Math.hypot(v[o]!, v[o + 1]!, v[o + 2]!);
  if (sp > PHYS.maxSpeed) {
    const k = PHYS.maxSpeed / sp;
    v[o] = v[o]! * k;
    v[o + 1] = v[o + 1]! * k;
    v[o + 2] = v[o + 2]! * k;
  }
  p[o] = p[o]! + v[o]! * dt;
  p[o + 1] = p[o + 1]! + v[o + 1]! * dt;
  p[o + 2] = p[o + 2]! + v[o + 2]! * dt;
}

const hex = (h: number): [number, number, number] => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
/** Warm paper white for the letters, the app's amber for Unclear words, a cool grey for the stars. */
const INK = hex(0xf6f4ee);
const AMBER = hex(0xffb938);
const STAR = hex(0xb9bcc6);
/** The sheet: a bright dotted border and header marks, like the product window of the earlier field. */
const SHEET_EDGE = hex(0xeceae4);
const SHEET_MARK = hex(0xf6f4ee);
/** The sheet sits behind the letters, so the camera lean shows the depth between them. */
const SHEET_Z = -26;

/** Sprite size relative to the line height (glyphs fill 54/64 of a sprite): letters read as solid. */
const CELL = 1.32;
/** The solid title shows faintly under the glyphs while they are live, so the word reads at a glance. */
const UNDERLAY = 0.09;

const VERT = /* glsl */ `
  attribute vec3 color;
  attribute float size;
  attribute float alpha;
  attribute float glyph;
  uniform float uScale;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vGlyph;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(size * uScale / -mv.z, 1.0, 64.0);
    vColor = color;
    vAlpha = alpha;
    vGlyph = glyph;
  }
`;

const FRAG = /* glsl */ `
  uniform sampler2D uAtlas;
  uniform vec2 uGrid;
  uniform float uFade;
  uniform float uStars;
  uniform float uSheet;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vGlyph;
  void main() {
    float a;
    if (vGlyph < -0.5) {
      // Round dots: the deep star field (-1) and the sheet the title sits on (-2), each with its own fade.
      vec2 c = gl_PointCoord - 0.5;
      float r = length(c);
      if (r > 0.5) discard;
      a = (smoothstep(0.5, 0.18, r) + exp(-r * r * 18.0) * 0.6) * (vGlyph < -1.5 ? uSheet : uStars);
    } else {
      // A character from the atlas (16 columns; the canvas is flipped on upload).
      float col = mod(vGlyph, uGrid.x);
      float row = floor(vGlyph / uGrid.x + 0.001);
      vec2 uv = vec2((col + gl_PointCoord.x) / uGrid.x, 1.0 - (row + gl_PointCoord.y) / uGrid.y);
      a = texture2D(uAtlas, uv).a * uFade;
    }
    a *= vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor * a, a);
  }
`;

/** Opaque bounding box of a mask, in canvas px, padded by 2 px. */
/** True when WebGL runs on a CPU rasteriser (no GPU acceleration). */
export function softwareGl(renderer: { getContext(): WebGLRenderingContext | WebGL2RenderingContext }): boolean {
  try {
    const gl = renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
    return /swiftshader|llvmpipe|softpipe|software/i.test(name);
  } catch {
    return false;
  }
}

export function maskBounds(rgba: Uint8ClampedArray, w: number, h: number, threshold = 8): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = w;
  let y0 = h;
  let x1 = 0;
  let y1 = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if ((rgba[(y * w + x) * 4 + 3] ?? 0) < threshold) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < x0) return { x0: 0, y0: 0, x1: w, y1: h };
  return { x0: Math.max(0, x0 - 2), y0: Math.max(0, y0 - 2), x1: Math.min(w, x1 + 3), y1: Math.min(h, y1 + 3) };
}

export interface DotField {
  /** Lays the title out for the current screen size (call once fonts are ready, and on resize). */
  build(): void;
  /** Pulls every glyph onto its letter and crossfades into the solid title. */
  resolve(ms: number): Promise<void>;
  /** Pushes the solid title toward the camera and fades everything out. */
  exit(ms: number): Promise<void>;
  /** True once the title has settled after build. */
  settled(): boolean;
  /** Number of text glyphs in the title (0 before build). */
  glyphs(): number;
  stop(): void;
}

export function startDotField(host: HTMLElement, opts: { reduced: boolean; onSettled?: () => void }): DotField | null {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, powerPreference: 'high-performance' });
  } catch {
    return null;
  }
  const atlasCanvas = drawGlyphAtlas();
  if (!atlasCanvas) {
    renderer.dispose();
    return null;
  }
  // Without a GPU (Chrome falls back to SwiftShader or llvmpipe), filling the screen is the cost, so draw
  // at three quarters of a CSS pixel there. With a GPU, full sharpness up to 2x.
  const dpr = softwareGl(renderer) ? 0.75 : Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.className = 'intro-dots';
  host.append(canvas);

  const atlas = new THREE.CanvasTexture(atlasCanvas);
  atlas.generateMipmaps = true;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  atlas.magFilter = THREE.LinearFilter;

  const scene = new THREE.Scene();
  const FOV = 40;
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 20000);
  let W = 0;
  let H = 0;
  let camZ = 1000;
  const material = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uScale: { value: 1 },
      uFade: { value: 1 },
      uStars: { value: 1 },
      uSheet: { value: 1 },
      uAtlas: { value: atlas },
      uGrid: { value: new THREE.Vector2(GLYPH_COLS, GLYPH_ROWS) },
    },
  });
  // The solid title: the very mask the glyphs were sampled from, so the crossfade lines up exactly.
  const titleMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, color: new THREE.Color(...INK) });
  const title = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), titleMat);
  scene.add(title);
  let titleTex: THREE.CanvasTexture | null = null;
  let titleBox = { x: 0, y: 0, w: 1, h: 1 };

  const size = () => {
    W = Math.max(1, host.clientWidth || window.innerWidth || 1);
    H = Math.max(1, host.clientHeight || window.innerHeight || 1);
    renderer.setSize(W, H, false);
    canvas.style.width = `${W}px`;
    canvas.style.height = `${H}px`;
    camera.aspect = W / H;
    // At this distance one world unit at z = 0 is exactly one CSS pixel.
    camZ = H / (2 * Math.tan((FOV * Math.PI) / 360));
    camera.position.set(0, 0, camZ);
    camera.updateProjectionMatrix();
    material.uniforms.uScale!.value = camZ * dpr;
  };
  size();

  let geometry = new THREE.BufferGeometry();
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  scene.add(points);

  let count = 0;
  let nText = 0;
  let pos = new Float32Array(0);
  let vel = new Float32Array(0);
  let home = new Float32Array(0);
  let alp = new Float32Array(0);
  let alpT = new Float32Array(0);
  let delay = new Float32Array(0);
  /** 1 once a dot has fallen onto its spot (the spring takes over from gravity). */
  let landed = new Uint8Array(0);
  let nSheet = 0;
  let from = new Float32Array(0);
  let started = 0;
  let isSettled = false;
  let settledFired = false;
  let mode: 'live' | 'resolve' | 'exit' = 'live';
  const pointer = { x: 0, y: 0, active: false, pressed: false };
  const lean = { x: 0, y: 0 };

  const build = () => {
    size();
    mode = 'live';
    material.uniforms.uFade!.value = 1;
    material.uniforms.uStars!.value = 1;
    material.uniforms.uSheet!.value = 1;
    titleMat.opacity = opts.reduced ? UNDERLAY : 0;
    const mask = wordmarkMask(W, H, Math.max(1, dpr));
    titleTex?.dispose();
    titleTex = null;
    let slots: { x: number; y: number; edge: boolean }[] = [];
    // Line height of the printed text, and a monospace advance (0.6 of it) along each line, so every row
    // inside the letters reads as a real line of text. Fine enough to read, light enough to stay at 60 fps.
    const step = Math.max(6, Math.min(9, W / 170));
    const advance = step * 0.6;
    const topSafe = W < 720 ? 112 : 84;
    let bottomSafe = Math.max(topSafe + 160, H - (W < 720 ? 148 : 132));
    let padX = 28;
    let padTop = 44;
    let padBot = 40;
    let dy = 0;
    if (mask) {
      // Draw only the title's bounding box, from a texture cut to that box and drawn at about one texel
      // per pixel (no mipmaps): sampling the full-screen mask cost more than every glyph together.
      const b = maskBounds(mask.data, mask.cw, mask.ch);
      const crop = document.createElement('canvas');
      crop.width = Math.max(1, b.x1 - b.x0);
      crop.height = Math.max(1, b.y1 - b.y0);
      crop.getContext('2d')?.drawImage(mask.canvas, b.x0, b.y0, crop.width, crop.height, 0, 0, crop.width, crop.height);
      titleTex = new THREE.CanvasTexture(crop);
      titleTex.colorSpace = THREE.SRGBColorSpace;
      titleTex.generateMipmaps = false;
      titleTex.minFilter = THREE.LinearFilter;
      const tw = (b.x1 - b.x0) / mask.scale;
      const th = (b.y1 - b.y0) / mask.scale;
      const tyScreen = (b.y0 + b.y1) / 2 / mask.scale;
      const tbTop = tyScreen - th / 2;
      const tbBot = tyScreen + th / 2;
      bottomSafe = Math.max(topSafe + th + 48, H - (W < 720 ? 148 : 132));
      const avail = Math.max(th + 32, bottomSafe - topSafe);
      padX = Math.max(28, Math.min(80, th * 0.5));
      padTop = Math.min(Math.max(36, th * 0.55), Math.max(20, (avail - th) * 0.52));
      padBot = Math.min(Math.max(34, th * 0.5), Math.max(20, (avail - th) * 0.48));
      const sy0 = tbTop - padTop;
      const sy1 = tbBot + padBot;
      if (sy1 - sy0 > avail) {
        dy = (topSafe + bottomSafe) / 2 - tyScreen;
      } else if (sy0 < topSafe) {
        dy = topSafe - sy0;
      } else if (sy1 > bottomSafe) {
        dy = bottomSafe - sy1;
      }
      titleBox = { x: (b.x0 + b.x1) / 2 / mask.scale - W / 2, y: H / 2 - (tyScreen + dy), w: tw, h: th };
      title.scale.set(titleBox.w, titleBox.h, 1);
      title.position.set(titleBox.x, titleBox.y, 0);
      titleMat.map = titleTex;
      titleMat.needsUpdate = true;
      slots = sampleMask(mask.data, mask.cw, mask.ch, step * mask.scale, 128, advance * mask.scale).map((s) => ({
        x: s.x / mask.scale,
        y: s.y / mask.scale + dy,
        edge: onEdge(mask.data, mask.cw, mask.ch, s.x, s.y, step * mask.scale),
      }));
    }
    nText = slots.length;
    const printed = printText(nText, FILL_TEXT);
    // The sheet the title is printed on (the earlier field's product window): a dotted border with header
    // marks, in screen px, padded round the title and kept safely clear of the top hint and bottom CTA.
    const tb = { x0: titleBox.x - titleBox.w / 2 + W / 2, x1: titleBox.x + titleBox.w / 2 + W / 2, y0: H / 2 - titleBox.y - titleBox.h / 2, y1: H / 2 - titleBox.y + titleBox.h / 2 };
    const sheet = {
      x0: Math.max(12, tb.x0 - padX), x1: Math.min(W - 12, tb.x1 + padX),
      y0: Math.max(topSafe, tb.y0 - padTop), y1: Math.min(bottomSafe, tb.y1 + padBot),
    };
    const sheetDots: { x: number; y: number; mark: boolean }[] = [];
    const edgeStep = W < 720 ? 7 : 9;
    const run = (x0: number, x1: number, y: number, mark: boolean) => { for (let x = x0; x <= x1; x += edgeStep) sheetDots.push({ x, y, mark }); };
    run(sheet.x0, sheet.x1, sheet.y0, false);
    run(sheet.x0, sheet.x1, sheet.y1, false);
    for (let y = sheet.y0 + edgeStep; y < sheet.y1; y += edgeStep) {
      sheetDots.push({ x: sheet.x0, y, mark: false });
      sheetDots.push({ x: sheet.x1, y, mark: false });
    }
    // Header marks inside the top edge (app name left, place right) and a small block bottom left.
    const markStep = 4.5;
    const mrun = (x0: number, len: number, y: number) => { for (let x = x0; x <= x0 + len; x += markStep) sheetDots.push({ x, y, mark: true }); };
    const hy = sheet.y0 + Math.min(22, (tb.y0 - sheet.y0) * 0.45);
    mrun(sheet.x0 + 22, Math.min(90, (sheet.x1 - sheet.x0) * 0.12), hy);
    mrun(sheet.x1 - 22 - Math.min(64, (sheet.x1 - sheet.x0) * 0.08), Math.min(64, (sheet.x1 - sheet.x0) * 0.08), hy);
    const by = sheet.y1 - Math.min(20, (sheet.y1 - tb.y1) * 0.45);
    for (let r = 0; r < 3; r++) mrun(sheet.x0 + 22, Math.min(54, (sheet.x1 - sheet.x0) * 0.07), by - r * markStep);
    nSheet = sheetDots.length;
    // The deep field of stars around the sheet, for parallax; the sheet itself stays dark inside.
    const stars: { x: number; y: number; z: number }[] = [];
    const fs = W < 720 ? 20 : 26;
    for (let y = fs / 2; y < H; y += fs) {
      for (let x = fs / 2; x < W; x += fs) {
        if (x > sheet.x0 - 8 && x < sheet.x1 + 8 && y > sheet.y0 - 8 && y < sheet.y1 + 8) continue;
        stars.push({ x: x + (Math.random() - 0.5) * 10, y: y + (Math.random() - 0.5) * 10, z: -80 - Math.random() * 700 });
      }
    }
    count = nText + nSheet + stars.length;
    pos = new Float32Array(count * 3);
    vel = new Float32Array(count * 3);
    home = new Float32Array(count * 3);
    alp = new Float32Array(count);
    alpT = new Float32Array(count);
    delay = new Float32Array(count);
    const col = new Float32Array(count * 3);
    const siz = new Float32Array(count);
    const gly = new Float32Array(count);
    const wx = (x: number) => x - W / 2;
    const wy = (y: number) => H / 2 - y;
    slots.forEach((s, i) => {
      const o = i * 3;
      home[o] = wx(s.x);
      home[o + 1] = wy(s.y);
      // Edges sit a touch forward and read brightest; the inside of each letter is softer.
      home[o + 2] = s.edge ? 2 : -2 - Math.random() * 3;
      gly[i] = printed.glyph[i]!;
      col.set(printed.amber[i] ? AMBER : INK, o);
      siz[i] = step * CELL;
      alpT[i] = printed.amber[i] || s.edge ? 1 : 0.84 + Math.random() * 0.16;
      delay[i] = (s.x / W) * 0.35;
    });
    sheetDots.forEach((d, j) => {
      const i = nText + j;
      const o = i * 3;
      home[o] = wx(d.x);
      home[o + 1] = wy(d.y);
      home[o + 2] = SHEET_Z;
      gly[i] = -2;
      col.set(d.mark ? SHEET_MARK : SHEET_EDGE, o);
      siz[i] = d.mark ? 3.4 : 3;
      alpT[i] = d.mark ? 0.95 : 0.72;
      delay[i] = (d.x / W) * 0.35;
    });
    stars.forEach((st, j) => {
      const i = nText + nSheet + j;
      const o = i * 3;
      home[o] = wx(st.x);
      home[o + 1] = wy(st.y);
      home[o + 2] = st.z;
      gly[i] = -1;
      col.set(STAR, o);
      siz[i] = 2.6;
      alpT[i] = 0.38;
      delay[i] = Math.random() * 0.4;
    });
    landed = new Uint8Array(count);
    for (let i = 0; i < count; i++) {
      const o = i * 3;
      if (opts.reduced) {
        pos.set([home[o]!, home[o + 1]!, home[o + 2]!], o);
        alp[i] = alpT[i]!;
        landed[i] = 1;
        continue;
      }
      if (i < nText + nSheet) {
        // The letters and their sheet rain in from just above the top edge, left to right, and land with a
        // small spring bounce, as the earlier field did. Short drop, so the title stands within a second.
        pos[o] = home[o]! + (Math.random() - 0.5) * 40;
        pos[o + 1] = H / 2 + 20 + Math.random() * H * 0.35;
        pos[o + 2] = home[o + 2]! + (Math.random() - 0.5) * 120;
        alp[i] = alpT[i]! * 0.75;
        continue;
      }
      // Stars drift in from depth where they are.
      pos[o] = home[o]!;
      pos[o + 1] = home[o + 1]!;
      pos[o + 2] = home[o + 2]! - 60 - Math.random() * 160;
      alp[i] = alpT[i]! * 0.4;
      landed[i] = 1;
    }
    geometry.dispose();
    geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('alpha', new THREE.BufferAttribute(alp, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geometry.setAttribute('size', new THREE.BufferAttribute(siz, 1));
    geometry.setAttribute('glyph', new THREE.BufferAttribute(gly, 1));
    points.geometry = geometry;
    started = performance.now();
    isSettled = opts.reduced;
    settledFired = false;
    if (opts.reduced) {
      settledFired = true;
      opts.onSettled?.();
    }
  };

  const toWorld = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    pointer.x = e.clientX - r.left - W / 2;
    pointer.y = H / 2 - (e.clientY - r.top);
  };
  const onMove = (e: PointerEvent) => {
    if (mode !== 'live') return;
    toWorld(e);
    pointer.active = true;
    lean.x = (pointer.x / W) * 2;
    lean.y = (pointer.y / H) * 2;
  };
  const onDown = (e: PointerEvent) => {
    if (mode !== 'live' || (e.target as Element | null)?.closest('button, a, input, textarea')) return;
    toWorld(e);
    pointer.active = true;
    pointer.pressed = true;
  };
  const onUp = () => {
    if (pointer.pressed) {
      // Let go: a wider ripple outward from the well before the springs pull them home.
      for (let i = 0; i < count; i++) {
        const o = i * 3;
        const dx = pos[o]! - pointer.x;
        const dy = pos[o + 1]! - pointer.y;
        const d = Math.hypot(dx, dy) + 1;
        if (d < 380) {
          const f = (1 - d / 380) * 1350;
          vel[o] = vel[o]! + (dx / d) * f;
          vel[o + 1] = vel[o + 1]! + (dy / d) * f;
        }
      }
    }
    pointer.active = false;
    pointer.pressed = false;
  };
  const onLeave = () => {
    pointer.active = false;
    pointer.pressed = false;
    lean.x = 0;
    lean.y = 0;
  };
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerdown', onDown, { passive: true });
  window.addEventListener('pointerup', onUp, { passive: true });
  window.addEventListener('pointercancel', onLeave, { passive: true });
  document.addEventListener('pointerleave', onLeave, { passive: true });

  let stopped = false;
  let raf = 0;
  const onContextLost = (e: Event) => {
    e.preventDefault();
    stopped = true;
    cancelAnimationFrame(raf);
  };
  canvas.addEventListener('webglcontextlost', onContextLost);
  let last = performance.now();
  let acc = 0;
  const SUB = 1 / 120;
  /** 0..1 progress of resolve or exit, driven by their own clocks. */
  let anim: { t0: number; ms: number; done: () => void; kind: 'resolve' | 'exit' } | null = null;

  const frame = (now: number) => {
    if (stopped) return;
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now;
    const t = (now - started) / 1000;
    let k = 0;
    if (anim) {
      k = Math.min(1, (now - anim.t0) / anim.ms);
      if (anim.kind === 'resolve') {
        // First half: every glyph slides onto its exact cell. Second half: glyphs fade, the solid title rises.
        const fade = Math.max(0, (k - 0.45) / 0.55);
        material.uniforms.uFade!.value = 1 - fade;
        titleMat.opacity = UNDERLAY + (1 - UNDERLAY) * fade;
        material.uniforms.uStars!.value = 1 - fade * 0.5;
        material.uniforms.uSheet!.value = 1 - fade;
      } else {
        const e = k * k * (3 - 2 * k);
        title.scale.set(titleBox.w * (1 + e * 0.35), titleBox.h * (1 + e * 0.35), 1);
        title.position.set(titleBox.x * (1 + e * 0.35), titleBox.y * (1 + e * 0.35), 0);
        titleMat.opacity = 1 - e;
        material.uniforms.uStars!.value = 0.5 * (1 - e);
        material.uniforms.uSheet!.value = 0;
      }
    }
    if (count && !opts.reduced) {
      if (mode === 'live') {
        acc += dt;
        while (acc >= SUB) {
          acc -= SUB;
          for (let i = 0; i < count; i++) {
            if (t < delay[i]!) continue;
            if (!landed[i] && pos[i * 3 + 1]! <= home[i * 3 + 1]! + 2) landed[i] = 1; // on its spot: the spring takes over
            stepDot(pos, vel, home, i, SUB, !landed[i], pointer);
          }
        }
      } else if (mode === 'resolve') {
        // Resolving: no pointer; every glyph eases onto its exact cell over the first 45 %, at any frame rate.
        const e = Math.min(1, k / 0.45);
        const ease = e * e * (3 - 2 * e);
        for (let i = 0; i < count * 3; i++) {
          pos[i] = from[i]! + (home[i]! - from[i]!) * ease;
          vel[i] = 0;
        }
      }
      const fadeIn = 1 - Math.exp(-dt * 5);
      if (mode === 'live') titleMat.opacity = titleMat.opacity + (UNDERLAY - titleMat.opacity) * fadeIn;
      let moving = 0;
      for (let i = 0; i < count; i++) {
        if (t >= delay[i]!) alp[i] = alp[i]! + (alpT[i]! - alp[i]!) * fadeIn;
        if (i < nText + nSheet) {
          const o = i * 3;
          if (!landed[i] || Math.abs(vel[o]!) + Math.abs(vel[o + 1]!) + Math.abs(vel[o + 2]!) > 18) moving++;
        }
      }
      if (!isSettled && t > 0.7 && moving < Math.max(1, nText + nSheet) * 0.03) isSettled = true;
      (geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (geometry.getAttribute('alpha') as THREE.BufferAttribute).needsUpdate = true;
    }
    if (isSettled && !settledFired) {
      settledFired = true;
      opts.onSettled?.();
    }
    // The camera leans with the pointer (frame-rate independent, returns to centre while resolving).
    const lx = mode === 'live' ? lean.x : 0;
    const ly = mode === 'live' ? lean.y : 0;
    const leanK = 1 - Math.exp(-dt * 5.5);
    camera.position.x += (lx * 85 - camera.position.x) * leanK;
    camera.position.y += (ly * 55 - camera.position.y) * leanK;
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
    if (anim && k >= 1) {
      const done = anim.done;
      anim = null;
      done();
    }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  const run = (kind: 'resolve' | 'exit', ms: number) =>
    new Promise<void>((resolve) => {
      mode = kind;
      pointer.active = false;
      pointer.pressed = false;
      if (kind === 'resolve') from = pos.slice();
      if (opts.reduced || ms <= 0) {
        material.uniforms.uFade!.value = 0;
        titleMat.opacity = kind === 'resolve' ? 1 : 0;
        material.uniforms.uStars!.value = 0;
        material.uniforms.uSheet!.value = 0;
        resolve();
        return;
      }
      anim = { t0: performance.now(), ms, done: resolve, kind };
    });

  const onResize = () => {
    const nextW = Math.max(1, host.clientWidth || window.innerWidth || 1);
    const nextH = Math.max(1, host.clientHeight || window.innerHeight || 1);
    if (mode === 'live' && (Math.abs(nextW - W) > 2 || Math.abs(nextH - H) >= 90)) build();
    else size();
  };
  window.addEventListener('resize', onResize);

  return {
    build,
    resolve: (ms) => run('resolve', ms),
    exit: (ms) => run('exit', ms),
    settled: () => isSettled,
    glyphs: () => nText,
    stop() {
      stopped = true;
      cancelAnimationFrame(raf);
      if (anim) {
        const done = anim.done;
        anim = null;
        done();
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onLeave);
      document.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('resize', onResize);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      geometry.dispose();
      material.dispose();
      titleMat.dispose();
      titleTex?.dispose();
      title.geometry.dispose();
      atlas.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
