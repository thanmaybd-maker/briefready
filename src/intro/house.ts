/**
 * Geometry for the CSS 3D walk-through. World units are CSS pixels; x right, y down, z toward the
 * viewer. The viewer sits `p` in front of the z = 0 plane (CSS `perspective: p`), and the camera is
 * a translate3d on the world, so a room's panel at z = -i·D renders 1:1 (crisp) when camera z = i·D.
 */

export const PERSPECTIVE = 1000;

export interface Geo {
  vw: number;
  vh: number;
  p: number;
  mobile: boolean;
  W: number;
  H: number;
  /** Room depth, back wall to back wall. */
  D: number;
  /** Back wall distance behind the panel plane. */
  B: number;
  floorY: number;
  ceilY: number;
  doorX: number;
  doorW: number;
  doorH: number;
  panelX: number;
  panelY: number;
  panelW: number;
  /** World z of the house front (the lit window). */
  frontZ: number;
}

export function makeGeo(vw: number, vh: number): Geo {
  const mobile = vw < 720;
  const W = Math.round(Math.max(vw * 1.3, 640));
  const H = Math.round(Math.max(vh * 1.28, 640));
  const D = 2200;
  const B = 600;
  return {
    vw,
    vh,
    p: PERSPECTIVE,
    mobile,
    W,
    H,
    D,
    B,
    floorY: Math.round(H * 0.44),
    ceilY: -Math.round(H * 0.56),
    doorX: Math.round(W * (mobile ? 0.18 : 0.2)),
    doorW: Math.round(Math.max(W * 0.26, 150)),
    doorH: Math.round(H * 0.74),
    panelX: mobile ? 0 : -Math.round(W * 0.17),
    panelY: mobile ? Math.round(H * 0.1) : 0,
    panelW: Math.round(mobile ? vw - 32 : Math.min(500, vw * 0.4)),
    frontZ: D - B,
  };
}

export type PlaneKind =
  | 'floor'
  | 'ceiling'
  | 'wall-l'
  | 'wall-r'
  | 'back'
  | 'frame'
  | 'sign'
  | 'art'
  | 'panel'
  | 'light'
  | 'facade'
  | 'product';

export interface PlaneSpec {
  key: string;
  kind: PlaneKind;
  /** Room index; -1 for the house front, which is always eligible. */
  room: number;
  w: number;
  /** null lets content set the height (panels, the product window). */
  h: number | null;
  x: number;
  y: number;
  z: number;
  rx?: number;
  ry?: number;
  zmin: number;
  zmax: number;
}

export function planeTransform(s: PlaneSpec): string {
  const rot = `${s.ry ? ` rotateY(${s.ry}deg)` : ''}${s.rx ? ` rotateX(${s.rx}deg)` : ''}`;
  return `translate(-50%, -50%) translate3d(${s.x}px, ${s.y}px, ${s.z}px)${rot}`;
}

const SEGMENTS = 3;

export function roomPlanes(g: Geo, i: number): PlaneSpec[] {
  const panelZ = -i * g.D;
  const back = panelZ - g.B;
  const L = g.D / SEGMENTS;
  const midY = (g.floorY + g.ceilY) / 2;
  const out: PlaneSpec[] = [];

  for (let k = 0; k < SEGMENTS; k++) {
    const zc = back + L * (k + 0.5);
    const range = { zmin: zc - L / 2, zmax: zc + L / 2 };
    out.push({ key: `r${i}-floor${k}`, kind: 'floor', room: i, w: g.W + 4, h: L + 2, x: 0, y: g.floorY, z: zc, rx: 90, ...range });
    out.push({ key: `r${i}-ceil${k}`, kind: 'ceiling', room: i, w: g.W + 4, h: L + 2, x: 0, y: g.ceilY, z: zc, rx: -90, ...range });
    // Left walls face away from the camera (-90): Chrome skips drawing them at +90 in this setup.
    out.push({ key: `r${i}-wl${k}`, kind: 'wall-l', room: i, w: L + 2, h: g.H + 4, x: -g.W / 2, y: midY, z: zc, ry: -90, ...range });
    out.push({ key: `r${i}-wr${k}`, kind: 'wall-r', room: i, w: L + 2, h: g.H + 4, x: g.W / 2, y: midY, z: zc, ry: -90, ...range });
  }

  const at = { zmin: back, zmax: back };
  const leftEdge = -g.W / 2;
  const doorL = g.doorX - g.doorW / 2;
  const doorR = g.doorX + g.doorW / 2;
  const lintelH = g.H - g.doorH;
  out.push({ key: `r${i}-backL`, kind: 'back', room: i, w: doorL - leftEdge + 2, h: g.H + 4, x: (leftEdge + doorL) / 2, y: midY, z: back, ...at });
  out.push({ key: `r${i}-backR`, kind: 'back', room: i, w: g.W / 2 - doorR + 2, h: g.H + 4, x: (doorR + g.W / 2) / 2, y: midY, z: back, ...at });
  out.push({ key: `r${i}-lintel`, kind: 'back', room: i, w: g.doorW + 4, h: lintelH + 2, x: g.doorX, y: g.ceilY + lintelH / 2, z: back, ...at });
  out.push({ key: `r${i}-frame`, kind: 'frame', room: i, w: g.doorW + 20, h: g.doorH + 10, x: g.doorX, y: g.floorY - g.doorH / 2 - 5, z: back + 1, zmin: back + 1, zmax: back + 1 });
  out.push({ key: `r${i}-sign`, kind: 'sign', room: i, w: 420, h: 88, x: g.doorX, y: g.floorY - g.doorH - Math.min(110, lintelH / 2), z: back + 2, zmin: back + 2, zmax: back + 2 });

  const artZ = back + g.D * 0.42;
  out.push({ key: `r${i}-art`, kind: 'art', room: i, w: 320, h: 400, x: -g.W / 2 + 3, y: Math.round(midY - g.H * 0.06), z: artZ, ry: 90, zmin: artZ - 160, zmax: artZ + 160 });
  out.push({ key: `r${i}-panel`, kind: 'panel', room: i, w: g.panelW, h: null, x: g.panelX, y: g.panelY, z: panelZ, zmin: panelZ, zmax: panelZ });
  return out;
}

/** The lit doorway out of the last room, onto the app. */
export function lightPlane(g: Geo, rooms: number): PlaneSpec {
  const z = -(rooms - 1) * g.D - g.B - 700;
  return { key: 'light', kind: 'light', room: rooms, w: Math.round(g.W * 1.6), h: Math.round(g.H * 1.6), x: g.doorX, y: 0, z, zmin: z, zmax: z };
}

/** The dark house front around the product window, which is the window into room 1. */
export function frontPlanes(g: Geo, winW: number, winH: number): PlaneSpec[] {
  const z = g.frontZ - 1;
  const big = 5200;
  const at = { zmin: z, zmax: z };
  // On phones the window sits a little high so the buttons below it have room.
  const y = g.mobile ? -Math.round(g.vh * 0.06) : 0;
  return [
    { key: 'front-top', kind: 'facade', room: -1, w: big * 2, h: big, x: 0, y: y - winH / 2 - big / 2, z, ...at },
    { key: 'front-bottom', kind: 'facade', room: -1, w: big * 2, h: big, x: 0, y: y + winH / 2 + big / 2, z, ...at },
    { key: 'front-left', kind: 'facade', room: -1, w: big, h: winH + 2, x: -winW / 2 - big / 2, y, z, ...at },
    { key: 'front-right', kind: 'facade', room: -1, w: big, h: winH + 2, x: winW / 2 + big / 2, y, z, ...at },
    { key: 'product', kind: 'product', room: -1, w: 0, h: null, x: 0, y, z: g.frontZ, zmin: g.frontZ, zmax: g.frontZ },
  ];
}

export function buildScene(g: Geo, rooms: number, winW: number, winH: number): PlaneSpec[] {
  const out = frontPlanes(g, winW, winH);
  for (let i = 0; i < rooms; i++) out.push(...roomPlanes(g, i));
  out.push(lightPlane(g, rooms));
  return out;
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function smoothstep(a: number, b: number, v: number): number {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
}

export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/**
 * Camera x for a camera z: 0 where the camera rests in a room, the doorway's x while it passes
 * through a back wall. One function serves forward and backward walks.
 */
export function xForZ(g: Geo, camZ: number): number {
  if (camZ <= 0) return 0;
  const i = Math.floor(camZ / g.D);
  const rest = i * g.D;
  const cross = rest + g.B + g.p;
  const next = rest + g.D;
  let w: number;
  if (camZ < cross - 260) w = smoothstep(rest, cross - 260, camZ);
  else if (camZ <= cross + 140) w = 1;
  else w = 1 - smoothstep(cross + 140, next, camZ);
  return -g.doorX * w;
}

/** Panel opacity from its view-space z: fades as it rushes past, fades in as you approach. */
export function panelOpacity(vz: number): number {
  if (vz >= 0) return 1 - smoothstep(0, 320, vz);
  return 1 - smoothstep(260, 1300, -vz);
}

/** Whether a plane is worth drawing for this camera. */
export function planeVisible(s: PlaneSpec, camZ: number, g: Geo, houseOn: boolean): boolean {
  if (s.zmin + camZ >= g.p - 2) return false;
  if (s.room < 0) return true;
  if (!houseOn) return false;
  // Back walls two rooms ahead stay on, so a doorway seen through a doorway is not a hole.
  const reach = s.kind === 'back' || s.kind === 'frame' ? 2.999 : 1.999;
  return s.room <= camZ / g.D + reach;
}
