/**
 * The tour: four scenes along one camera path, each with its own object, palette and light (palettes and
 * reasons in gates/round3/PALETTES.md). No rooms or doors: the camera arcs from scene to scene through
 * open space while the background and fog change colour, so each step feels like a different place.
 *
 * 1. The request: one curled sheet of paper under a warm lamp, dust drifting in the light.
 * 2. The rules: the client's words as metal type blocks on a composing stick. Unclear words lift and glow
 *    amber, the Confirmed word is lit white, and missing decisions are empty vermilion sockets.
 * 3. The second look: a glass lens with real refraction sweeps the line, a constellation of the on-device
 *    models turning behind it.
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
  { bg: 0x0f0d0b, fogNear: 30, fogFar: 120, env: 0.12 },
  { bg: 0x15171c, fogNear: 30, fogFar: 130, env: 0.35 },
  { bg: 0x0b0d26, fogNear: 30, fogFar: 130, env: 0.4 },
  { bg: 0xefe9df, fogNear: 45, fogFar: 160, env: 0.85 },
];

/** Scene centres along the path, and where the camera stands for each (objects sit right of centre). */
const FOV = 42;
const CENTRES = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(90, 6, -50), new THREE.Vector3(190, -2, -20), new THREE.Vector3(290, 4, -70)];

function cameraFor(i: number, mobile: boolean, aspect = 0.46): { pos: THREE.Vector3; look: THREE.Vector3 } {
  const c = CENTRES[i]!;
  // Desktop: the panel is on the left, so the camera looks a little left of the object.
  const look = c.clone().add(new THREE.Vector3(mobile ? 5 : -2, mobile ? -4 : 0, 0));
  // Phone: back off until each scene's widest object (about 19 units) fits the narrow portrait view.
  const halfH = Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * Math.max(0.3, aspect);
  const far = mobile ? Math.min(64, Math.max(36, 9.5 / halfH)) : 27;
  const pos = c.clone().add(new THREE.Vector3(mobile ? 0 : -4, mobile ? 4 + (far - 36) * 0.12 : 3, far));
  return { pos, look };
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

function buildRequest(root: THREE.Group, disposables: { dispose(): void }[]): (t: number) => void {
  const desk = new THREE.Mesh(new THREE.PlaneGeometry(90, 60), new THREE.MeshStandardMaterial({ color: 0x1a1714, roughness: 0.92 }));
  desk.rotation.x = -Math.PI / 2;
  desk.position.y = -6;
  desk.receiveShadow = true;
  root.add(desk);

  const tex = textTexture((ctx, w, h) => {
    ctx.fillStyle = '#f4efe4';
    ctx.fillRect(0, 0, w, h);
    // Faint rules, as on a notepad.
    ctx.strokeStyle = 'rgba(10,10,10,0.07)';
    ctx.lineWidth = 2;
    for (let y = 120; y < h; y += 64) {
      ctx.beginPath();
      ctx.moveTo(60, y);
      ctx.lineTo(w - 60, y);
      ctx.stroke();
    }
    ctx.fillStyle = '#0a0a0a';
    ctx.font = 'italic 400 76px "Spectral", Georgia, serif';
    ctx.fillText('“Build a modern', 80, 290);
    ctx.fillText('website quickly.”', 80, 380);
    ctx.font = '500 30px "Libre Franklin", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(10,10,10,0.55)';
    ctx.fillText('From a client · 11:42 pm', 80, 470);
  }, 1024, 640);
  const geo = new THREE.PlaneGeometry(16, 10, 48, 24);
  const p = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    // A soft lengthwise bow and a lifted corner, the way a page lies on a desk.
    const bow = 0.45 * Math.cos((x / 16) * Math.PI);
    const curl = Math.max(0, (x - 4) / 4) ** 2 * Math.max(0, (y - 1) / 4) * 1.6;
    p.setZ(i, bow + curl);
  }
  geo.computeVertexNormals();
  const paper = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.78, side: THREE.DoubleSide }));
  paper.castShadow = true;
  paper.position.set(4, -1, 0);
  paper.rotation.set(-0.9, 0.12, 0.08);
  root.add(paper);

  const lamp = new THREE.SpotLight(0xffd9a8, 2600, 120, 0.62, 0.55, 1.6);
  lamp.position.set(-10, 26, 14);
  lamp.target = paper;
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(1024, 1024);
  lamp.shadow.bias = -0.0004;
  root.add(lamp);
  root.add(new THREE.AmbientLight(0xffe7cc, 0.06));

  // Dust in the lamp's cone.
  const n = 260;
  const dust = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    dust[i * 3] = -8 + Math.random() * 20;
    dust[i * 3 + 1] = -4 + Math.random() * 24;
    dust[i * 3 + 2] = -6 + Math.random() * 16;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dust, 3));
  const motes = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: 0xffd9a8, size: 0.09, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
  root.add(motes);

  disposables.push(geo, tex, dustGeo, desk.geometry);
  return (t) => {
    paper.rotation.z = 0.08 + Math.sin(t * 0.6) * 0.02;
    paper.position.y = -1 + Math.sin(t * 0.9) * 0.15;
    motes.rotation.y = t * 0.03;
    motes.position.y = Math.sin(t * 0.2) * 0.6;
  };
}

/* ---------- Scene 2: the rules ---------- */

function wordBlockTexture(word: string): THREE.CanvasTexture {
  return textTexture((ctx, w, h) => {
    ctx.fillStyle = '#e9e4d8';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#0a0a0a';
    ctx.font = '700 150px "Zilla Slab", Georgia, serif';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(word).width;
    ctx.fillText(word, (w - tw) / 2, h / 2 + 6);
  }, 512, 256);
}

function labelSprite(text: string, color: string, disposables: { dispose(): void }[]): THREE.Sprite {
  const tex = textTexture((ctx, w, h) => {
    ctx.font = '500 56px "Libre Franklin", system-ui, sans-serif';
    ctx.fillStyle = color;
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(text).width;
    ctx.fillText(text, (w - tw) / 2, h / 2);
  }, 512, 96);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const s = new THREE.Sprite(mat);
  s.scale.set(5.3, 1, 1);
  disposables.push(tex, mat);
  return s;
}

function buildRules(root: THREE.Group, disposables: { dispose(): void }[]): (t: number, enter: number) => void {
  // The type sits in its own group, scaled and centred right of the panel.
  const set = new THREE.Group();
  set.scale.setScalar(0.56);
  set.position.set(4, 0, 0);
  root.add(set);
  const steel = new THREE.MeshStandardMaterial({ color: 0x2a2d33, metalness: 0.85, roughness: 0.32 });
  const stick = new THREE.Mesh(new THREE.BoxGeometry(34, 1.2, 6), steel);
  stick.position.set(0, -3.2, 0);
  stick.receiveShadow = true;
  set.add(stick);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 80), new THREE.MeshStandardMaterial({ color: 0x111317, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -3.8;
  floor.receiveShadow = true;
  root.add(floor);

  const words: { word: string; verdict: 'plain' | 'unclear' | 'confirmed' }[] = [
    { word: 'Build', verdict: 'plain' },
    { word: 'a', verdict: 'plain' },
    { word: 'modern', verdict: 'unclear' },
    { word: 'website', verdict: 'confirmed' },
    { word: 'quickly', verdict: 'unclear' },
  ];
  const side = new THREE.MeshStandardMaterial({ color: 0x8c8678, metalness: 0.6, roughness: 0.4 });
  const blocks: { mesh: THREE.Mesh; verdict: string; baseY: number; delay: number; glow?: THREE.Mesh }[] = [];
  const widthOf = (word: string) => 1.4 + word.length * 0.95;
  let x = -(words.reduce((a, w) => a + widthOf(w.word) + 0.25, 0) - 0.25) / 2;
  words.forEach((w, i) => {
    const width = widthOf(w.word);
    const tex = wordBlockTexture(w.word);
    const face = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, metalness: 0.1 });
    const geo = new THREE.BoxGeometry(width, 2.6, 2.4);
    const mesh = new THREE.Mesh(geo, [side, side, side, side, face, side]);
    mesh.castShadow = true;
    mesh.position.set(x + width / 2, -1.3, 0);
    set.add(mesh);
    disposables.push(tex, face, geo);
    let glow: THREE.Mesh | undefined;
    if (w.verdict !== 'plain') {
      const color = w.verdict === 'unclear' ? 0xf2aa55 : 0xffffff;
      const gGeo = new THREE.BoxGeometry(width, 0.18, 2.5);
      const gMat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0, roughness: 0.4 });
      glow = new THREE.Mesh(gGeo, gMat);
      glow.position.set(0, -1.42, 0);
      mesh.add(glow);
      disposables.push(gGeo, gMat);
    }
    blocks.push({ mesh, verdict: w.verdict, baseY: -1.3, delay: i * 0.12, glow });
    x += width + 0.25;
  });

  // Missing decisions: empty sockets with vermilion edges, labelled.
  const missing = ['Pages', 'Budget', 'Launch date', 'Features'];
  const socketGeo = new THREE.BoxGeometry(4.6, 2.6, 2.4);
  const edges = new THREE.EdgesGeometry(socketGeo);
  const edgeMat = new THREE.LineBasicMaterial({ color: 0xe4572e, transparent: true, opacity: 0 });
  disposables.push(socketGeo, edges, edgeMat, steel, side, floor.geometry, stick.geometry);
  const sockets = missing.map((label, i) => {
    const g = new THREE.Group();
    g.add(new THREE.LineSegments(edges, edgeMat));
    const s = labelSprite(label, '#e4572e', disposables);
    s.position.set(0, 2.4, 0);
    g.add(s);
    g.position.set(-8.4 + i * 5.6, -1.3, -6);
    set.add(g);
    return { g, sprite: s };
  });

  const top = new THREE.SpotLight(0xdfe7ff, 1800, 120, 0.7, 0.6, 1.6);
  top.position.set(2, 26, 10);
  top.target = stick;
  top.castShadow = true;
  top.shadow.mapSize.set(1024, 1024);
  root.add(top);
  const rim = new THREE.DirectionalLight(0xffc896, 0.6);
  rim.position.set(-20, 6, -20);
  root.add(rim);
  root.add(new THREE.AmbientLight(0xc8d2ff, 0.05));

  return (t, enter) => {
    blocks.forEach((b) => {
      // Drop into the stick in order, then the verdicts lift.
      const k = easeInOutCubic(Math.min(1, Math.max(0, (enter - b.delay) / 0.5)));
      const lift = b.verdict === 'unclear' ? easeInOutCubic(Math.min(1, Math.max(0, (enter - 1) / 0.6))) * 1.3 + Math.sin(t * 2 + b.delay * 10) * 0.08 * (enter > 1.6 ? 1 : 0) : 0;
      b.mesh.position.y = b.baseY + (1 - k) * 8 + lift;
      if (b.glow) {
        (b.glow.material as THREE.MeshStandardMaterial).emissiveIntensity = Math.min(1, Math.max(0, (enter - 0.9) / 0.5)) * (b.verdict === 'unclear' ? 2.2 : 1.6);
      }
    });
    edgeMat.opacity = Math.min(1, Math.max(0, (enter - 1.3) / 0.5));
    sockets.forEach(({ sprite }) => {
      (sprite.material as THREE.SpriteMaterial).opacity = edgeMat.opacity;
    });
  };
}

/* ---------- Scene 3: the second look ---------- */

function buildLens(root: THREE.Group, disposables: { dispose(): void }[]): (t: number) => void {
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

  return (t) => {
    lens.position.x = 3 + Math.sin(t * 0.55) * 6;
    lens.position.y = -0.5 + Math.cos(t * 0.8) * 0.6;
    lens.rotation.z = Math.sin(t * 0.55) * 0.12;
    stars.rotation.y = t * 0.05;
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
  const tick1 = buildRequest(groups[0]!, disposables);
  const tick2 = buildRules(groups[1]!, disposables);
  const tick3 = buildLens(groups[2]!, disposables);
  const tick4 = buildBrief(groups[3]!, disposables);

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
  const startCam = cameraFor(0, opts.mobile, camera.aspect);
  // The tour opens with a short push in toward the paper.
  camera.position.copy(startCam.pos).add(new THREE.Vector3(0, 2, 14));
  const look = startCam.look.clone();
  camera.lookAt(look);
  const enterAt = [performance.now(), -1, -1, -1];
  let move: { from: THREE.Vector3; to: THREE.Vector3; mid: THREE.Vector3; lookFrom: THREE.Vector3; lookTo: THREE.Vector3; bgFrom: THREE.Color; bgTo: THREE.Color; pal: [Palette, Palette]; t0: number; ms: number; done: () => void } | null = null;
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
      bg.copy(move.bgFrom).lerp(move.bgTo, k);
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
      bg.lerp(new THREE.Color(0xf5f5f0), 0.08);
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
    tick1(t);
    tick2(t, opts.reduced ? 5 : since(1));
    tick3(t);
    tick4(t, opts.reduced ? 5 : since(3));
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  return {
    goTo(i: number) {
      return new Promise<void>((resolve) => {
        const from = cameraFor(current, opts.mobile, camera.aspect);
        const to = cameraFor(i, opts.mobile, camera.aspect);
        const pal: [Palette, Palette] = [TOUR_PALETTES[current]!, TOUR_PALETTES[i]!];
        const mid = from.pos.clone().lerp(to.pos, 0.5).add(new THREE.Vector3(0, 9, 18));
        const finish = () => {
          current = i;
          if (enterAt[i]! < 0 || i === 1 || i === 3) enterAt[i] = performance.now();
          resolve();
        };
        if (opts.reduced) {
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
        move = { from: camera.position.clone(), to: to.pos, mid, lookFrom: look.clone(), lookTo: to.look, bgFrom: bg.clone(), bgTo: new THREE.Color(pal[1].bg), pal, t0: performance.now(), ms: 1700, done: finish };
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
