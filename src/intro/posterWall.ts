/**
 * The poster wall: a port of the Peacock-style posterscroll hero Thanmay supplied (zepa.design
 * posterscroll-hero). Same scene: rounded 27 × 40 posters in 11 columns × 10 rows, a camera tilted up by
 * rotation.x = 0.6 at z 100, a white PointLight spot (2500 cd, range 500) at the camera's height, rows that
 * loop endlessly upward, the wheel speeding the drift, and a canvas at the reference's 1075:414 aspect at
 * the bottom of a black page. Differences: the posters are BriefReady's own art (no TMDB, no key, no
 * network), motion is time-based instead of every third frame, and everything is disposed on stop.
 */
import * as THREE from 'three';
import { atlasCell, drawPosterAtlas } from './posters';

export const POSTER = { h: 40, w: 27, padding: 2, cols: 11, rows: 10 } as const;
/** Reference speed: 0.3 units every 3rd frame at 60 fps = 6 units per second. */
export const DRIFT_PER_SECOND = 6;
const ROW_STEP = POSTER.h + POSTER.padding;
const STARTING_Y = -ROW_STEP;

/**
 * One step of the reference's loop: the group climbs; when it reaches 0 every row moves up one step and
 * the top row wraps to the bottom, then the group drops back to the starting offset. Pure for testing.
 */
export function loopRows(groupY: number, rowYs: number[], moveY: number): { groupY: number; rowYs: number[] } {
  const nextY = groupY + moveY;
  if (nextY < 0) return { groupY: nextY, rowYs };
  const lastY = ROW_STEP * rowYs.length - POSTER.padding;
  const wraps = Math.floor(nextY / ROW_STEP) + 1;
  let rows = rowYs;
  for (let w = 0; w < wraps; w++) {
    rows = rows.map((y) => (y >= lastY ? ROW_STEP : y + ROW_STEP));
  }
  return {
    groupY: STARTING_Y + (nextY % ROW_STEP),
    rowYs: rows,
  };
}

function roundedRect(shape: THREE.Shape, x: number, y: number, width: number, height: number, radius: number): void {
  shape.moveTo(x, y + radius);
  shape.lineTo(x, y + height - radius);
  shape.quadraticCurveTo(x, y + height, x + radius, y + height);
  shape.lineTo(x + width - radius, y + height);
  shape.quadraticCurveTo(x + width, y + height, x + width, y + height - radius);
  shape.lineTo(x + width, y + radius);
  shape.quadraticCurveTo(x + width, y, x + width - radius, y);
  shape.lineTo(x + radius, y);
  shape.quadraticCurveTo(x, y, x, y + radius);
}

/** A rounded poster whose UVs map onto atlas cell `i` (ShapeGeometry UVs are in world units). */
function posterGeometry(shape: THREE.Shape, i: number): THREE.ShapeGeometry {
  const geo = new THREE.ShapeGeometry(shape, 6);
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  const c = atlasCell(i);
  for (let k = 0; k < uv.count; k++) {
    const u = uv.getX(k) / POSTER.w;
    const v = uv.getY(k) / POSTER.h;
    uv.setXY(k, c.u0 + u * (c.u1 - c.u0), c.v0 + v * (c.v1 - c.v0));
  }
  uv.needsUpdate = true;
  return geo;
}

/** The poster shown in a wall slot: every slot has its own, so nothing on the wall repeats. */
export function slotPoster(row: number, col: number): number {
  return row * POSTER.cols + col;
}

export interface PosterWall {
  /** Adds a burst of speed, as the reference does on mousewheel. */
  nudge(deltaY: number): void;
  resize(): void;
  stop(): void;
}

/** Renders an infinite-scrolling 2D fallback wall when WebGL is unavailable on a constrained device. */
function startCanvasWallFallback(host: HTMLElement, atlasCanvas: HTMLCanvasElement, opts: { reduced: boolean }): PosterWall | null {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  canvas.className = 'intro-wall__canvas';
  host.prepend(canvas);

  let width = 1;
  let height = 1;
  let dpr = 1;
  const resize = () => {
    width = Math.max(1, host.clientWidth || window.innerWidth || 1);
    const phone = width < 720;
    height = Math.round(
      Math.max((width * 414) / 1075, phone ? window.innerHeight * 0.62 : Math.min(window.innerHeight * 0.52, width * 1.1)),
    );
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
  };
  resize();

  let scrollY = 0;
  let boost = 0;
  let last = performance.now();
  let raf = 0;
  let stopped = false;
  const onContextLost = (e: Event) => {
    e.preventDefault();
    stopped = true;
    cancelAnimationFrame(raf);
  };
  canvas.addEventListener('webglcontextlost', onContextLost);

  const frame = (now: number) => {
    if (stopped) return;
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now;
    const speed = (opts.reduced ? 0 : 38) + boost * 42;
    scrollY += speed * dt;
    boost *= Math.pow(0.85, dt * 60);
    if (boost < 0.005) boost = 0;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, width, height);

    const cols = width < 720 ? 4 : 8;
    const gap = 8;
    const tileW = (width - gap * (cols + 1)) / cols;
    const tileH = tileW * (40 / 27) * 0.58;
    const stepY = tileH + gap;
    const offset = scrollY % stepY;
    const cellW = atlasCanvas.width / POSTER.cols;
    const cellH = atlasCanvas.height / POSTER.rows;
    const visibleRows = Math.ceil(height / stepY) + 2;

    for (let r = -1; r < visibleRows; r++) {
      const y = height - (r + 1) * stepY - (stepY - offset);
      for (let c = 0; c < cols; c++) {
        const posterIdx = (((Math.floor(scrollY / stepY) + r + cols) * cols + c) % (POSTER.cols * POSTER.rows) + (POSTER.cols * POSTER.rows)) % (POSTER.cols * POSTER.rows);
        const sx = (posterIdx % POSTER.cols) * cellW;
        const sy = Math.floor(posterIdx / POSTER.cols) * cellH;
        const x = gap + c * (tileW + gap);
        ctx.drawImage(atlasCanvas, sx, sy, cellW, cellH, x, y, tileW, tileH);
      }
    }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  return {
    nudge(deltaY: number) {
      if (opts.reduced) return;
      boost = Math.min(30, boost + Math.abs(deltaY) * 0.02);
    },
    resize,
    stop() {
      stopped = true;
      cancelAnimationFrame(raf);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.remove();
    },
  };
}

/** Mounts the wall into `host`. Uses a 2D scrolling canvas fallback if WebGL is unavailable on the device. */
export function startPosterWall(host: HTMLElement, opts: { reduced: boolean; mobile?: boolean }): PosterWall | null {
  const isPhone = opts.mobile ?? (typeof window !== 'undefined' ? window.innerWidth < 720 : false);
  let atlasCanvas = drawPosterAtlas({ scale: isPhone ? 0.5 : 1 });
  if (!atlasCanvas) return null;

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  } catch {
    return startCanvasWallFallback(host, atlasCanvas, opts);
  }
  // If a GPU has a smaller texture limit than the drawn atlas, scale down cleanly instead of a black wall.
  const maxTex = renderer.capabilities.maxTextureSize || 2048;
  if (atlasCanvas.width > maxTex || atlasCanvas.height > maxTex) {
    const k = maxTex / Math.max(atlasCanvas.width, atlasCanvas.height);
    const small = document.createElement('canvas');
    small.width = Math.floor(atlasCanvas.width * k);
    small.height = Math.floor(atlasCanvas.height * k);
    small.getContext('2d')?.drawImage(atlasCanvas, 0, 0, small.width, small.height);
    atlasCanvas = small;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const texture = new THREE.CanvasTexture(atlasCanvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  texture.generateMipmaps = true;

  const shape = new THREE.Shape();
  roundedRect(shape, 0, 0, POSTER.w, POSTER.h, 3);
  const geometries: THREE.ShapeGeometry[] = [];
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, map: texture, roughness: 0.55, metalness: 0 });

  const group = new THREE.Group();
  group.position.y = STARTING_Y;
  // Reference: -((w * cols) + (padding * cols - 1)) / 2, operator precedence kept.
  group.position.x = -((POSTER.w * POSTER.cols) + (POSTER.padding * POSTER.cols - 1)) / 2;
  scene.add(group);

  const rows: THREE.Group[] = [];
  let y = 0;
  for (let r = 0; r < POSTER.rows; r++) {
    y += ROW_STEP;
    const row = new THREE.Group();
    row.position.y = y;
    for (let c = 0; c < POSTER.cols; c++) {
      const geo = posterGeometry(shape, slotPoster(r, c));
      geometries.push(geo);
      const mesh = new THREE.Mesh(geo, material);
      mesh.position.x = c * (POSTER.w + POSTER.padding);
      row.add(mesh);
    }
    group.add(row);
    rows.push(row);
  }

  const camera = new THREE.PerspectiveCamera(75, 1, 0.01, 1000);
  camera.rotation.x = 0.6;
  camera.position.z = isPhone ? 128 : 100;
  camera.position.y = POSTER.h * 1.5;

  const spot = new THREE.PointLight(0xffffff, 2600, 650);
  spot.position.set(0, POSTER.h * 1.5, 55);
  const ambient = new THREE.AmbientLight(0xffffff, 0.26);
  scene.add(spot, ambient);

  const canvas = renderer.domElement;
  canvas.className = 'intro-wall__canvas';
  host.prepend(canvas);

  const resize = () => {
    const w = Math.max(1, host.clientWidth || window.innerWidth || 1);
    const phone = w < 720;
    // Reference aspect 1075:414, taller bottom sweep on phones so columns stay rich & readable.
    const h = Math.round(
      Math.max((w * 414) / 1075, phone ? window.innerHeight * 0.62 : Math.min(window.innerHeight * 0.52, w * 1.1)),
    );
    renderer.setSize(w, h, false);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    camera.position.z = phone ? 128 : 100;
    camera.aspect = phone ? Math.max(0.62, (w / h) * 0.72) : (w / h) * 0.5;
    camera.updateProjectionMatrix();
  };
  resize();

  let groupY = STARTING_Y;
  let rowYs = rows.map((r) => r.position.y);
  let boost = 0;
  let last = performance.now();
  let raf = 0;
  let stopped = false;
  const onContextLost = (e: Event) => {
    e.preventDefault();
    stopped = true;
    cancelAnimationFrame(raf);
  };
  canvas.addEventListener('webglcontextlost', onContextLost);

  const frame = (now: number) => {
    if (stopped) return;
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now;
    const base = opts.reduced ? 0 : DRIFT_PER_SECOND * dt;
    const move = base + boost * dt * 60;
    boost *= Math.pow(0.85, dt * 60);
    if (boost < 0.005) boost = 0;
    if (move > 0) {
      // A large wheel burst can cover several rows; step through them so no row is skipped.
      let left = move;
      while (left > 0) {
        const step = Math.min(left, ROW_STEP * 0.5);
        const next = loopRows(groupY, rowYs, step);
        groupY = next.groupY;
        rowYs = next.rowYs;
        left -= step;
      }
      group.position.y = groupY;
      rows.forEach((r, i) => {
        r.position.y = rowYs[i]!;
      });
    }
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  return {
    nudge(deltaY: number) {
      if (opts.reduced) return;
      boost = Math.min(30, boost + Math.abs(deltaY) * 0.02);
    },
    resize,
    stop() {
      stopped = true;
      cancelAnimationFrame(raf);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      spot.dispose();
      ambient.dispose();
      geometries.forEach((g) => g.dispose());
      material.dispose();
      texture.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
