import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { prefersReducedMotion } from '../utils/motion';
import { OPENING_VIDEO, ROOMS, WALL_SNIPPETS, type Seg } from './content';
import { collectDotRects, playDotMatrix } from './dots';
import {
  buildScene,
  easeInOutCubic,
  makeGeo,
  panelOpacity,
  planeTransform,
  planeVisible,
  smoothstep,
  xForZ,
  type Geo,
  type PlaneSpec,
} from './house';
import { markIntroSeen } from './show';

type Phase = 'title' | 'title-out' | 'dots' | 'window' | 'enter' | 'flying' | 'house' | 'exit';
type ProductState = 'hidden' | 'sharp' | 'glass';

const TITLE_MS = 3600;
const LAST = ROOMS.length - 1;

export interface IntroProps {
  /** Make the app visible underneath (the overlay is still on top). */
  onReveal: () => void;
  /** Remove the overlay. */
  onDone: () => void;
}

function BrandMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="3" fill="#efeadf" />
      <rect x="5" y="5" width="22" height="3.5" fill="#211c17" />
      <rect x="5" y="12" width="15" height="5" fill="#cfe1cd" />
      <rect x="5" y="16.2" width="15" height="1.6" fill="#2f6a3b" />
      <rect x="5" y="21" width="22" height="5" fill="#eedcab" />
      <rect x="5" y="25.2" width="22" height="1.6" fill="#94650f" />
    </svg>
  );
}

function Segs({ segs, mark }: { segs: Seg[]; mark: (k: 'c' | 'u', t: string, i: number) => ReactNode }) {
  return (
    <>
      {segs.map((s, i) => (typeof s === 'string' ? <span key={i}>{s}</span> : mark(s.k, s.t, i)))}
    </>
  );
}

/* ---------- Scene 1: the card wall (after the Peacock-style poster wall) ---------- */

const WALL_COLS = 7;
const WALL_ROWS = 8;

function Wall() {
  const trackRef = useRef<HTMLDivElement>(null);
  // As in the poster-wall reference, the mouse wheel pushes the endless scroll faster for a moment.
  useEffect(() => {
    let decay = 0;
    const onWheel = (e: WheelEvent) => {
      const anim = trackRef.current?.getAnimations?.()[0];
      if (!anim) return;
      anim.playbackRate = Math.min(14, 1 + Math.abs(e.deltaY) / 12);
      clearTimeout(decay);
      decay = window.setTimeout(() => {
        anim.playbackRate = 1;
      }, 140);
    };
    window.addEventListener('wheel', onWheel, { passive: true });
    return () => {
      clearTimeout(decay);
      window.removeEventListener('wheel', onWheel);
    };
  }, []);
  const cards = useMemo(() => {
    const out: number[] = [];
    for (let r = 0; r < WALL_ROWS; r++) {
      for (let c = 0; c < WALL_COLS; c++) out.push((r * WALL_COLS + c + r * 3) % WALL_SNIPPETS.length);
    }
    return [...out, ...out];
  }, []);
  return (
    <div className="intro-wall" aria-hidden="true">
      <div className="intro-wall__plane">
        <div className="intro-wall__track" ref={trackRef}>
          {cards.map((n, i) => {
            const s = WALL_SNIPPETS[n]!;
            return (
              <div className="wcard" key={i}>
                <p className="wcard__text">
                  <Segs segs={s.segs} mark={(k, t, j) => <mark key={j} className={`wmark wmark--${k}`}>{t}</mark>} />
                </p>
                <span className={`wcard__tag wcard__tag--${s.tagKind}`}>{s.tag}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function TitleScene({ leaving, onVideoEnd }: { leaving: boolean; onVideoEnd: () => void }) {
  const [videoFailed, setVideoFailed] = useState(false);
  const video = OPENING_VIDEO && !videoFailed ? OPENING_VIDEO : null;
  return (
    <div className={`intro-title${leaving ? ' is-leaving' : ''}`}>
      {video ? (
        <video
          className="intro-title__video"
          src={video}
          muted
          autoPlay
          playsInline
          onEnded={onVideoEnd}
          onError={() => setVideoFailed(true)}
        />
      ) : (
        <Wall />
      )}
      <div className="intro-title__inner" aria-hidden="true">
        <BrandMark className="intro-title__mark" />
        <p className="intro-wordmark">
          {'Brief'.split('').map((l, i) => (
            <span className="intro-wordmark__l" key={`b${i}`}>{l}</span>
          ))}
          <span className="intro-wordmark__ready">
            {'Ready'.split('').map((l, i) => (
              <span className="intro-wordmark__l" key={`r${i}`}>{l}</span>
            ))}
          </span>
        </p>
        <p className="intro-title__tagline">Client words in. A grounded brief out.</p>
        <p className="intro-title__by">by Thanmay BD</p>
      </div>
    </div>
  );
}

/* ---------- Scene 2: the product window (dot-matrix target and the window into the house) ---------- */

function ProductWindow({ state, width, ref }: { state: ProductState; width: number; ref: Ref<HTMLDivElement> }) {
  return (
    <div ref={ref} className={`pw pw--${state}`} style={{ width }}>
      <div className="pw__content">
        <div className="pw__bar">
          <BrandMark className="pw__mark" />
          <span className="pw__app" data-dot="text">BriefReady</span>
          <span className="pw__crumb" data-dot="text">Your brief</span>
        </div>
        <div className="pw__body">
          <p className="pw__label" data-dot="text">Client request</p>
          <p className="pw__quote">
            <span data-dot="text">“Build a </span>
            <span className="pmark pmark--u" data-dot="unclear">modern</span>
            <span data-dot="text"> </span>
            <span className="pmark pmark--c" data-dot="confirmed">website</span>
            <span data-dot="text"> </span>
            <span className="pmark pmark--u" data-dot="unclear">quickly</span>
            <span data-dot="text">.”</span>
          </p>
          <div className="pw__strip" aria-hidden="true">
            {Array.from({ length: 12 }, (_, i) => (
              <span key={i} className={`pw__seg${i === 0 ? ' is-on' : ''}`} data-dot={i === 0 ? 'confirmed' : undefined} />
            ))}
          </div>
          <p className="pw__settled" data-dot="text">1 of 12 decisions settled</p>
          <div className="pw__q">
            <span className="pw__qlabel" data-dot="text">Ask the client</span>
            <span className="pw__qtext" data-dot="text">What date should the website go live?</span>
          </div>
          <div className="pw__actions">
            <span className="pw__btn" data-dot="accent">Copy brief</span>
            <span className="pw__btn pw__btn--ghost" data-dot="text">Copy as AI prompt</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------- Scene 3: rooms ---------- */

function Mark({ k, children }: { k: 'c' | 'u'; children: ReactNode }) {
  return <mark className={`rmark rmark--${k}`}>{children}</mark>;
}

function RoomDemo({ id }: { id: string }) {
  if (id === 'request') {
    return (
      <figure className="rdemo rdemo--note">
        <blockquote className="rdemo__quote">“Build a modern website quickly.”</blockquote>
        <figcaption className="rdemo__cap">One line. Plenty of briefs start like this.</figcaption>
      </figure>
    );
  }
  if (id === 'rules') {
    return (
      <div className="rdemo">
        <p className="rdemo__quote rdemo__quote--marked">
          Build a <Mark k="u">modern</Mark> <Mark k="c">website</Mark> <Mark k="u">quickly</Mark>
        </p>
        <ul className="rdemo__legend">
          <li><span className="rchip rchip--c">Confirmed</span> website</li>
          <li><span className="rchip rchip--u">Unclear</span> modern, quickly</li>
          <li><span className="rchip rchip--m">Missing</span> pages, budget, launch date…</li>
        </ul>
        <p className="rdemo__stat">1 of 12 decisions settled</p>
      </div>
    );
  }
  if (id === 'second-look') {
    return (
      <div className="rdemo rdemo--spotted">
        <p className="rdemo__eyebrow">Also spotted</p>
        <p className="rdemo__item">
          <Mark k="u">quickly</Mark> may set a launch date
        </p>
        <p className="rdemo__choices" aria-hidden="true">
          <span className="rdemo__choice rdemo__choice--yes">Accept</span>
          <span className="rdemo__choice">Drop</span>
        </p>
      </div>
    );
  }
  return (
    <dl className="rdemo rdemo--brief">
      <div><dt>Deliverable</dt><dd><Mark k="c">Website</Mark></dd></div>
      <div><dt>Style</dt><dd className="rdemo__tbc">To be confirmed</dd></div>
      <div><dt>Launch date</dt><dd className="rdemo__tbc">To be confirmed</dd></div>
      <div className="rdemo__ask"><dt>Ask first</dt><dd>What date should the website go live?</dd></div>
    </dl>
  );
}

function ArtPiece({ room }: { room: number }) {
  return (
    <div className={`art art--${room}`} aria-hidden="true">
      <span className="art__ink" />
      <span className="art__c" />
      <span className="art__u" />
    </div>
  );
}

/* ---------- Orchestrator ---------- */

export function Intro({ onReveal, onDone }: IntroProps) {
  const reduced = useMemo(() => prefersReducedMotion(), []);
  const [phase, setPhase] = useState<Phase>('title');
  const [room, setRoom] = useState(0);
  const [product, setProduct] = useState<ProductState>('hidden');
  const [skipping, setSkipping] = useState(false);
  const [geo, setGeo] = useState<Geo>(() => makeGeo(window.innerWidth, window.innerHeight));
  const [win, setWin] = useState({ w: 0, h: 0 });

  const overlayRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const productRef = useRef<HTMLDivElement>(null);
  const ctaRef = useRef<HTMLButtonElement>(null);
  const primaryRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const planeEls = useRef(new Map<string, HTMLElement>());
  const visCache = useRef(new Map<string, boolean>());
  const cam = useRef({ x: 0, y: 0, z: -geo.frontZ });
  const houseOn = useRef(false);
  const busy = useRef(false);
  const anim = useRef(0);
  const ended = useRef(false);

  const specs = useMemo(() => buildScene(geo, ROOMS.length, win.w, win.h), [geo, win]);
  const geoRef = useRef(geo);
  const specsRef = useRef(specs);
  geoRef.current = geo;
  specsRef.current = specs;

  const applyCam = useCallback(() => {
    const world = worldRef.current;
    if (!world) return;
    const g = geoRef.current;
    const { x, y, z } = cam.current;
    world.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, ${z.toFixed(2)}px)`;
    for (const s of specsRef.current) {
      const el = planeEls.current.get(s.key);
      if (!el) continue;
      const vis = planeVisible(s, z, g, houseOn.current);
      if (visCache.current.get(s.key) !== vis) {
        visCache.current.set(s.key, vis);
        el.style.visibility = vis ? 'visible' : 'hidden';
      }
      if (vis && s.kind === 'panel') el.style.opacity = panelOpacity(s.z + z).toFixed(3);
    }
  }, []);

  const register = useCallback(
    (key: string) => (el: HTMLElement | null) => {
      if (el) planeEls.current.set(key, el);
      else planeEls.current.delete(key);
      visCache.current.delete(key);
    },
    [],
  );

  // Re-apply the camera after every render: new planes start without imperative styles.
  useLayoutEffect(() => {
    applyCam();
  });

  useLayoutEffect(() => {
    const el = productRef.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    if (w !== win.w || h !== win.h) setWin({ w, h });
  }, [geo, win]);

  useEffect(() => {
    let t = 0;
    const onResize = () => {
      clearTimeout(t);
      t = window.setTimeout(() => setGeo(makeGeo(window.innerWidth, window.innerHeight)), 120);
    };
    window.addEventListener('resize', onResize);
    return () => {
      clearTimeout(t);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  // A resize while resting re-seats the camera for the new room size.
  useEffect(() => {
    if (busy.current) return;
    cam.current = phase === 'house' ? { x: 0, y: 0, z: room * geo.D } : { x: 0, y: 0, z: -geo.frontZ };
    if (phase !== 'exit' && phase !== 'flying') applyCam();
    // Phase and room are read here, not tracked: only a geometry change re-seats the camera.
  }, [geo]);

  useEffect(() => () => cancelAnimationFrame(anim.current), []);

  const finish = useCallback(() => {
    if (ended.current) return;
    ended.current = true;
    cancelAnimationFrame(anim.current);
    markIntroSeen();
    onDone();
  }, [onDone]);

  const animateCam = useCallback(
    (toZ: number, dur: number, opts: { walk?: boolean; onFrame?: (p: number) => void; done: () => void }) => {
      cancelAnimationFrame(anim.current);
      if (dur <= 0) {
        // Reduced motion: cut, synchronously, without waiting on a frame.
        cam.current = { x: 0, y: 0, z: toZ };
        applyCam();
        opts.onFrame?.(1);
        opts.done();
        return;
      }
      const from = cam.current.z;
      const t0 = performance.now();
      const step = (now: number) => {
        const p = Math.min(1, (now - t0) / dur);
        const z = from + (toZ - from) * easeInOutCubic(p);
        const bob = opts.walk ? Math.sin(p * Math.PI * 4) * 3 * Math.sin(p * Math.PI) : 0;
        cam.current = { x: xForZ(geoRef.current, z), y: bob, z };
        applyCam();
        opts.onFrame?.(p);
        if (p < 1) anim.current = requestAnimationFrame(step);
        else opts.done();
      };
      anim.current = requestAnimationFrame(step);
    },
    [applyCam],
  );

  // Scene 1 → 2
  useEffect(() => {
    if (phase !== 'title' || OPENING_VIDEO) return;
    const id = window.setTimeout(() => setPhase('title-out'), reduced ? 1400 : TITLE_MS);
    return () => clearTimeout(id);
  }, [phase, reduced]);

  useEffect(() => {
    if (phase !== 'title' || !OPENING_VIDEO) return;
    // Safety net if the clip never reports its end.
    const id = window.setTimeout(() => setPhase('title-out'), 15000);
    return () => clearTimeout(id);
  }, [phase]);

  useEffect(() => {
    if (phase !== 'title-out') return;
    const id = window.setTimeout(() => setPhase('dots'), reduced ? 0 : 620);
    return () => clearTimeout(id);
  }, [phase, reduced]);

  // Scene 2: dot matrix
  useEffect(() => {
    if (phase !== 'dots') return;
    let alive = true;
    let cancel = () => {};
    const start = () => {
      if (!alive) return;
      const el = productRef.current;
      const canvas = canvasRef.current;
      if (reduced || !el || !canvas) {
        setProduct('sharp');
        setPhase('window');
        return;
      }
      cancel = playDotMatrix(canvas, collectDotRects(el), {
        spacing: geoRef.current.mobile ? 7 : 9,
        onSharpen: () => alive && setProduct('sharp'),
        onDone: () => alive && setPhase('window'),
      });
    };
    const ready = document.fonts ? document.fonts.ready : Promise.resolve();
    ready.then(() => requestAnimationFrame(start), () => requestAnimationFrame(start));
    return () => {
      alive = false;
      cancel();
    };
  }, [phase, reduced]);

  // Rooms start rendering behind the window as soon as it is sharp, so the fly-in does not hitch.
  useEffect(() => {
    if (phase === 'window') {
      houseOn.current = true;
      applyCam();
      ctaRef.current?.focus({ preventScroll: true });
    }
  }, [phase, applyCam]);

  useEffect(() => {
    if (phase === 'house') primaryRefs.current[room]?.focus({ preventScroll: true });
  }, [phase, room]);

  const stepInside = useCallback(() => {
    if (busy.current || phase !== 'window') return;
    busy.current = true;
    setPhase('flying');
    setProduct('glass');
    houseOn.current = true;
    animateCam(0, reduced ? 0 : 2100, {
      onFrame: () => {
        const el = productRef.current;
        if (el) el.style.opacity = (1 - smoothstep(420, 880, geoRef.current.frontZ + cam.current.z)).toFixed(3);
      },
      done: () => {
        busy.current = false;
        setRoom(0);
        setPhase('house');
      },
    });
  }, [phase, reduced, animateCam]);

  /** The main path: fly straight through the product window onto the app. */
  const enterApp = useCallback(() => {
    if (busy.current || phase !== 'window') return;
    busy.current = true;
    setPhase('enter');
    setProduct('glass');
    onReveal();
    animateCam(-geoRef.current.frontZ + 1150, reduced ? 0 : 1350, {
      onFrame: (p) => {
        const el = productRef.current;
        if (el) el.style.opacity = (1 - smoothstep(420, 880, geoRef.current.frontZ + cam.current.z)).toFixed(3);
        const overlay = overlayRef.current;
        if (overlay) overlay.style.opacity = (1 - smoothstep(0.35, 1, p)).toFixed(3);
      },
      done: finish,
    });
  }, [phase, reduced, animateCam, finish, onReveal]);

  const exit = useCallback(() => {
    busy.current = true;
    setPhase('exit');
    onReveal();
    animateCam(LAST * geoRef.current.D + 2000, reduced ? 0 : 1500, {
      walk: true,
      onFrame: (p) => {
        const el = overlayRef.current;
        if (el) el.style.opacity = (1 - smoothstep(0.45, 1, p)).toFixed(3);
      },
      done: finish,
    });
  }, [animateCam, finish, onReveal, reduced]);

  const walkTo = useCallback(
    (target: number) => {
      if (busy.current || phase !== 'house') return;
      if (target > LAST) {
        exit();
        return;
      }
      if (target < 0) return;
      busy.current = true;
      animateCam(target * geoRef.current.D, reduced ? 0 : target > room ? 1500 : 1300, {
        walk: true,
        done: () => {
          busy.current = false;
          setRoom(target);
        },
      });
    },
    [phase, room, reduced, animateCam, exit],
  );

  const skip = useCallback(() => {
    if (ended.current || skipping) return;
    cancelAnimationFrame(anim.current);
    onReveal();
    if (reduced) {
      finish();
      return;
    }
    setSkipping(true);
    window.setTimeout(finish, 340);
  }, [finish, onReveal, reduced, skipping]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        skip();
        return;
      }
      const onButton = e.target instanceof HTMLButtonElement;
      if (phase === 'window' && e.key === 'Enter' && !onButton) {
        e.preventDefault();
        enterApp();
      } else if (phase === 'window' && e.key === 'ArrowRight') {
        e.preventDefault();
        stepInside();
      } else if (phase === 'house' && e.key === 'ArrowRight') {
        e.preventDefault();
        walkTo(room + 1);
      } else if (phase === 'house' && e.key === 'ArrowLeft') {
        e.preventDefault();
        walkTo(room - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, room, skip, stepInside, enterApp, walkTo]);

  const announce =
    phase === 'house' || phase === 'exit'
      ? `Room ${room + 1} of ${ROOMS.length}: ${ROOMS[room]?.title ?? ''}`
      : phase === 'window' || phase === 'flying' || phase === 'enter'
        ? 'A review of “Build a modern website quickly”: 1 of 12 decisions settled.'
        : 'BriefReady. Client words in, a grounded brief out.';

  const productWidth = Math.round(Math.min(700, geo.vw - 40));

  const renderPlane = (s: PlaneSpec) => {
    const style = { width: s.w, height: s.h ?? undefined, transform: planeTransform(s) };
    if (s.kind === 'product') {
      return (
        <div key={s.key} ref={register(s.key)} className="hp hp--product" style={{ transform: planeTransform(s) }}>
          <ProductWindow ref={productRef} state={product} width={productWidth} />
        </div>
      );
    }
    let inner: ReactNode = null;
    if (s.kind === 'sign') {
      const next = s.room < LAST ? (ROOMS[s.room + 1] ?? null) : null;
      inner = (
        <>
          <span className="hp-sign__k">{next ? `Room ${s.room + 2}` : 'Way out'}</span>
          <span className="hp-sign__v">{next ? next.name : 'BriefReady'} →</span>
        </>
      );
    } else if (s.kind === 'art') {
      inner = <ArtPiece room={s.room} />;
    } else if (s.kind === 'panel') {
      const r = ROOMS[s.room]!;
      const active = phase === 'house' && s.room === room;
      inner = (
        <section
          className={`rpanel${active ? ' is-active' : ''}`}
          aria-label={`Room ${s.room + 1} of ${ROOMS.length}: ${r.name}`}
          inert={!active}
        >
          <p className="rpanel__eyebrow">
            <span className="rpanel__num">{String(s.room + 1).padStart(2, '0')}</span> / {String(ROOMS.length).padStart(2, '0')} · {r.name}
          </p>
          <h2 className="rpanel__title">{r.title}</h2>
          <RoomDemo id={r.id} />
          <p className="rpanel__body">{r.body}</p>
          <div className="rpanel__actions">
            <button
              type="button"
              className="ibtn ibtn--primary"
              ref={(el) => {
                primaryRefs.current[s.room] = el;
              }}
              onClick={() => walkTo(s.room + 1)}
            >
              {r.action}
              <span className="ibtn__arrow" aria-hidden="true">→</span>
            </button>
            {s.room > 0 && (
              <button type="button" className="ibtn ibtn--quiet" onClick={() => walkTo(s.room - 1)}>
                Back
              </button>
            )}
          </div>
        </section>
      );
    }
    return (
      <div key={s.key} ref={register(s.key)} className={`hp hp--${s.kind}`} data-plane={s.key} style={style}>
        {inner}
      </div>
    );
  };

  const showTitle = phase === 'title' || phase === 'title-out';

  return (
    <div
      ref={overlayRef}
      className={`intro intro--${phase}${skipping ? ' is-skipping' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="BriefReady introduction"
    >
      <div className="intro-viewport" ref={viewportRef} style={{ perspective: `${geo.p}px` }}>
        <div className="intro-world" ref={worldRef}>
          {specs.map(renderPlane)}
        </div>
      </div>

      <canvas ref={canvasRef} className="intro-dots" aria-hidden="true" />

      {showTitle && <TitleScene leaving={phase === 'title-out'} onVideoEnd={() => setPhase('title-out')} />}

      <div className={`intro-cta${phase === 'window' ? ' is-on' : ''}`} inert={phase !== 'window'}>
        <div className="intro-cta__row">
          <button ref={ctaRef} type="button" className="ibtn ibtn--light" onClick={enterApp}>
            Start a brief
            <span className="ibtn__arrow" aria-hidden="true">→</span>
          </button>
          <button type="button" className="ibtn ibtn--ghost" onClick={stepInside}>
            Take the tour
          </button>
        </div>
        <p className="intro-cta__hint">The tour walks through four rooms in about 20 seconds. Esc skips.</p>
      </div>

      {phase !== 'exit' && phase !== 'enter' && (
        <button type="button" className={`intro-skip${phase === 'house' ? ' intro-skip--day' : ''}`} onClick={skip}>
          Skip intro <kbd>Esc</kbd>
        </button>
      )}

      <p className="intro-sr" aria-live="polite">
        {announce}
      </p>
    </div>
  );
}
