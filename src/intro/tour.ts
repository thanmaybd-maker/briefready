/**
 * The tour: four scenes along one camera path, each with its own object, palette and light (palettes and
 * reasons in gates/round4/PALETTES.md). No rooms or doors: the camera arcs from scene to scene through
 * open space while the background and fog change colour (through hue, never through grey).
 *
 * 1. The request: one sheet of paper taped to a bright coral wall, still, in soft daylight.
 * 2. The rules: on the way there the client's words lift off the paper and fly onto type blocks on cobalt.
 *    Every word gets a verdict chip, and the missing decisions are labelled empty sockets.
 * 3. The second look: a glass lens with real refraction over the line, which you can drag; a constellation
 *    of the on-device models turning behind it.
 * 4. Your brief: cards fan out of a stack into the brief and a gold seal drops on it, in daylight.
 *
 * Text on objects is drawn on canvas textures; everything you read or press is HTML outside the canvas.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { easeInOutCubic } from './motion';

interface Palette {
  bg: number;
  fogNear: number;
  fogFar: number;
  /** How much of the studio environment the metals and glass reflect. */
  env: number;
}

export const TOUR_PALETTES: Palette[] = [
  { bg: 0xff5f3d, fogNear: 45, fogFar: 150, env: 0.3 },
  { bg: 0x2f4bd6, fogNear: 45, fogFar: 150, env: 0.35 },
  { bg: 0x0b0d26, fogNear: 30, fogFar: 130, env: 0.4 },
  { bg: 0xefe9df, fogNear: 45, fogFar: 160, env: 0.85 },
];

/** Scene centres along the path, and where the camera stands for each (objects sit right of centre). */
const FOV = 42;
/** The app's page colour, which the last push fades into. */
const APP_BG = new THREE.Color(0xf5f5f2);
const CENTRES = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(90, 6, -50), new THREE.Vector3(190, -2, -20), new THREE.Vector3(290, 4, -70)];

function cameraFor(i: number, mobile: boolean, aspect = 0.46, width = 1440): { pos: THREE.Vector3; look: THREE.Vector3 } {
  const c = CENTRES[i]!;
  const tanH = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
  if (!mobile && i < 2) {
    // Stops 1 and 2: fit the sheet or the line (about 18 units) into the space right of the panel, at any
    // desktop width, and centre it there.
    const panel = Math.min(0.5, (Math.min(460, width - 48) + Math.max(24, width * 0.04) + 24) / width);
    const need = (1.15 * 18) / (2 * tanH * aspect * (1 - panel));
    const far = Math.max(27, need);
    const hw = far * tanH * aspect;
    const objX = c.x + 4.4;
    const look = new THREE.Vector3(objX - panel * hw, c.y, c.z);
    return { pos: new THREE.Vector3(look.x - 2, c.y + 3, c.z + far), look };
  }
  // Desktop: the panel is on the left, so the camera looks a little left of the object.
  const look = c.clone().add(new THREE.Vector3(mobile ? 5 : -2, mobile ? -4 : 0, 0));
  // Phone: back off until each scene's widest object (about 19 units) fits the narrow portrait view.
  const halfH = tanH * Math.max(0.3, aspect);
  const far = mobile ? Math.min(64, Math.max(36, 9.5 / halfH)) : 27;
  const pos = c.clone().add(new THREE.Vector3(mobile ? 0 : -4, mobile ? 4 + (far - 36) * 0.12 : 3, far));
  return { pos, look };
}

/**
 * Moves `out` from `a` to `b` along the shorter way round the colour wheel. Coral to cobalt then goes through
 * magenta and violet; a straight HSL lerp would cross green.
 */
export function lerpHue(out: THREE.Color, a: THREE.Color, b: THREE.Color, k: number): THREE.Color {
  const ha = { h: 0, s: 0, l: 0 };
  const hb = { h: 0, s: 0, l: 0 };
  a.getHSL(ha);
  b.getHSL(hb);
  let dh = hb.h - ha.h;
  if (dh > 0.5) dh -= 1;
  if (dh < -0.5) dh += 1;
  const h = (((ha.h + dh * k) % 1) + 1) % 1;
  return out.setHSL(h, ha.s + (hb.s - ha.s) * k, ha.l + (hb.l - ha.l) * k);
}

function textTexture(draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, w: number, h: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (ctx) draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/* ---------- Scene 1: the request ---------- */

/** Where each word of the quote sits on the paper texture (canvas px), for the flight to stop 2. */
interface WordBox {
  word: string;
  cx: number;
  cy: number;
}

const PAPER_W = 2048;
const PAPER_H = 1280;
const QUOTE_FONT = 'italic 400 168px "Spectral", Georgia, serif';

/** The paper's face. With `words` false the quote is gone (it has lifted off toward stop 2). */
function paperTexture(words: boolean, boxes: WordBox[]): THREE.CanvasTexture {
  const tex = textTexture((ctx, w, h) => {
    ctx.fillStyle = '#fffdf8';
    ctx.fillRect(0, 0, w, h);
    // A whisper of tooth so it reads as paper, not a screen.
    ctx.fillStyle = 'rgba(80, 60, 40, 0.025)';
    for (let i = 0; i < 1600; i++) ctx.fillRect((i * 7919) % w, (i * 104729) % h, 2, 2);
    const left = 170;
    ctx.fillStyle = '#7a6a60';
    ctx.font = '600 40px ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';
    ctx.fillText('CLIENT MESSAGE  ·  11:42 PM', left, 210);
    ctx.fillStyle = 'rgba(26, 19, 16, 0.12)';
    ctx.fillRect(left, 250, w - left * 2, 3);
    ctx.font = QUOTE_FONT;
    ctx.textBaseline = 'alphabetic';
    const lines: string[][] = [['Build', 'a', 'modern'], ['website', 'quickly']];
    const base = [560, 760];
    const space = ctx.measureText(' ').width;
    lines.forEach((ws, li) => {
      let x = left;
      if (li === 0) {
        // Hanging open quote: the text edge stays on the margin.
        const q = ctx.measureText('“').width;
        if (words) {
          ctx.fillStyle = '#1a1310';
          ctx.fillText('“', left - q, base[li]!);
        }
      }
      ws.forEach((word, wi) => {
        const text = li === 1 && wi === ws.length - 1 ? `${word}.”` : word;
        const ww = ctx.measureText(word).width;
        if (boxes.length < 5) boxes.push({ word, cx: x + ww / 2, cy: base[li]! - 58 });
        if (words) {
          ctx.fillStyle = '#1a1310';
          ctx.fillText(text, x, base[li]!);
        }
        x += ctx.measureText(text).width + space;
      });
    });
    ctx.fillStyle = '#7a6a60';
    ctx.font = '500 40px "Libre Franklin", system-ui, sans-serif';
    ctx.fillText(words ? 'Sent from WhatsApp' : 'Sent from WhatsApp  ·  the words have gone to be read', left, 1070);
  }, PAPER_W, PAPER_H);
  tex.anisotropy = 8;
  return tex;
}

interface RequestScene {
  tick: (t: number) => void;
  /** World positions of the quote's words on the paper. */
  words: () => { word: string; at: THREE.Vector3 }[];
  /** Shows or hides the quote on the paper (hidden while its words are in flight or at stop 2). */
  showWords: (on: boolean) => void;
}

function buildRequest(root: THREE.Group, disposables: { dispose(): void }[]): RequestScene {
  // The coral is the scene's own background; this wall only catches the paper's shadow (tinted, never
  // grey), writes no depth and so never hides the flight to stop 2.
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(60, 40), new THREE.ShadowMaterial({ color: 0x6e1a06, opacity: 0.28, depthWrite: false }));
  wall.position.set(4, 0, -1.6);
  wall.receiveShadow = true;
  root.add(wall);

  const boxes: WordBox[] = [];
  const withWords = paperTexture(true, boxes);
  const without = paperTexture(false, []);
  const geo = new THREE.PlaneGeometry(16, 10, 48, 24);
  const p = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    // A gentle bow and a softly lifted bottom-right corner, the way a taped sheet relaxes.
    const bow = 0.18 * Math.cos((x / 16) * Math.PI);
    const curl = Math.max(0, (x - 5) / 3) ** 2 * Math.max(0, (-y - 2) / 3) * 0.7;
    p.setZ(i, bow + curl);
  }
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ map: withWords, roughness: 0.82 });
  const paper = new THREE.Mesh(geo, mat);
  paper.castShadow = true;
  paper.receiveShadow = true;
  // Faces the camera, leaning back a few degrees so the light rakes across it. It does not move.
  paper.position.set(4, -0.4, 0);
  paper.rotation.set(-0.12, -0.06, 0.03);
  root.add(paper);

  // A strip of washi tape holds it up.
  const tapeMat = new THREE.MeshStandardMaterial({ color: 0xfff1d6, roughness: 0.9, transparent: true, opacity: 0.86 });
  const tape = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.1), tapeMat);
  tape.position.set(0, 5.05, 0.25);
  tape.rotation.z = -0.05;
  paper.add(tape);

  // Daylight from the upper left, a soft shadow on the coral, and a warm fill so nothing goes muddy.
  const sun = new THREE.DirectionalLight(0xfff4e8, 1.55);
  sun.position.set(-14, 18, 22);
  sun.target = paper;
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 7;
  sun.shadow.bias = -0.0006;
  const sc = sun.shadow.camera;
  sc.left = -20;
  sc.right = 20;
  sc.top = 16;
  sc.bottom = -16;
  sc.near = 1;
  sc.far = 80;
  root.add(sun, new THREE.HemisphereLight(0xfff7f0, 0xff7a5c, 0.6));

  disposables.push(geo, withWords, without, mat, tapeMat, tape.geometry, wall.geometry, wall.material as THREE.Material);
  return {
    tick: () => {},
    words: () => {
      paper.updateWorldMatrix(true, false);
      return boxes.map((b) => {
        const x = (b.cx / PAPER_W - 0.5) * 16;
        const y = (0.5 - b.cy / PAPER_H) * 10;
        return { word: b.word, at: paper.localToWorld(new THREE.Vector3(x, y, 0.25)) };
      });
    },
    showWords: (on) => {
      mat.map = on ? withWords : without;
      mat.needsUpdate = true;
    },
  };
}

/* ---------- Scene 2: the rules ---------- */





/** Canvas px per world unit on the type faces, so no face is ever stretched. */
const FACE_PX = 160;
const BLOCK_H = 2.8;
const TYPE_FONT = 250;

type Verdict = 'plain' | 'unclear' | 'confirmed';
const VERDICT_TEXT: Record<Verdict, string> = { plain: 'Plain', unclear: 'Unclear', confirmed: 'Confirmed' };

function measure(font: string, text: string): number {
  const c = document.createElement('canvas').getContext('2d');
  if (!c) return text.length * 120;
  c.font = font;
  return c.measureText(text).width;
}

/** A type face exactly as wide as its block, one font size for every word. */
function typeFace(word: string, widthUnits: number, verdict: Verdict): THREE.CanvasTexture {
  const w = Math.round(widthUnits * FACE_PX);
  const h = Math.round(BLOCK_H * FACE_PX);
  return textTexture((ctx) => {
    ctx.fillStyle = verdict === 'unclear' ? '#fff3cc' : '#fbf8f2';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(20, 23, 31, 0.10)';
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.fillStyle = '#14171f';
    ctx.font = `700 ${TYPE_FONT}px "Zilla Slab", Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const base = h * 0.66;
    ctx.fillText(word, w / 2, base);
    const tw = ctx.measureText(word).width;
    if (verdict !== 'plain') {
      ctx.strokeStyle = verdict === 'unclear' ? '#c98a00' : '#14171f';
      ctx.lineWidth = 14;
      ctx.setLineDash(verdict === 'unclear' ? [34, 22] : []);
      ctx.beginPath();
      ctx.moveTo(w / 2 - tw / 2, base + 40);
      ctx.lineTo(w / 2 + tw / 2, base + 40);
      ctx.stroke();
    }
  }, w, h);
}

/** A flat label plate (verdict chips, sockets, the header), drawn at FACE_PX so text stays crisp. */
function plate(widthUnits: number, heightUnits: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, disposables: { dispose(): void }[]): THREE.Mesh {
  const w = Math.round(widthUnits * FACE_PX);
  const h = Math.round(heightUnits * FACE_PX);
  const tex = textTexture(draw, w, h);
  tex.anisotropy = 8;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 });
  const geo = new THREE.PlaneGeometry(widthUnits, heightUnits);
  disposables.push(tex, mat, geo);
  return new THREE.Mesh(geo, mat);
}

function chip(text: string, verdict: Verdict, disposables: { dispose(): void }[]): THREE.Mesh {
  const font = '700 84px "Libre Franklin", system-ui, sans-serif';
  const wu = (measure(font, text) + 90) / FACE_PX / 1.25;
  return plate(wu * 1.25, 0.95, (ctx, w, h) => {
    const r = h / 2;
    ctx.beginPath();
    ctx.roundRect(4, 4, w - 8, h - 8, r);
    if (verdict === 'unclear') ctx.fillStyle = '#ffc247';
    else if (verdict === 'confirmed') ctx.fillStyle = '#14171f';
    else ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fill();
    if (verdict === 'plain') {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    ctx.fillStyle = verdict === 'unclear' ? '#2b1d00' : '#ffffff';
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h / 2 + 3);
  }, disposables);
}

interface RulesScene {
  tick: (t: number, enter: number) => void;
  /** World position and face height of each block, for the words flying in from stop 1. */
  targets: () => { word: string; at: THREE.Vector3; height: number }[];
}

function buildRules(root: THREE.Group, disposables: { dispose(): void }[]): RulesScene {
  // The type sits in its own group, scaled and centred right of the panel.
  const set = new THREE.Group();
  set.scale.setScalar(0.62);
  set.position.set(4.6, 0.2, 0);
  root.add(set);
  // The cobalt is the background; the floor only catches the blocks' shadows, in deep navy.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 40), new THREE.ShadowMaterial({ color: 0x0a1450, opacity: 0.32, depthWrite: false }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(6, -2.4, -4);
  floor.receiveShadow = true;
  root.add(floor);
  const stickMat = new THREE.MeshStandardMaterial({ color: 0x15225c, metalness: 0.35, roughness: 0.45 });
  const sideMat = new THREE.MeshStandardMaterial({ color: 0xe3e6ee, roughness: 0.7 });

  const words: { word: string; verdict: Verdict }[] = [
    { word: 'Build', verdict: 'plain' },
    { word: 'a', verdict: 'plain' },
    { word: 'modern', verdict: 'unclear' },
    { word: 'website', verdict: 'confirmed' },
    { word: 'quickly', verdict: 'unclear' },
  ];
  const typeFont = `700 ${TYPE_FONT}px "Zilla Slab", Georgia, serif`;
  const pad = 0.7;
  const gap = 0.32;
  const widths = words.map((w) => Math.max(BLOCK_H * 0.8, measure(typeFont, w.word) / FACE_PX + pad * 2));
  const total = widths.reduce((a, b) => a + b, 0) + gap * (words.length - 1);
  const stick = new THREE.Mesh(new THREE.BoxGeometry(total + 1.6, 1.0, 3.2), stickMat);
  stick.position.set(0, -2.1, 0);
  stick.castShadow = true;
  stick.receiveShadow = true;
  set.add(stick);
  const baseY = -1.6 + BLOCK_H / 2;

  const blocks: { mesh: THREE.Mesh; verdict: Verdict; delay: number; chip: THREE.Mesh; word: string; ul?: THREE.Mesh }[] = [];
  let x = -total / 2;
  words.forEach((w, i) => {
    const width = widths[i]!;
    const tex = typeFace(w.word, width, w.verdict);
    tex.anisotropy = 8;
    const face = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 });
    const geo = new THREE.BoxGeometry(width, BLOCK_H, 2.4);
    const mesh = new THREE.Mesh(geo, [sideMat, sideMat, sideMat, sideMat, face, sideMat]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.position.set(x + width / 2, baseY, 0);
    mesh.scale.setScalar(0.001);
    set.add(mesh);
    const c = chip(VERDICT_TEXT[w.verdict], w.verdict, disposables);
    c.position.set(x + width / 2, -3.55, 1.7);
    set.add(c);
    disposables.push(tex, face, geo);
    blocks.push({ mesh, verdict: w.verdict, delay: i * 0.12, chip: c, word: w.word });
    x += width + gap;
  });

  // The decisions the request never mentions: empty dashed sockets, each labelled, under a header.
  const header = plate(14, 1.0, (ctx, _w, h) => {
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 88px ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';
    ctx.textBaseline = 'middle';
    ctx.fillText('MISSING FROM THE REQUEST', 0, h / 2);
  }, disposables);
  header.position.set(-total / 2 + 7, 6.2, -4.6);
  set.add(header);
  const missing = ['Pages', 'Budget', 'Launch date', 'Features'];
  const sw = (total - gap * 3) / 4;
  const sockets = missing.map((label, i) => {
    const m = plate(sw, 2.3, (ctx, w, h) => {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#ff8a6b';
      ctx.lineWidth = 9;
      ctx.setLineDash([30, 20]);
      ctx.strokeRect(8, 8, w - 16, h - 16);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 104px "Libre Franklin", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, w / 2, h / 2 + 2);
    }, disposables);
    m.position.set(-total / 2 + sw / 2 + i * (sw + gap), 3.6, -4.6);
    set.add(m);
    return m;
  });

  const sun = new THREE.DirectionalLight(0xffffff, 1.45);
  sun.position.set(-10, 22, 18);
  sun.target = stick;
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 6;
  sun.shadow.bias = -0.0006;
  const sc = sun.shadow.camera;
  sc.left = -22;
  sc.right = 22;
  sc.top = 16;
  sc.bottom = -16;
  root.add(sun, new THREE.HemisphereLight(0xeef2ff, 0x2f4bd6, 0.55));
  disposables.push(stickMat, sideMat, floor.geometry, floor.material as THREE.Material, stick.geometry);

  const ease = (k: number) => {
    const c = Math.min(1, Math.max(0, k));
    // A small overshoot as each block seats itself.
    return 1 + 2.2 * (c - 1) ** 3 + 1.2 * (c - 1) ** 2;
  };
  return {
    targets: () => {
      set.updateWorldMatrix(true, true);
      return blocks.map((b) => ({
        word: b.word,
        at: b.mesh.localToWorld(new THREE.Vector3(0, 0, 1.3)),
        height: BLOCK_H * set.scale.y,
      }));
    },
    tick: (t, enter) => {
      blocks.forEach((b) => {
        const k = (enter - b.delay) / 0.45;
        b.mesh.scale.setScalar(Math.max(0.001, ease(k)));
        // Unclear words come forward and breathe; nothing leaves the line.
        const fwd = b.verdict === 'unclear' ? Math.min(1, Math.max(0, (enter - 1) / 0.5)) * 0.7 : 0;
        b.mesh.position.z = fwd + (b.verdict === 'unclear' && enter > 1.5 ? Math.sin(t * 2 + b.delay * 9) * 0.06 : 0);
        (b.chip.material as THREE.MeshBasicMaterial).opacity = Math.min(1, Math.max(0, (enter - 0.7 - b.delay) / 0.35));
      });
      const so = Math.min(1, Math.max(0, (enter - 1.2) / 0.5));
      (header.material as THREE.MeshBasicMaterial).opacity = so;
      sockets.forEach((m, i) => {
        (m.material as THREE.MeshBasicMaterial).opacity = Math.min(1, Math.max(0, (enter - 1.25 - i * 0.1) / 0.4));
      });
    },
  };
}

/* ---------- Scene 3: the second look ---------- */

interface LensScene {
  lens: THREE.Group;
  drag: { held: boolean; moved: boolean; target: THREE.Vector3 };
  tick: (t: number) => void;
}

function buildLens(root: THREE.Group, disposables: { dispose(): void }[]): LensScene {
  const lineTex = textTexture((ctx, w, h) => {
    ctx.fillStyle = '#12153a';
    ctx.fillRect(0, 0, w, h);
    ctx.font = '700 92px "Zilla Slab", Georgia, serif';
    ctx.fillStyle = '#e7e9ff';
    ctx.textBaseline = 'middle';
    ctx.fillText('Build a modern website', 60, h / 2 - 40);
    ctx.fillStyle = '#f2aa55';
    ctx.fillText('quickly', 60, h / 2 + 70);
    ctx.font = 'italic 400 48px "Spectral", Georgia, serif';
    ctx.fillStyle = '#8fd3ff';
    ctx.fillText('→ may set a launch date', 420, h / 2 + 76);
  }, 1400, 400);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(21, 6), new THREE.MeshStandardMaterial({ map: lineTex, roughness: 0.7 }));
  board.position.set(3, -1, -1);
  root.add(board);

  const glass = new THREE.MeshPhysicalMaterial({ color: 0xffffff, transmission: 1, thickness: 1.6, ior: 1.52, roughness: 0.04, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, attenuationColor: new THREE.Color(0xdde6ff), attenuationDistance: 6 });
  const brass = new THREE.MeshStandardMaterial({ color: 0x9aa3b8, metalness: 0.9, roughness: 0.25 });
  const lens = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 0.6, 64), glass);
  disc.rotation.x = Math.PI / 2;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(3.45, 0.28, 24, 96), brass);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 6, 24), brass);
  handle.position.set(3.6, -4.2, 0);
  handle.rotation.z = Math.PI / 5;
  lens.add(disc, ring, handle);
  lens.position.set(0, -0.5, 2.6);
  root.add(lens);

  // The on-device models: a slow constellation behind the line.
  const n = 420;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const ice = new THREE.Color(0x8fd3ff);
  const violet = new THREE.Color(0x8b7bff);
  for (let i = 0; i < n; i++) {
    const u = Math.random() * Math.PI * 2;
    const v = Math.acos(2 * Math.random() - 1);
    const r = 11 + Math.random() * 3;
    pos[i * 3] = r * Math.sin(v) * Math.cos(u);
    pos[i * 3 + 1] = r * Math.sin(v) * Math.sin(u) * 0.6;
    pos[i * 3 + 2] = r * Math.cos(v) - 10;
    const c = Math.random() > 0.5 ? ice : violet;
    col.set([c.r, c.g, c.b], i * 3);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ size: 0.16, vertexColors: true, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
  stars.position.set(4, 0, -4);
  root.add(stars);

  const key = new THREE.PointLight(0x8fd3ff, 900, 80);
  key.position.set(-8, 8, 12);
  const rim = new THREE.PointLight(0x8b7bff, 900, 80);
  rim.position.set(14, -4, 8);
  root.add(key, rim, new THREE.AmbientLight(0x6a70c8, 0.25));
  disposables.push(lineTex, board.geometry, disc.geometry, ring.geometry, handle.geometry, glass, brass, starGeo);

  // Once someone grabs the lens it stays where they put it; until then it sweeps the line by itself.
  const drag = { held: false, moved: false, target: new THREE.Vector3(3, -0.5, 2.6) };
  return {
    lens,
    drag,
    tick: (t) => {
      if (drag.moved) {
        lens.position.lerp(drag.target, drag.held ? 0.35 : 0.12);
        lens.rotation.z += ((drag.target.x - lens.position.x) * -0.04 - lens.rotation.z) * 0.2;
      } else {
        lens.position.x = 3 + Math.sin(t * 0.55) * 6;
        lens.position.y = -0.5 + Math.cos(t * 0.8) * 0.6;
        lens.rotation.z = Math.sin(t * 0.55) * 0.12;
      }
      stars.rotation.y = t * 0.05;
    },
  };
}

/* ---------- Scene 4: your brief ---------- */

function cardTexture(title: string, value: string, note: string): THREE.CanvasTexture {
  return textTexture((ctx, w, h) => {
    ctx.fillStyle = '#fcfaf6';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(10,10,10,0.55)';
    ctx.font = '500 34px "Libre Franklin", system-ui, sans-serif';
    ctx.fillText(title.toUpperCase(), 44, 70);
    ctx.fillStyle = '#0a0a0a';
    ctx.font = '700 64px "Zilla Slab", Georgia, serif';
    ctx.fillText(value, 44, 160);
    ctx.font = 'italic 400 34px "Spectral", Georgia, serif';
    ctx.fillStyle = note.startsWith('✓') ? '#0a0a0a' : '#81511a';
    ctx.fillText(note, 44, 228);
  }, 640, 300);
}

function buildBrief(root: THREE.Group, disposables: { dispose(): void }[]): (t: number, enter: number) => void {
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(140, 90), new THREE.MeshStandardMaterial({ color: 0xe7e0d3, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -5;
  floor.receiveShadow = true;
  root.add(floor);

  const shape = new THREE.Shape();
  const w = 9;
  const h = 4.2;
  const r = 0.35;
  shape.moveTo(-w / 2 + r, -h / 2);
  shape.lineTo(w / 2 - r, -h / 2);
  shape.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
  shape.lineTo(w / 2, h / 2 - r);
  shape.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
  shape.lineTo(-w / 2 + r, h / 2);
  shape.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
  shape.lineTo(-w / 2, -h / 2 + r);
  shape.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  const cardGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 2 });
  // Map the front face's UVs (world units) onto the texture.
  const uv = cardGeo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + w / 2) / w, (uv.getY(i) + h / 2) / h);
  const edge = new THREE.MeshStandardMaterial({ color: 0xe9e3d8, roughness: 0.8 });
  const cards = [
    ['Deliverable', 'Website', '✓ the client said “website”'],
    ['Style', 'Modern, clean', 'Chosen by AI · confirm it'],
    ['Launch', 'Within 3 weeks', 'Chosen by AI · confirm it'],
    ['Ask first', 'Go-live date?', 'Question for the client'],
  ].map(([a, b, c], i) => {
    const tex = cardTexture(a!, b!, c!);
    // A little of the card's own light keeps the paper white under the tone mapping.
    const face = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.65, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.32 });
    const mesh = new THREE.Mesh(cardGeo, [face, edge]);
    mesh.scale.setScalar(0.76);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
    disposables.push(tex, face);
    const col = i % 2;
    const row = Math.floor(i / 2);
    return { mesh, to: new THREE.Vector3(-0.5 + col * 7.4, 2.4 - row * 3.8, 0), from: new THREE.Vector3(3.2, -3.5 + i * 0.16, -1), delay: i * 0.14 };
  });

  const gold = new THREE.MeshStandardMaterial({ color: 0xc9a227, metalness: 1, roughness: 0.28 });
  const sealTex = textTexture((ctx, cw, ch) => {
    ctx.fillStyle = '#c9a227';
    ctx.fillRect(0, 0, cw, ch);
    ctx.fillStyle = '#5c4708';
    ctx.font = '700 120px "Zilla Slab", Georgia, serif';
    ctx.textBaseline = 'middle';
    const t = 'READY';
    ctx.fillText(t, (cw - ctx.measureText(t).width) / 2, ch / 2);
  }, 512, 512);
  const sealTop = new THREE.MeshStandardMaterial({ map: sealTex, metalness: 0.9, roughness: 0.3 });
  const seal = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, 0.4, 64), [gold, sealTop, gold]);
  seal.rotation.x = Math.PI / 2;
  seal.castShadow = true;
  root.add(seal);

  const sun = new THREE.DirectionalLight(0xfff4e2, 3.2);
  sun.position.set(-14, 30, 22);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -30;
  sun.shadow.camera.right = 30;
  sun.shadow.camera.top = 30;
  sun.shadow.camera.bottom = -30;
  sun.shadow.radius = 4;
  root.add(sun, new THREE.HemisphereLight(0xfff8ee, 0xd8cfc0, 1.6));
  disposables.push(floor.geometry, cardGeo, edge, gold, sealTex, sealTop, seal.geometry);

  return (t, enter) => {
    cards.forEach((c) => {
      const k = easeInOutCubic(Math.min(1, Math.max(0, (enter - c.delay) / 0.8)));
      c.mesh.position.lerpVectors(c.from, c.to, k);
      c.mesh.rotation.z = (1 - k) * (0.25 - c.delay);
      c.mesh.position.z += Math.sin(t * 0.8 + c.delay * 6) * 0.05;
    });
    const s = easeInOutCubic(Math.min(1, Math.max(0, (enter - 1.1) / 0.5)));
    seal.position.set(10.4, 0.4, 0.5 + (1 - s) * 10);
    seal.rotation.z = (1 - s) * 2;
  };
}

/* ---------- The tour ---------- */

export interface Tour {
  /** Moves the camera to scene `i`. Resolves when it arrives. */
  goTo(i: number): Promise<void>;
  /** Pushes the camera on past the last scene, into the light. Calls onProgress 0..1. */
  exit(ms: number, onProgress: (p: number) => void): Promise<void>;
  stop(): void;
}

export function startTour(host: HTMLElement, opts: { reduced: boolean; mobile: boolean }): Tour | null {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch {
    return null;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const canvas = renderer.domElement;
  canvas.className = 'intro-tour__canvas';
  host.prepend(canvas);

  const scene = new THREE.Scene();
  const bg = new THREE.Color(TOUR_PALETTES[0]!.bg);
  scene.background = bg;
  scene.fog = new THREE.Fog(bg.clone(), TOUR_PALETTES[0]!.fogNear, TOUR_PALETTES[0]!.fogFar);
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 600);
  // A soft studio environment so metal reads as metal and the lens has something to refract.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  const envTex = pmrem.fromScene(roomEnv, 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = TOUR_PALETTES[0]!.env;
  roomEnv.dispose();
  pmrem.dispose();

  const disposables: { dispose(): void }[] = [];
  const groups = CENTRES.map((c) => {
    const g = new THREE.Group();
    g.position.copy(c);
    scene.add(g);
    return g;
  });
  const request = buildRequest(groups[0]!, disposables);
  const rules = buildRules(groups[1]!, disposables);
  const glass = buildLens(groups[2]!, disposables);
  const tick4 = buildBrief(groups[3]!, disposables);

  // The bridge from stop 1 to 2: the quote's words lift off the paper and fly onto their type blocks.
  const bridge = request.words().map(({ word }) => {
    const font = 'italic 400 168px "Spectral", Georgia, serif';
    const c = document.createElement('canvas').getContext('2d');
    let tw = word.length * 90;
    if (c) {
      c.font = font;
      tw = c.measureText(word).width;
    }
    const cw = Math.ceil(tw + 40);
    const tex = textTexture((ctx, w, h) => {
      ctx.font = font;
      ctx.fillStyle = '#1a1310';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(word, w / 2, h / 2 + 10);
    }, cw, 256);
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 });
    // Same scale as on the paper: 1280 canvas px are 10 world units.
    const geo = new THREE.PlaneGeometry((cw / PAPER_H) * 10, (256 / PAPER_H) * 10);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.renderOrder = 5;
    scene.add(mesh);
    disposables.push(tex, mat, geo);
    return { word, mesh, from: new THREE.Vector3(), to: new THREE.Vector3(), endScale: 1 };
  });
  let bridging = false;
  const startBridge = () => {
    const from = request.words();
    const to = rules.targets();
    bridge.forEach((b, i) => {
      b.from.copy(from[i]!.at);
      b.to.copy(to[i]!.at);
      // Arrive as tall as the type on the block face.
      b.endScale = (to[i]!.height * 0.62) / ((256 / PAPER_H) * 10);
      b.mesh.visible = true;
      b.mesh.position.copy(b.from);
      b.mesh.scale.setScalar(1);
      (b.mesh.material as THREE.MeshBasicMaterial).opacity = 1;
    });
    request.showWords(false);
    bridging = true;
  };
  const fwd = new THREE.Vector3();
  const right = new THREE.Vector3();
  const upv = new THREE.Vector3();
  const flyBridge = (k: number) => {
    // The sentence travels with the viewer: off the paper, held as one line in front of the camera midway,
    // then down onto the blocks.
    camera.getWorldDirection(fwd);
    right.crossVectors(fwd, camera.up).normalize();
    upv.crossVectors(right, fwd).normalize();
    const widths = bridge.map((b) => (b.mesh.geometry as THREE.PlaneGeometry).parameters.width * 0.55);
    const line = widths.reduce((a, w) => a + w, 0) + 0.5 * (bridge.length - 1);
    let off = -line / 2;
    bridge.forEach((b, i) => {
      const a = Math.min(1, Math.max(0, (k - i * 0.04) / (0.8 - i * 0.02)));
      const front = camera.position.clone().addScaledVector(fwd, 15).addScaledVector(right, off + widths[i]! / 2).addScaledVector(upv, 1.2);
      off += widths[i]! + 0.5;
      const ease = (x: number) => x * x * (3 - 2 * x);
      if (a < 0.5) {
        const e = ease(a * 2);
        b.mesh.position.copy(b.from).lerp(front, e);
        b.mesh.scale.setScalar(1 + (0.55 - 1) * e);
      } else {
        const e = ease((a - 0.5) * 2);
        b.mesh.position.copy(front).lerp(b.to, e);
        b.mesh.scale.setScalar(0.55 + (b.endScale - 0.55) * e);
      }
      b.mesh.quaternion.copy(camera.quaternion);
    });
  };
  const settleBridge = (enter: number) => {
    // At stop 2 each word fades as its block seats itself around it.
    bridge.forEach((b, i) => {
      const o = 1 - Math.min(1, Math.max(0, (enter - i * 0.12 - 0.15) / 0.3));
      (b.mesh.material as THREE.MeshBasicMaterial).opacity = o;
      b.mesh.quaternion.copy(camera.quaternion);
      if (o <= 0) b.mesh.visible = false;
    });
    if (bridge.every((b) => !b.mesh.visible)) bridging = false;
  };
  const resetBridge = () => {
    bridge.forEach((b) => (b.mesh.visible = false));
    bridging = false;
    request.showWords(true);
  };

  // Stop 3: the lens follows a held pointer or finger across the line.
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const lensPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const hit = new THREE.Vector3();
  const pointAt = (e: PointerEvent): THREE.Vector3 | null => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    lensPlane.constant = -(groups[2]!.position.z + 2.6);
    if (!raycaster.ray.intersectPlane(lensPlane, hit)) return null;
    return hit.clone().sub(groups[2]!.position);
  };
  const lensActive = () => current === 2 && !move;
  const aim = (p: THREE.Vector3) => glass.drag.target.set(THREE.MathUtils.clamp(p.x, -8, 13), THREE.MathUtils.clamp(p.y, -4.5, 3.5), 2.6);
  // Press anywhere on the scene and the lens comes to your pointer or finger, then follows it: a moving
  // lens is hard to catch, so nobody has to.
  const onLensDown = (e: PointerEvent) => {
    if (!lensActive()) return;
    const p = pointAt(e);
    if (!p) return;
    glass.drag.held = true;
    glass.drag.moved = true;
    aim(p);
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Capture is a nicety; dragging works without it.
    }
    canvas.style.cursor = 'grabbing';
  };
  const onLensMove = (e: PointerEvent) => {
    if (!lensActive()) {
      canvas.style.cursor = '';
      return;
    }
    if (!glass.drag.held) {
      canvas.style.cursor = 'grab';
      return;
    }
    const p = pointAt(e);
    if (p) aim(p);
  };
  const onLensUp = (e: PointerEvent) => {
    if (!glass.drag.held) return;
    glass.drag.held = false;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    glass.drag.target.z = 2.6;
    canvas.style.cursor = 'grab';
  };
  canvas.addEventListener('pointerdown', onLensDown);
  canvas.addEventListener('pointermove', onLensMove);
  canvas.addEventListener('pointerup', onLensUp);
  canvas.addEventListener('pointercancel', onLensUp);

  const resize = () => {
    const w = host.clientWidth || window.innerWidth;
    const h = host.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  window.addEventListener('resize', resize);

  let current = 0;
  const startCam = cameraFor(0, opts.mobile, camera.aspect, host.clientWidth || window.innerWidth);
  // The tour opens with a short push in toward the paper.
  camera.position.copy(startCam.pos).add(new THREE.Vector3(0, 2, 14));
  const look = startCam.look.clone();
  camera.lookAt(look);
  const enterAt = [performance.now(), -1, -1, -1];
  let move: { from: THREE.Vector3; to: THREE.Vector3; mid: THREE.Vector3; lookFrom: THREE.Vector3; lookTo: THREE.Vector3; bgFrom: THREE.Color; bgTo: THREE.Color; pal: [Palette, Palette]; t0: number; ms: number; bridge: boolean; hue: boolean; done: () => void } | null = null;
  const intro = { from: camera.position.clone(), to: startCam.pos.clone(), t0: performance.now(), ms: opts.reduced ? 0 : 1400 };

  let raf = 0;
  let stopped = false;
  let exitState: { t0: number; ms: number; from: THREE.Vector3; to: THREE.Vector3; cb: (p: number) => void; done: () => void } | null = null;

  const frame = (now: number) => {
    if (stopped) return;
    const t = now / 1000;
    if (intro.ms > 0) {
      const k = easeInOutCubic(Math.min(1, (now - intro.t0) / intro.ms));
      camera.position.lerpVectors(intro.from, intro.to, k);
      if (k >= 1) intro.ms = 0;
    }
    if (move) {
      const k = easeInOutCubic(Math.min(1, (now - move.t0) / move.ms));
      // A quadratic arc through a lifted midpoint: the camera swings out and over, never straight down a hall.
      const a = move.from.clone().lerp(move.mid, k);
      const b = move.mid.clone().lerp(move.to, k);
      camera.position.copy(a.lerp(b, k));
      look.lerpVectors(move.lookFrom, move.lookTo, k);
      // Stops 1 and 2: through hue the short way (coral, magenta, violet, cobalt), never through grey or
      // green. The other moves keep their straight blend.
      if (move.hue) lerpHue(bg, move.bgFrom, move.bgTo, k);
      else bg.copy(move.bgFrom).lerp(move.bgTo, k);
      if (bridging && move.bridge) flyBridge(k);
      const fog = scene.fog as THREE.Fog;
      fog.color.copy(bg);
      fog.near = THREE.MathUtils.lerp(move.pal[0].fogNear, move.pal[1].fogNear, k);
      fog.far = THREE.MathUtils.lerp(move.pal[0].fogFar, move.pal[1].fogFar, k);
      scene.environmentIntensity = THREE.MathUtils.lerp(move.pal[0].env, move.pal[1].env, k);
      if (k >= 1) {
        const done = move.done;
        move = null;
        done();
      }
    }
    if (exitState) {
      const k = Math.min(1, (now - exitState.t0) / exitState.ms);
      camera.position.lerpVectors(exitState.from, exitState.to, easeInOutCubic(k));
      bg.lerp(APP_BG, 0.08);
      (scene.fog as THREE.Fog).color.copy(bg);
      exitState.cb(k);
      if (k >= 1) {
        const done = exitState.done;
        exitState = null;
        done();
      }
    }
    camera.lookAt(look);
    const since = (i: number) => (enterAt[i]! < 0 ? 0 : (now - enterAt[i]!) / 1000);
    request.tick(t);
    rules.tick(t, opts.reduced ? 5 : since(1));
    if (bridging && !move && current === 1) settleBridge(since(1));
    glass.tick(t);
    tick4(t, opts.reduced ? 5 : since(3));
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  return {
    goTo(i: number) {
      return new Promise<void>((resolve) => {
        const vw = host.clientWidth || window.innerWidth;
        const from = cameraFor(current, opts.mobile, camera.aspect, vw);
        const to = cameraFor(i, opts.mobile, camera.aspect, vw);
        const pal: [Palette, Palette] = [TOUR_PALETTES[current]!, TOUR_PALETTES[i]!];
        const mid = from.pos.clone().lerp(to.pos, 0.5).add(new THREE.Vector3(0, 9, 18));
        const finish = () => {
          current = i;
          if (enterAt[i]! < 0 || i === 1 || i === 3) enterAt[i] = performance.now();
          resolve();
        };
        if (opts.reduced) {
          request.showWords(i === 0);
          camera.position.copy(to.pos);
          look.copy(to.look);
          bg.set(pal[1].bg);
          const fog = scene.fog as THREE.Fog;
          fog.color.copy(bg);
          fog.near = pal[1].fogNear;
          fog.far = pal[1].fogFar;
          scene.environmentIntensity = pal[1].env;
          finish();
          return;
        }
        const bridgeNow = current === 0 && i === 1;
        if (bridgeNow) startBridge();
        else if (i === 0) resetBridge();
        move = { from: camera.position.clone(), to: to.pos, mid, lookFrom: look.clone(), lookTo: to.look, bgFrom: bg.clone(), bgTo: new THREE.Color(pal[1].bg), pal, t0: performance.now(), ms: 1700, bridge: bridgeNow, hue: current + i === 1, done: finish };
      });
    },
    exit(ms: number, onProgress: (p: number) => void) {
      return new Promise<void>((resolve) => {
        if (opts.reduced || ms <= 0) {
          onProgress(1);
          resolve();
          return;
        }
        const to = camera.position.clone().add(look.clone().sub(camera.position).multiplyScalar(0.9));
        exitState = { t0: performance.now(), ms, from: camera.position.clone(), to, cb: onProgress, done: resolve };
      });
    },
    stop() {
      stopped = true;
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('pointerdown', onLensDown);
      canvas.removeEventListener('pointermove', onLensMove);
      canvas.removeEventListener('pointerup', onLensUp);
      canvas.removeEventListener('pointercancel', onLensUp);
      disposables.forEach((d) => d.dispose());
      envTex.dispose();
      scene.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else if (m && 'dispose' in m) (m as THREE.Material).dispose();
      });
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
