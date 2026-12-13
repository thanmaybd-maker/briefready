/**
 * The tour: four scenes along one camera path, each with its own object, palette and light (palettes and
 * reasons in gates/round5/PALETTES.md). No rooms or doors: the camera arcs from scene to scene through
 * open space while a studio backdrop (a lit gradient, a soft glow behind the object, a vignette) and the
 * fog change with it.
 *
 * 1. The request: one sheet of paper taped up in a pale stone studio, still, in soft daylight.
 * 2. The rules: on the way there the client's words lift off the paper and fly onto type blocks in a
 *    graphite studio. Every word gets a verdict chip, and the missing decisions are labelled empty sockets.
 * 3. The second look: a magnifier over the line, which you can drag; a constellation of the on-device
 *    models turning behind it.
 * 4. Your brief: cards fan out of a stack into the brief and a gold seal drops on it, in daylight.
 *
 * Text on objects is drawn on canvas textures; everything you read or press is HTML outside the canvas.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { easeInOutCubic } from './motion';

interface Palette {
  /** Fog colour, and the backdrop's average tone. */
  bg: number;
  /** The studio backdrop: top and bottom of the sweep, the glow behind the object, and the vignette. */
  top: number;
  bottom: number;
  glow: number;
  glowR: number;
  vignette: number;
  fogNear: number;
  fogFar: number;
  /** How much of the studio environment the metals and glass reflect. */
  env: number;
}

export const TOUR_PALETTES: Palette[] = [
  // Fog starts past the phone camera's distance (up to 64 units), so the paper is never washed out.
  // Stone studio: warm pale stone, white paper, a soft daylight pool behind the sheet.
  { bg: 0xdcd4c7, top: 0xe5dfd5, bottom: 0xc8bdad, glow: 0xf0ebe2, glowR: 0.42, vignette: 0.32, fogNear: 80, fogFar: 220, env: 0.3 },
  // Graphite studio: deep neutral grey, the white type blocks lit from above.
  { bg: 0x1d2026, top: 0x2b2f37, bottom: 0x111317, glow: 0x3e4450, glowR: 0.46, vignette: 0.55, fogNear: 95, fogFar: 240, env: 0.35 },
  { bg: 0x0b0d26, top: 0x0b0d26, bottom: 0x0b0d26, glow: 0x0b0d26, glowR: 0.4, vignette: 0, fogNear: 110, fogFar: 260, env: 0.4 },
  { bg: 0xefe9df, top: 0xefe9df, bottom: 0xefe9df, glow: 0xefe9df, glowR: 0.4, vignette: 0, fogNear: 110, fogFar: 260, env: 0.85 },
];

/** Scene centres along the path, and where the camera stands for each (objects sit right of centre). */
const FOV = 42;
/** The app's page colour, which the last push fades into. */
const APP_BG = new THREE.Color(0xf5f5f2);
const CENTRES = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(90, 6, -50), new THREE.Vector3(190, -2, -20), new THREE.Vector3(290, 4, -70)];
/** Exact object-group centre offset and horizontal world width for each scene on portrait mobile screens. */
const SCENE_MOBILE = [
  { x: 4.0, y: -0.4, w: 18.0 },
  { x: 4.6, y: 0.4, w: 19.6 },
  { x: 3.0, y: -0.9, w: 23.4 },
  { x: 4.1, y: 0.2, w: 18.6 },
] as const;

export function cameraFor(i: number, mobile: boolean, aspect = 0.46, width = 1440): { pos: THREE.Vector3; look: THREE.Vector3 } {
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
  if (mobile) {
    // Phone: centre each scene horizontally by its true world width (no left/right clipping) and aim slightly
    // lower so the 3D scene frames cleanly in the top half above the bottom caption card.
    const m = SCENE_MOBILE[i]!;
    const halfH = tanH * Math.max(0.32, aspect);
    const far = Math.max(34, m.w / 2 / halfH + 2);
    const look = new THREE.Vector3(c.x + m.x, c.y + m.y - far * tanH * 0.36, c.z);
    const pos = new THREE.Vector3(c.x + m.x, c.y + m.y + 1.8, c.z + far);
    return { pos, look };
  }
  // Desktop stops 3 & 4: the panel is on the left, so the camera looks a little left of the object.
  const look = c.clone().add(new THREE.Vector3(-2, 0, 0));
  const pos = c.clone().add(new THREE.Vector3(-4, 3, 27));
  return { pos, look };
}

/**
 * The studio backdrop: a full-screen sweep drawn behind everything. A vertical gradient (the light falls
 * from above), a soft glow behind the object, a vignette, and a little dither so the gradient never bands.
 * Its colours are exact (no tone mapping), like the flat backgrounds it replaces.
 */
function makeBackdrop(glowAt: THREE.Vector2): { mesh: THREE.Mesh; u: { top: THREE.Color; bottom: THREE.Color; glow: THREE.Color; glowR: { value: number }; vig: { value: number }; aspect: { value: number } } } {
  const top = new THREE.Color();
  const bottom = new THREE.Color();
  const glow = new THREE.Color();
  const glowR = { value: 0.4 };
  const vig = { value: 0 };
  const aspect = { value: 1 };
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTop: { value: top }, uBottom: { value: bottom }, uGlow: { value: glow }, uGlowAt: { value: glowAt }, uGlowR: glowR, uVig: vig, uAspect: aspect },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 1.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop;
      uniform vec3 uBottom;
      uniform vec3 uGlow;
      uniform vec2 uGlowAt;
      uniform float uGlowR;
      uniform float uVig;
      uniform float uAspect;
      varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main() {
        vec3 c = mix(uBottom, uTop, smoothstep(0.0, 1.0, vUv.y));
        vec2 d = vUv - uGlowAt;
        d.x *= uAspect;
        c = mix(c, uGlow, exp(-dot(d, d) / (uGlowR * uGlowR)));
        vec2 v = vUv - 0.5;
        v.x *= min(uAspect, 1.6);
        c *= 1.0 - uVig * dot(v, v);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
        gl_FragColor.rgb += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
      }`,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return { mesh, u: { top, bottom, glow, glowR, vig, aspect } };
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
    ctx.fillStyle = '#fffcf5';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(26, 19, 16, 0.16)';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, w - 6, h - 6);
    // A whisper of tooth so it reads as paper, not a screen.
    ctx.fillStyle = 'rgba(80, 60, 40, 0.025)';
    for (let i = 0; i < 1600; i++) ctx.fillRect((i * 7919) % w, (i * 104729) % h, 2, 2);
    const left = 170;
    ctx.fillStyle = '#2a1f17';
    ctx.font = '700 54px ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';
    ctx.fillText('CLIENT MESSAGE  ·  11:42 PM', left, 205);
    ctx.fillStyle = 'rgba(26, 19, 16, 0.28)';
    ctx.fillRect(left, 250, w - left * 2, 4);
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
          ctx.fillStyle = '#120d0a';
          ctx.fillText('“', left - q, base[li]!);
        }
      }
      ws.forEach((word, wi) => {
        const text = li === 1 && wi === ws.length - 1 ? `${word}.”` : word;
        const ww = ctx.measureText(word).width;
        if (boxes.length < 5) boxes.push({ word, cx: x + ww / 2, cy: base[li]! - 58 });
        if (words) {
          ctx.fillStyle = '#120d0a';
          ctx.fillText(text, x, base[li]!);
        }
        x += ctx.measureText(text).width + space;
      });
    });
    ctx.fillStyle = '#2a1f17';
    ctx.font = '600 52px "Libre Franklin", system-ui, sans-serif';
    ctx.fillText(words ? 'Sent from WhatsApp' : 'Sent from WhatsApp  ·  the words have gone to be read', left, 1090);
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
  // The stone backdrop is drawn behind everything; this wall only catches the paper's shadow (a warm
  // umber, never a cold grey), writes no depth and so never hides the flight to stop 2.
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(60, 40), new THREE.ShadowMaterial({ color: 0x3a2f24, opacity: 0.36, depthWrite: false }));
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
  // Keep emissive and light balanced so bright paper stays clean while dark metadata never blows out under ACES.
  const mat = new THREE.MeshStandardMaterial({ map: withWords, roughness: 0.85, emissive: 0xffffff, emissiveMap: withWords, emissiveIntensity: 0.24 });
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

  // Daylight from the upper left, a soft shadow on the stone, and a warm fill so nothing goes muddy.
  const sun = new THREE.DirectionalLight(0xfff4e8, 1.08);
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
  root.add(sun, new THREE.HemisphereLight(0xfffaf2, 0xd6ccbd, 0.5));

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
      mat.emissiveMap = mat.map;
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
    if (verdict !== 'unclear') {
      // Plain is an outline; Confirmed is solid ink with a light edge so it holds on the graphite.
      ctx.strokeStyle = verdict === 'plain' ? 'rgba(255, 255, 255, 0.7)' : 'rgba(255, 255, 255, 0.5)';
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
  // The graphite backdrop is drawn behind everything; the floor only catches the blocks' shadows.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 40), new THREE.ShadowMaterial({ color: 0x050608, opacity: 0.5, depthWrite: false }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(6, -2.4, -4);
  floor.receiveShadow = true;
  root.add(floor);
  const stickMat = new THREE.MeshStandardMaterial({ color: 0x4a505c, metalness: 0.6, roughness: 0.38 });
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
      ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(246, 244, 238, 0.82)';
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
  root.add(sun, new THREE.HemisphereLight(0xf4f5f8, 0x2b2f37, 0.6));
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
  tick: (t: number, dt: number) => void;
  /** Tells the glass where the eye is, once per frame before rendering. */
  view: (camera: THREE.Camera) => void;
}

/** Canvas px per world unit on the line board: high enough that the magnifier still has detail to show. */
const BOARD_PX = 170;
const BOARD_W = 21;
const BOARD_H = 6;
const LENS_R = 3.4;

/**
 * The magnifier's glass. It does not refract a blurred copy of the screen: it finds the point on the board
 * behind each pixel, pulls it toward the lens centre (stronger toward the rim, as a real convex lens does)
 * and reads the board's own high-resolution texture there, so the enlarged text stays sharp. A faint
 * colour split at the rim, a darkened edge and a soft highlight make it read as glass.
 */
function magnifierMaterial(map: THREE.Texture, bgColor: THREE.Color): { mat: THREE.ShaderMaterial; cam: THREE.Vector3; centre: THREE.Vector3; boardInv: THREE.Matrix4 } {
  const cam = new THREE.Vector3();
  const centre = new THREE.Vector3();
  const boardInv = new THREE.Matrix4();
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: map },
      uBoardInv: { value: boardInv },
      uBoardHalf: { value: new THREE.Vector2(BOARD_W / 2, BOARD_H / 2) },
      uCam: { value: cam },
      uCentre: { value: centre },
      uMag: { value: 1.7 },
      uBg: { value: bgColor },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform mat4 uBoardInv;
      uniform vec2 uBoardHalf;
      uniform vec3 uCam;
      uniform vec3 uCentre;
      uniform float uMag;
      uniform vec3 uBg;
      varying vec3 vWorld;
      varying vec2 vUv;
      // Where the ray from the eye through a world point meets the board (board units, centre origin).
      vec2 onBoard(vec3 p) {
        vec3 o = (uBoardInv * vec4(uCam, 1.0)).xyz;
        vec3 d = (uBoardInv * vec4(p, 1.0)).xyz - o;
        return (o + d * (-o.z / d.z)).xy;
      }
      vec3 board(vec2 q) {
        vec2 uv = q / (2.0 * uBoardHalf) + 0.5;
        if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return uBg;
        return texture2D(uMap, uv).rgb;
      }
      void main() {
        vec2 c = vUv - 0.5;
        float r = clamp(length(c) * 2.0, 0.0, 1.0);
        vec2 mid = onBoard(uCentre);
        vec2 off = (onBoard(vWorld) - mid) / (uMag * (1.0 + 0.14 * r * r));
        float split = 0.016 * r * r * r;
        vec3 col = vec3(board(mid + off * (1.0 + split)).r, board(mid + off).g, board(mid + off * (1.0 - split)).b);
        col *= mix(1.0, 0.72, smoothstep(0.82, 1.0, r));
        // A thin crescent of window light along the upper-left rim and one small hard glint, not a milky blob.
        vec2 dir = c / max(length(c), 1e-4);
        float crescent = smoothstep(0.78, 0.97, r) * (1.0 - smoothstep(0.97, 1.0, r)) * max(0.0, dot(dir, vec2(-0.62, 0.78)));
        float glint = exp(-pow(length(c - vec2(-0.21, 0.25)) / 0.035, 2.0));
        col += vec3(0.88, 0.94, 1.0) * (crescent * 0.32 + glint * 0.55);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
    toneMapped: false,
  });
  return { mat, cam, centre, boardInv };
}

function buildLens(root: THREE.Group, disposables: { dispose(): void }[]): LensScene {
  // The line board is unlit: its gradient and glow are drawn into the texture, so the board and the view
  // through the magnifier show exactly the same colours.
  const lineTex = textTexture((ctx, w, h) => {
    const k = BOARD_PX / (1400 / BOARD_W);
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#171a4c');
    g.addColorStop(1, '#2a2873');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const glow = ctx.createRadialGradient(w * 0.3, h * 0.2, 0, w * 0.3, h * 0.2, w * 0.45);
    glow.addColorStop(0, 'rgba(143, 211, 255, 0.16)');
    glow.addColorStop(1, 'rgba(143, 211, 255, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(143, 211, 255, 0.24)';
    ctx.lineWidth = 6 * k;
    ctx.strokeRect(12 * k, 12 * k, w - 24 * k, h - 24 * k);
    ctx.font = `700 ${82 * k}px "Zilla Slab", Georgia, serif`;
    ctx.fillStyle = '#eef0ff';
    ctx.textBaseline = 'middle';
    ctx.fillText('Build a modern website', 115 * k, h / 2 - 42 * k);
    ctx.fillStyle = '#ffc247';
    ctx.fillText('quickly', 115 * k, h / 2 + 68 * k);
    ctx.font = `italic 400 ${44 * k}px "Spectral", Georgia, serif`;
    ctx.fillStyle = '#8fd3ff';
    ctx.fillText('→ may set a launch date', 435 * k, h / 2 + 74 * k);
  }, BOARD_W * BOARD_PX, BOARD_H * BOARD_PX);
  const boardMat = new THREE.MeshBasicMaterial({ map: lineTex, toneMapped: false });
  const board = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_W, BOARD_H), boardMat);
  board.position.set(3, -1, -1);
  root.add(board);

  const glass = magnifierMaterial(lineTex, new THREE.Color(TOUR_PALETTES[2]!.bg));
  const brass = new THREE.MeshStandardMaterial({ color: 0x9aa3b8, metalness: 0.9, roughness: 0.25 });
  const lens = new THREE.Group();
  const face = new THREE.Mesh(new THREE.CircleGeometry(LENS_R, 96), glass.mat);
  face.position.z = 0.3;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(3.45, 0.28, 24, 96), brass);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 6, 24), brass);
  handle.position.set(3.6, -4.2, 0);
  handle.rotation.z = Math.PI / 5;
  lens.add(face, ring, handle);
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
  disposables.push(lineTex, boardMat, board.geometry, face.geometry, glass.mat, ring.geometry, handle.geometry, brass, starGeo);

  // Once someone grabs the lens it stays where they put it; until then it sweeps the line by itself.
  const drag = { held: false, moved: false, target: new THREE.Vector3(3, -0.5, 2.6) };
  return {
    lens,
    drag,
    tick: (t, dt) => {
      const k1 = 1 - Math.exp(-dt * 25);
      const k2 = 1 - Math.exp(-dt * 7.5);
      const kr = 1 - Math.exp(-dt * 13);
      if (drag.moved) {
        lens.position.lerp(drag.target, drag.held ? k1 : k2);
        lens.rotation.z += ((drag.target.x - lens.position.x) * -0.04 - lens.rotation.z) * kr;
      } else {
        lens.position.x = 3 + Math.sin(t * 0.55) * 5.2;
        lens.position.y = -0.5 + Math.cos(t * 0.8) * 0.55;
        lens.rotation.z = Math.sin(t * 0.55) * 0.12;
      }
      stars.rotation.y = t * 0.05;
    },
    view: (camera) => {
      board.updateWorldMatrix(true, false);
      glass.boardInv.copy(board.matrixWorld).invert();
      camera.getWorldPosition(glass.cam);
      face.getWorldPosition(glass.centre);
    },
  };
}

/* ---------- Scene 4: your brief ---------- */

/** Card faces are drawn at twice their largest on-screen size, so labels and notes stay sharp. */
function cardTexture(title: string, value: string, note: string): THREE.CanvasTexture {
  return textTexture((ctx) => {
    ctx.fillStyle = '#fdfcf9';
    ctx.fillRect(0, 0, 1280, 600);
    ctx.fillStyle = '#5e5e58';
    ctx.font = '600 44px ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';
    ctx.letterSpacing = '5px';
    ctx.fillText(title.toUpperCase(), 88, 132);
    ctx.letterSpacing = '0px';
    ctx.fillStyle = '#0a0a0a';
    ctx.font = '700 124px "Zilla Slab", Georgia, serif';
    ctx.fillText(value, 84, 310);
    ctx.font = 'italic 400 64px "Spectral", Georgia, serif';
    ctx.fillStyle = note.startsWith('✓') ? '#121212' : '#6f520c';
    ctx.fillText(note, 88, 450);
  }, 1280, 600);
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
    // The printed face is unlit and skips tone mapping, so its greys stay the greys that were drawn
    // (the lit, tone-mapped face washed the labels out). The edges still take the daylight.
    const face = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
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
  // The cap's UVs run sideways once the seal is stood up; turn the print so READY reads left to right.
  sealTex.center.set(0.5, 0.5);
  sealTex.rotation = Math.PI / 2;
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
  root.add(sun, sun.target, new THREE.HemisphereLight(0xfff8ee, 0xd8cfc0, 1.6));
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
  const fog = new THREE.Fog(bg.clone(), TOUR_PALETTES[0]!.fogNear, TOUR_PALETTES[0]!.fogFar);
  scene.fog = fog;
  // The glow sits behind the object right of the panel on desktop; on a phone it sits above the object so
  // the sheet keeps a darker ground under it.
  const backdrop = makeBackdrop(opts.mobile ? new THREE.Vector2(0.5, 0.8) : new THREE.Vector2(0.66, 0.52));
  scene.add(backdrop.mesh);
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 600);
  // A soft studio environment so metal reads as metal and the lens has something to refract.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  const envRT = pmrem.fromScene(roomEnv, 0.04);
  const envTex = envRT.texture;
  scene.environment = envTex;
  scene.environmentIntensity = TOUR_PALETTES[0]!.env;
  roomEnv.dispose();
  pmrem.dispose();

  const disposables: { dispose(): void }[] = [backdrop.mesh.geometry];

  /** Everything a scene's palette sets, so a move can blend from wherever the last one left off. */
  interface Skin {
    bg: THREE.Color;
    top: THREE.Color;
    bottom: THREE.Color;
    glow: THREE.Color;
    glowR: number;
    vig: number;
    fogNear: number;
    fogFar: number;
    env: number;
  }
  const skinOf = (p: Palette): Skin => ({ bg: new THREE.Color(p.bg), top: new THREE.Color(p.top), bottom: new THREE.Color(p.bottom), glow: new THREE.Color(p.glow), glowR: p.glowR, vig: p.vignette, fogNear: p.fogNear, fogFar: p.fogFar, env: p.env });
  const u = backdrop.u;
  const snapshot = (): Skin => ({ bg: bg.clone(), top: u.top.clone(), bottom: u.bottom.clone(), glow: u.glow.clone(), glowR: u.glowR.value, vig: u.vig.value, fogNear: fog.near, fogFar: fog.far, env: scene.environmentIntensity });
  const lerp = THREE.MathUtils.lerp;
  // A straight blend of every colour: stone to graphite reads as the studio lights going down, with no
  // detour through another hue.
  const blend = (a: Skin, b: Skin, k: number) => {
    bg.copy(a.bg).lerp(b.bg, k);
    u.top.copy(a.top).lerp(b.top, k);
    u.bottom.copy(a.bottom).lerp(b.bottom, k);
    u.glow.copy(a.glow).lerp(b.glow, k);
    u.glowR.value = lerp(a.glowR, b.glowR, k);
    u.vig.value = lerp(a.vig, b.vig, k);
    fog.color.copy(bg);
    fog.near = lerp(a.fogNear, b.fogNear, k);
    fog.far = lerp(a.fogFar, b.fogFar, k);
    scene.environmentIntensity = lerp(a.env, b.env, k);
  };
  blend(skinOf(TOUR_PALETTES[0]!), skinOf(TOUR_PALETTES[0]!), 1);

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
      // A paper-white halo keeps the ink readable while the studio dims from stone to graphite.
      ctx.shadowColor = 'rgba(255, 253, 248, 0.95)';
      ctx.shadowBlur = 22;
      ctx.fillText(word, w / 2, h / 2 + 10);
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
  const scratchFront = new THREE.Vector3();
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
      scratchFront.copy(camera.position).addScaledVector(fwd, 15).addScaledVector(right, off + widths[i]! / 2).addScaledVector(upv, 1.2);
      off += widths[i]! + 0.5;
      const ease = (x: number) => x * x * (3 - 2 * x);
      if (a < 0.5) {
        const e = ease(a * 2);
        b.mesh.position.copy(b.from).lerp(scratchFront, e);
        b.mesh.scale.setScalar(1 + (0.55 - 1) * e);
      } else {
        const e = ease((a - 0.5) * 2);
        b.mesh.position.copy(scratchFront).lerp(b.to, e);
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

  let current = 0;
  const enterAt = [performance.now(), -1, -1, -1];
  let move: { from: THREE.Vector3; to: THREE.Vector3; mid: THREE.Vector3; lookFrom: THREE.Vector3; lookTo: THREE.Vector3; skin: [Skin, Skin]; target: number; late: boolean; t0: number; ms: number; bridge: boolean; done: () => void } | null = null;
  let exitState: { t0: number; ms: number; from: THREE.Vector3; to: THREE.Vector3; cb: (p: number) => void; done: () => void } | null = null;
  const resize = () => {
    const w = Math.max(1, host.clientWidth || window.innerWidth || 1);
    const h = Math.max(1, host.clientHeight || window.innerHeight || 1);
    renderer.setSize(w, h, false);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    u.aspect.value = w / h;
    if (!move && !exitState) {
      const cam = cameraFor(current, opts.mobile, camera.aspect, w);
      camera.position.copy(cam.pos);
      look.copy(cam.look);
    }
  };
  const startCam = cameraFor(0, opts.mobile, (host.clientWidth || window.innerWidth || 1) / (host.clientHeight || window.innerHeight || 1), host.clientWidth || window.innerWidth || 1);
  const look = startCam.look.clone();
  resize();
  window.addEventListener('resize', resize);
  // The tour opens with a short push in toward the paper.
  camera.position.copy(startCam.pos).add(new THREE.Vector3(0, 2, 14));
  camera.lookAt(look);
  const intro = { from: camera.position.clone(), to: startCam.pos.clone(), t0: performance.now(), ms: opts.reduced ? 0 : 1400 };

  let raf = 0;
  let lastNow = performance.now();
  let stopped = false;
  let contextLost = false;

  const frame = (now: number) => {
    if (stopped || contextLost) return;
    const dt = Math.max(0, Math.min(0.05, (now - lastNow) / 1000));
    lastNow = now;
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
      // Between stops 1 and 2 the studio keeps its stone light while the words lift off and hang in front of
      // you, and dims to graphite as they land: the in-between grey only lasts a moment.
      blend(move.skin[0], move.skin[1], move.late ? THREE.MathUtils.smoothstep(k, 0.35, 0.95) : k);
      if (bridging && move.bridge) flyBridge(k);
      if (k >= 1) {
        const done = move.done;
        move = null;
        done();
      }
    }
    if (exitState) {
      const k = Math.min(1, (now - exitState.t0) / exitState.ms);
      camera.position.lerpVectors(exitState.from, exitState.to, easeInOutCubic(k));
      const exitLerp = 1 - Math.exp(-dt * 4.8);
      bg.lerp(APP_BG, exitLerp);
      u.top.lerp(APP_BG, exitLerp);
      u.bottom.lerp(APP_BG, exitLerp);
      u.glow.lerp(APP_BG, exitLerp);
      u.vig.value *= Math.pow(0.92, dt * 60);
      fog.color.copy(bg);
      exitState.cb(k);
      if (k >= 1) {
        const done = exitState.done;
        exitState = null;
        done();
      }
    }
    camera.lookAt(look);
    // Only the scene in view (and the one a move is heading to) is drawn: the others would show as stray
    // slivers on the horizon, such as stop 4's floor seen edge-on from stop 3.
    groups.forEach((g, j) => (g.visible = j === current || (move !== null && j === move.target)));
    const since = (i: number) => (enterAt[i]! < 0 ? 0 : (now - enterAt[i]!) / 1000);
    request.tick(t);
    rules.tick(t, opts.reduced ? 5 : since(1));
    if (bridging && !move && current === 1) settleBridge(since(1));
    glass.tick(t, dt);
    if (current === 2 || move) glass.view(camera);
    tick4(t, opts.reduced ? 5 : since(3));
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  };
  const onContextLost = (e: Event) => {
    e.preventDefault();
    contextLost = true;
    cancelAnimationFrame(raf);
  };
  const onContextRestored = () => {
    if (stopped) return;
    contextLost = false;
    lastNow = performance.now();
    raf = requestAnimationFrame(frame);
  };
  canvas.addEventListener('webglcontextlost', onContextLost, false);
  canvas.addEventListener('webglcontextrestored', onContextRestored, false);
  raf = requestAnimationFrame(frame);

  return {
    goTo(i: number) {
      return new Promise<void>((resolve) => {
        intro.ms = 0;
        glass.drag.held = false;
        canvas.style.cursor = '';
        const vw = Math.max(1, host.clientWidth || window.innerWidth || 1);
        const from = cameraFor(current, opts.mobile, camera.aspect, vw);
        const to = cameraFor(i, opts.mobile, camera.aspect, vw);
        const target = TOUR_PALETTES[i]!;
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
          blend(skinOf(target), skinOf(target), 1);
          finish();
          return;
        }
        const bridgeNow = current === 0 && i === 1;
        if (bridgeNow) startBridge();
        else if (i === 0) resetBridge();
        move = { from: camera.position.clone(), to: to.pos, mid, lookFrom: look.clone(), lookTo: to.look, skin: [snapshot(), skinOf(target)], target: i, late: current + i === 1, t0: performance.now(), ms: 1700, bridge: bridgeNow, done: finish };
      });
    },
    exit(ms: number, onProgress: (p: number) => void) {
      return new Promise<void>((resolve) => {
        intro.ms = 0;
        glass.drag.held = false;
        canvas.style.cursor = '';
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
      if (move) {
        const d = move.done;
        move = null;
        d();
      }
      if (exitState) {
        const d = exitState.done;
        exitState = null;
        d();
      }
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('webglcontextlost', onContextLost, false);
      canvas.removeEventListener('webglcontextrestored', onContextRestored, false);
      canvas.removeEventListener('pointerdown', onLensDown);
      canvas.removeEventListener('pointermove', onLensMove);
      canvas.removeEventListener('pointerup', onLensUp);
      canvas.removeEventListener('pointercancel', onLensUp);
      disposables.forEach((d) => d.dispose());
      envTex.dispose();
      envRT.dispose();
      scene.traverse((o) => {
        if ((o as THREE.Light).isLight && typeof (o as THREE.Light).dispose === 'function') {
          (o as THREE.Light).dispose();
          const shadow = (o as THREE.DirectionalLight).shadow;
          shadow?.map?.dispose();
        }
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
