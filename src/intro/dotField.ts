/**
 * Interactive dot matrix. Thousands of WebGL points rain in under gravity and settle, with a spring
 * bounce, into the real layout of the product window: the frame, each line of text, the Unclear marks
 * and the button, each layer raised to its own depth. Behind them sits a deep field of dim dots for
 * parallax.
 *
 * Interaction: the pointer pushes dots away as it moves; pressing opens a gravity well that pulls dots
 * in, swirling and rising toward the camera; letting go springs them home in a ripple. The camera leans
 * with the pointer so the layers show their depth. Works with mouse, pen and touch.
 *
 * Physics runs on the CPU in typed arrays (semi-implicit Euler, fixed 1/120 s substeps); WebGL only draws.
 */
import * as THREE from 'three';

export type DotKind = 'frame' | 'text' | 'confirmed' | 'unclear' | 'accent';

export interface DotRect {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: DotKind;
}

const KINDS: DotKind[] = ['frame', 'text', 'confirmed', 'unclear', 'accent'];
const PRIORITY: DotKind[] = ['confirmed', 'unclear', 'accent', 'text', 'frame'];
/** Each layer of the window stands at its own height above the frame (world px toward the camera). */
const DEPTH: Record<DotKind, number> = { frame: 0, text: 22, confirmed: 34, unclear: 40, accent: 46 };
/** Pitch-black night: paper whites and the amber of an Unclear mark. No green. */
const COLOR: Record<DotKind | 'field' | 'edge', [number, number, number]> = {
  field: [0.7, 0.7, 0.68],
  edge: [0.92, 0.92, 0.9],
  frame: [0.6, 0.6, 0.58],
  text: [0.96, 0.96, 0.94],
  confirmed: [1, 1, 1],
  unclear: [0.95, 0.67, 0.33],
  accent: [1, 1, 1],
};
const SIZE: Record<DotKind | 'field' | 'edge', number> = { field: 2.8, edge: 3.2, frame: 2.4, text: 3.8, confirmed: 4.6, unclear: 4.6, accent: 4.4 };
const ALPHA: Record<DotKind | 'field' | 'edge', number> = { field: 0.42, edge: 0.9, frame: 0.2, text: 1, confirmed: 1, unclear: 1, accent: 1 };

export const PHYS = {
  gravity: 2600, // px/s², while a dot is still falling in
  spring: 46, // 1/s², pull toward home
  damping: 7.5, // 1/s
  repelRadius: 110,
  repelForce: 52000,
  wellForce: 3.4e6,
  wellSwirl: 0.55,
  maxSpeed: 2400,
} as const;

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
        out.push({ x: b.left, y: b.top + b.height * 0.2, w: b.width, h: b.height * 0.6, kind });
      }
      range.detach();
    } else {
      const b = el.getBoundingClientRect();
      out.push({ x: b.left, y: b.top, w: b.width, h: b.height, kind });
    }
  });
  return out;
}

export function classify(x: number, y: number, rects: DotRect[]): DotKind | null {
  for (const kind of PRIORITY) {
    for (const r of rects) {
      if (r.kind === kind && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return kind;
    }
  }
  return null;
}

/**
 * One physics substep for dot `i`. Exported for tests. Positions and velocities are world px with the
 * origin at the screen centre, +y up, +z toward the camera.
 */
export function stepDot(
  p: Float32Array, v: Float32Array, home: Float32Array, i: number, dt: number,
  falling: boolean, pointer: { x: number; y: number; active: boolean; pressed: boolean },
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
  }
  if (pointer.active) {
    const dx = p[o]! - pointer.x;
    const dy = p[o + 1]! - pointer.y;
    const d2 = dx * dx + dy * dy + 1;
    const d = Math.sqrt(d2);
    if (pointer.pressed) {
      // Gravity well: inverse-distance pull, a swirl around the pointer, and a lift toward the camera.
      const f = PHYS.wellForce / (d2 + 900);
      ax += (-dx / d) * f + (-dy / d) * f * PHYS.wellSwirl;
      ay += (-dy / d) * f + (dx / d) * f * PHYS.wellSwirl;
      az += Math.min(f * 0.15, 900);
    } else if (d < PHYS.repelRadius) {
      const k = 1 - d / PHYS.repelRadius;
      const f = PHYS.repelForce * k * k;
      ax += (dx / d) * f;
      ay += (dy / d) * f;
      az += f * 0.12;
    }
  }
  const damp = falling ? 0.2 : PHYS.damping;
  v[o] = (v[o]! + (ax - v[o]! * damp) * dt);
  v[o + 1] = (v[o + 1]! + (ay - v[o + 1]! * damp) * dt);
  v[o + 2] = (v[o + 2]! + (az - v[o + 2]! * damp) * dt);
  const sp = Math.hypot(v[o]!, v[o + 1]!, v[o + 2]!);
  if (sp > PHYS.maxSpeed) {
    const s = PHYS.maxSpeed / sp;
    v[o]! *= s;
    v[o + 1]! *= s;
    v[o + 2]! *= s;
  }
  p[o] = p[o]! + v[o]! * dt;
  p[o + 1] = p[o + 1]! + v[o + 1]! * dt;
  p[o + 2] = p[o + 2]! + v[o + 2]! * dt;
}

const VERT = /* glsl */ `
  attribute vec3 color;
  attribute float size;
  attribute float alpha;
  uniform float uScale;
  uniform float uSharp;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float s = size * mix(1.0, 2.6, uSharp);
    gl_PointSize = s * uScale / -mv.z;
    vColor = color;
    vAlpha = alpha;
  }
`;

const FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  uniform float uFade;
  uniform float uSharp;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float r = length(c);
    if (r > 0.5) discard;
    float core = smoothstep(0.5, 0.18, r);
    float glow = exp(-r * r * 18.0) * 0.6 * (1.0 - uSharp);
    float a = (core + glow) * vAlpha * uFade;
    gl_FragColor = vec4(vColor * a, a);
  }
`;

export interface DotField {
  /** Lay the dots out on a fresh set of rects (call once the window is measured). */
  build(rects: DotRect[]): void;
  /** Grows every dot into a solid mosaic, then fades the field out. */
  sharpen(ms: number): Promise<void>;
  /** True once the dots have landed and settled. */
  settled(): boolean;
  stop(): void;
}

export function startDotField(host: HTMLElement, opts: { reduced: boolean; spacing: number; onSettled?: () => void }): DotField | null {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, powerPreference: 'high-performance' });
  } catch {
    return null;
  }
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.className = 'intro-dots';
  host.append(canvas);

  const scene = new THREE.Scene();
  const FOV = 40;
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 20000);
  let W = 0;
  let H = 0;
  let camZ = 1000;
  const size = () => {
    W = host.clientWidth || window.innerWidth;
    H = host.clientHeight || window.innerHeight;
    renderer.setSize(W, H, false);
    canvas.style.width = `${W}px`;
    canvas.style.height = `${H}px`;
    camera.aspect = W / H;
    // At this distance one world unit at z = 0 is exactly one CSS pixel.
    camZ = H / (2 * Math.tan((FOV * Math.PI) / 360));
    camera.position.set(0, 0, camZ);
    camera.updateProjectionMatrix();
    // gl_PointSize = size * uScale / -z: with uScale = camZ * dpr a dot at z = 0 is `size` CSS px wide.
    material.uniforms.uScale!.value = camZ * dpr;
  };

  const material = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uScale: { value: 1 }, uFade: { value: 1 }, uSharp: { value: 0 } },
  });
  size();

  let geometry = new THREE.BufferGeometry();
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  scene.add(points);

  let count = 0;
  let pos = new Float32Array(0);
  let vel = new Float32Array(0);
  let home = new Float32Array(0);
  let delay = new Float32Array(0);
  let landed = new Uint8Array(0);
  let started = 0;
  let isSettled = false;
  let settledFired = false;
  const pointer = { x: 0, y: 0, active: false, pressed: false };
  const lean = { x: 0, y: 0 };

  const build = (rects: DotRect[]) => {
    const frame = rects[0];
    const s = opts.spacing;
    const xs: number[] = [];
    const ys: number[] = [];
    const zs: number[] = [];
    const cols: number[] = [];
    const sizes: number[] = [];
    const alphas: number[] = [];
    const dels: number[] = [];
    const push = (x: number, y: number, z: number, k: DotKind | 'field' | 'edge', d: number) => {
      xs.push(x - W / 2);
      ys.push(H / 2 - y);
      zs.push(z);
      cols.push(...COLOR[k]);
      sizes.push(SIZE[k]);
      alphas.push(ALPHA[k]);
      dels.push(d);
    };
    // The product, layer by layer.
    if (frame) {
      for (let y = frame.y + s / 2; y < frame.y + frame.h; y += s) {
        for (let x = frame.x + s / 2; x < frame.x + frame.w; x += s) {
          const k = classify(x, y, rects);
          if (!k) continue;
          const rowDelay = ((x - frame.x) / frame.w) * 0.55 + Math.random() * 0.35;
          // The window's outline is drawn bright so the shape reads at a glance; its fill stays dim.
          const edge = k === 'frame' && (x - frame.x < s * 1.2 || frame.x + frame.w - x < s * 1.2 || y - frame.y < s * 1.2 || frame.y + frame.h - y < s * 1.2);
          push(x, y, DEPTH[k] + (Math.random() - 0.5) * 4, edge ? 'edge' : k, rowDelay);
        }
      }
    }
    // The deep field behind it, for parallax.
    const fs = s * 2.6;
    for (let y = fs / 2; y < H; y += fs) {
      for (let x = fs / 2; x < W; x += fs) {
        if (frame && x > frame.x - 8 && x < frame.x + frame.w + 8 && y > frame.y - 8 && y < frame.y + frame.h + 8) continue;
        push(x + (Math.random() - 0.5) * 6, y + (Math.random() - 0.5) * 6, -60 - Math.random() * 640, 'field', Math.random() * 0.9);
      }
    }
    count = xs.length;
    home = new Float32Array(count * 3);
    pos = new Float32Array(count * 3);
    vel = new Float32Array(count * 3);
    delay = Float32Array.from(dels);
    landed = new Uint8Array(count);
    for (let i = 0; i < count; i++) {
      home[i * 3] = xs[i]!;
      home[i * 3 + 1] = ys[i]!;
      home[i * 3 + 2] = zs[i]!;
      // Every dot starts above the top edge, scattered, and falls in when its delay is up.
      pos[i * 3] = xs[i]! + (Math.random() - 0.5) * 60;
      pos[i * 3 + 1] = H / 2 + 40 + Math.random() * H * 0.9;
      pos[i * 3 + 2] = zs[i]! + (Math.random() - 0.5) * 200;
      if (opts.reduced) {
        pos[i * 3] = xs[i]!;
        pos[i * 3 + 1] = ys[i]!;
        pos[i * 3 + 2] = zs[i]!;
        landed[i] = 1;
      }
    }
    geometry.dispose();
    geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    geometry.setAttribute('size', new THREE.Float32BufferAttribute(sizes, 1));
    geometry.setAttribute('alpha', new THREE.Float32BufferAttribute(alphas, 1));
    points.geometry = geometry;
    started = performance.now();
    isSettled = opts.reduced;
    settledFired = false;
    if (opts.reduced) {
      settledFired = true;
      opts.onSettled?.();
    }
  };

  // Pointer → world at z = 0.
  const toWorld = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    pointer.x = e.clientX - r.left - W / 2;
    pointer.y = H / 2 - (e.clientY - r.top);
  };
  const onMove = (e: PointerEvent) => {
    toWorld(e);
    pointer.active = true;
    lean.x = (pointer.x / W) * 2;
    lean.y = (pointer.y / H) * 2;
  };
  const onDown = (e: PointerEvent) => {
    if ((e.target as Element | null)?.closest('button, a, input, textarea')) return;
    toWorld(e);
    pointer.active = true;
    pointer.pressed = true;
  };
  const onUp = () => {
    if (pointer.pressed) {
      // Let go: a ripple outward from the well before the springs take them home.
      for (let i = 0; i < count; i++) {
        const o = i * 3;
        const dx = pos[o]! - pointer.x;
        const dy = pos[o + 1]! - pointer.y;
        const d = Math.hypot(dx, dy) + 1;
        if (d < 260) {
          const f = (1 - d / 260) * 900;
          vel[o]! += (dx / d) * f;
          vel[o + 1]! += (dy / d) * f;
        }
      }
    }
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
  const onResize = () => size();
  window.addEventListener('resize', onResize);

  let raf = 0;
  let last = performance.now();
  let stopped = false;
  let acc = 0;
  const SUB = 1 / 120;

  const frame = (now: number) => {
    if (stopped) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = (now - started) / 1000;
    if (count && !opts.reduced) {
      acc += dt;
      let moving = 0;
      while (acc >= SUB) {
        acc -= SUB;
        for (let i = 0; i < count; i++) {
          if (t < delay[i]!) continue;
          const o = i * 3;
          const falling = !landed[i];
          if (falling && pos[o + 1]! <= home[o + 1]! + 2) {
            landed[i] = 1; // hits its spot: the spring takes over and gives it a small bounce
            vel[o + 1] = vel[o + 1]! * -0.22;
          }
          stepDot(pos, vel, home, i, SUB, !landed[i], pointer);
        }
      }
      for (let i = 0; i < count; i++) {
        const o = i * 3;
        if (!landed[i] || Math.abs(vel[o]!) + Math.abs(vel[o + 1]!) > 12) moving++;
      }
      if (!isSettled && t > 1 && moving < count * 0.02) isSettled = true;
      (geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    }
    if (isSettled && !settledFired) {
      settledFired = true;
      opts.onSettled?.();
    }
    // The camera leans with the pointer so each layer's depth shows.
    camera.position.x += (lean.x * 60 - camera.position.x) * 0.06;
    camera.position.y += (lean.y * 40 - camera.position.y) * 0.06;
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  return {
    build,
    settled: () => isSettled,
    sharpen(ms: number) {
      return new Promise<void>((resolve) => {
        if (opts.reduced || ms <= 0) {
          material.uniforms.uFade!.value = 0;
          resolve();
          return;
        }
        pointer.active = false;
        pointer.pressed = false;
        const t0 = performance.now();
        const tick = (now: number) => {
          const k = Math.min(1, (now - t0) / ms);
          material.uniforms.uSharp!.value = k;
          material.uniforms.uFade!.value = 1 - Math.max(0, (k - 0.45) / 0.55);
          if (k < 1 && !stopped) requestAnimationFrame(tick);
          else resolve();
        };
        requestAnimationFrame(tick);
      });
    },
    stop() {
      stopped = true;
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onLeave);
      document.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('resize', onResize);
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
