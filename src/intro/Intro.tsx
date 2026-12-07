import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { prefersReducedMotion } from '../utils/motion';
import { OPENING_VIDEO, ROOMS } from './content';
import { collectDotRects, startDotField, type DotField } from './dotField';
import { smoothstep } from './motion';
import { startPosterWall, type PosterWall } from './posterWall';
import { markIntroSeen } from './show';
import { startTour, type Tour } from './tour';
import './intro.css';

/**
 * wall    the Peacock-style poster wall with the wordmark (or the opening clip, when one is set)
 * dots    the dot matrix rains in and settles into the product window
 * ready   the dots are interactive; Start a brief or Take the tour
 * enter   the dots sharpen into the real window and the camera pushes through it onto the app
 * tour    four 3D scenes; the last one opens the app
 */
type Phase = 'video' | 'wall' | 'wall-out' | 'dots' | 'ready' | 'enter' | 'tour' | 'exit';

const WALL_MS = 4200;
const LAST = ROOMS.length - 1;
const STATION = ['night', 'graphite', 'indigo', 'day'] as const;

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
      <rect x="5" y="12" width="15" height="5" fill="#dcdcd6" />
      <rect x="5" y="16.2" width="15" height="1.6" fill="#0a0a0a" />
      <rect x="5" y="21" width="22" height="5" fill="#eedcab" />
      <rect x="5" y="25.2" width="22" height="1.6" fill="#94650f" />
    </svg>
  );
}

/* ---------- the product window: the dot target, and the window the camera flies through ---------- */

function ProductWindow({ state, ref }: { state: 'hidden' | 'sharp' | 'gone'; ref: Ref<HTMLDivElement> }) {
  return (
    <div ref={ref} className={`pw pw--${state}`} aria-hidden="true">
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
        <div className="pw__strip">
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
  );
}

/* ---------- tour panels ---------- */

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
      </div>
    );
  }
  if (id === 'second-look') {
    return (
      <div className="rdemo rdemo--spotted">
        <p className="rdemo__eyebrow">Also spotted</p>
        <p className="rdemo__item"><Mark k="u">quickly</Mark> may set a launch date</p>
      </div>
    );
  }
  return (
    <dl className="rdemo rdemo--brief">
      <div><dt>Deliverable</dt><dd>Website</dd></div>
      <div><dt>Style</dt><dd>Modern, clean <span className="rdemo__by">AI pick</span></dd></div>
      <div><dt>Launch</dt><dd>Within 3 weeks <span className="rdemo__by">AI pick</span></dd></div>
      <div className="rdemo__ask"><dt>Ask first</dt><dd>What date should the website go live?</dd></div>
    </dl>
  );
}

/* ---------- orchestrator ---------- */

export function Intro({ onReveal, onDone }: IntroProps) {
  const reduced = useMemo(() => prefersReducedMotion(), []);
  const mobile = useMemo(() => window.innerWidth < 720, []);
  const [phase, setPhase] = useState<Phase>(OPENING_VIDEO ? 'video' : 'wall');
  const [product, setProduct] = useState<'hidden' | 'sharp' | 'gone'>('hidden');
  const [room, setRoom] = useState(0);
  const [moving, setMoving] = useState(false);
  const [skipping, setSkipping] = useState(false);

  const overlayRef = useRef<HTMLDivElement>(null);
  const wallHostRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const tourHostRef = useRef<HTMLDivElement>(null);
  const productRef = useRef<HTMLDivElement>(null);
  const ctaRef = useRef<HTMLButtonElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const wall = useRef<PosterWall | null>(null);
  const dots = useRef<DotField | null>(null);
  const tour = useRef<Tour | null>(null);
  const ended = useRef(false);
  const busy = useRef(false);

  const finish = useCallback(() => {
    if (ended.current) return;
    ended.current = true;
    markIntroSeen();
    onDone();
  }, [onDone]);

  // Stop every scene on unmount.
  useEffect(() => () => {
    wall.current?.stop();
    dots.current?.stop();
    tour.current?.stop();
  }, []);

  /* wall */
  useEffect(() => {
    if (phase !== 'wall' || !wallHostRef.current) return;
    wall.current ??= startPosterWall(wallHostRef.current, { reduced });
    const onWheel = (e: WheelEvent) => wall.current?.nudge(e.deltaY);
    const onResize = () => wall.current?.resize();
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('resize', onResize);
    const id = window.setTimeout(() => setPhase('wall-out'), reduced ? 1600 : WALL_MS);
    return () => {
      clearTimeout(id);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', onResize);
    };
  }, [phase, reduced]);

  useEffect(() => {
    if (phase !== 'wall-out') return;
    const id = window.setTimeout(() => {
      wall.current?.stop();
      wall.current = null;
      setPhase('dots');
    }, reduced ? 0 : 650);
    return () => clearTimeout(id);
  }, [phase, reduced]);

  /* dots */
  useEffect(() => {
    if (phase !== 'dots') return;
    let alive = true;
    const start = () => {
      if (!alive) return;
      const el = productRef.current;
      const host = stageRef.current;
      if (!el || !host) {
        setProduct('sharp');
        setPhase('ready');
        return;
      }
      dots.current = startDotField(host, {
        reduced,
        spacing: mobile ? 6 : 7,
        onSettled: () => alive && setPhase((p) => (p === 'dots' ? 'ready' : p)),
      });
      if (!dots.current) {
        setProduct('sharp');
        setPhase('ready');
        return;
      }
      dots.current.build(collectDotRects(el));
    };
    const ready = document.fonts ? document.fonts.ready : Promise.resolve();
    ready.then(() => requestAnimationFrame(start), () => requestAnimationFrame(start));
    // A safety net: the buttons appear even if the dots never report that they settled.
    const net = window.setTimeout(() => alive && setPhase((p) => (p === 'dots' ? 'ready' : p)), 5000);
    return () => {
      alive = false;
      clearTimeout(net);
    };
  }, [phase, reduced, mobile]);

  // Rebuild the dots on resize, so they stay on the window's real layout.
  useEffect(() => {
    if (phase !== 'dots' && phase !== 'ready') return;
    let t = 0;
    const onResize = () => {
      clearTimeout(t);
      t = window.setTimeout(() => {
        const el = productRef.current;
        if (el && dots.current) dots.current.build(collectDotRects(el));
      }, 160);
    };
    window.addEventListener('resize', onResize);
    return () => {
      clearTimeout(t);
      window.removeEventListener('resize', onResize);
    };
  }, [phase]);

  useEffect(() => {
    if (phase === 'ready') ctaRef.current?.focus({ preventScroll: true });
  }, [phase]);

  /* Start a brief: sharpen, push through the window, land on the app */
  const enterApp = useCallback(async () => {
    if (busy.current || phase !== 'ready') return;
    busy.current = true;
    setPhase('enter');
    setProduct('sharp');
    onReveal();
    await dots.current?.sharpen(reduced ? 0 : 650);
    dots.current?.stop();
    dots.current = null;
    setProduct('gone');
    const overlay = overlayRef.current;
    if (overlay && !reduced) overlay.classList.add('is-leaving');
    window.setTimeout(finish, reduced ? 0 : 900);
  }, [phase, reduced, onReveal, finish]);

  /* Take the tour */
  const startTheTour = useCallback(async () => {
    if (busy.current || phase !== 'ready') return;
    busy.current = true;
    await dots.current?.sharpen(reduced ? 0 : 450);
    dots.current?.stop();
    dots.current = null;
    setProduct('gone');
    setPhase('tour');
    setRoom(0);
    busy.current = false;
  }, [phase, reduced]);

  useEffect(() => {
    if (phase !== 'tour' || !tourHostRef.current || tour.current) return;
    tour.current = startTour(tourHostRef.current, { reduced, mobile });
  }, [phase, reduced, mobile]);

  useEffect(() => {
    if (phase === 'tour' && !moving) primaryRef.current?.focus({ preventScroll: true });
  }, [phase, room, moving]);

  const exitTour = useCallback(async () => {
    busy.current = true;
    setPhase('exit');
    onReveal();
    const overlay = overlayRef.current;
    if (tour.current) {
      await tour.current.exit(reduced ? 0 : 1300, (p) => {
        if (overlay) overlay.style.opacity = (1 - smoothstep(0.4, 1, p)).toFixed(3);
      });
    }
    finish();
  }, [finish, onReveal, reduced]);

  const walkTo = useCallback(async (target: number) => {
    if (busy.current || phase !== 'tour') return;
    if (target > LAST) {
      void exitTour();
      return;
    }
    if (target < 0) return;
    busy.current = true;
    setMoving(true);
    await (tour.current?.goTo(target) ?? Promise.resolve());
    setRoom(target);
    setMoving(false);
    busy.current = false;
  }, [phase, exitTour]);

  const skip = useCallback(() => {
    if (ended.current || skipping) return;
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
      if (phase === 'ready' && e.key === 'Enter' && !onButton) {
        e.preventDefault();
        void enterApp();
      } else if (phase === 'ready' && e.key === 'ArrowRight') {
        e.preventDefault();
        void startTheTour();
      } else if (phase === 'tour' && e.key === 'ArrowRight') {
        e.preventDefault();
        void walkTo(room + 1);
      } else if (phase === 'tour' && e.key === 'ArrowLeft') {
        e.preventDefault();
        void walkTo(room - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, room, skip, enterApp, startTheTour, walkTo]);

  const showWall = phase === 'wall' || phase === 'wall-out';
  const showStage = phase === 'dots' || phase === 'ready' || phase === 'enter';
  const inTour = phase === 'tour' || (phase === 'exit' && tour.current !== null);
  const r = ROOMS[room]!;
  const announce = phase === 'tour'
    ? `Scene ${room + 1} of ${ROOMS.length}: ${r.title}`
    : phase === 'ready'
      ? 'A review of “Build a modern website quickly”: 1 of 12 decisions settled. Start a brief, or take the tour.'
      : 'BriefReady. Client words in, a grounded brief out.';

  return (
    <div
      ref={overlayRef}
      className={`intro intro--${phase}${skipping ? ' is-skipping' : ''}${inTour ? ` intro--station-${STATION[room]}` : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="BriefReady introduction"
    >
      {phase === 'video' && OPENING_VIDEO ? (
        <video className="intro-video" src={OPENING_VIDEO} muted autoPlay playsInline onEnded={() => setPhase('wall')} onError={() => setPhase('wall')} />
      ) : null}

      {showWall ? (
        <div className={`intro-wall${phase === 'wall-out' ? ' is-leaving' : ''}`}>
          <div className="intro-wall__posters" ref={wallHostRef} />
          <div className="intro-wall__logo" aria-hidden="true">
            <BrandMark className="intro-wall__mark" />
            <p className="intro-wordmark">
              {'Brief'.split('').map((l, i) => <span className="intro-wordmark__l" key={`b${i}`}>{l}</span>)}
              <span className="intro-wordmark__ready">
                {'Ready'.split('').map((l, i) => <span className="intro-wordmark__l" key={`r${i}`}>{l}</span>)}
              </span>
            </p>
            <p className="intro-wall__tagline">Client words in. A grounded brief out.</p>
          </div>
        </div>
      ) : null}

      {showStage ? (
        <div className={`intro-stage${phase === 'enter' ? ' is-entering' : ''}`} ref={stageRef}>
          <ProductWindow ref={productRef} state={product} />
          {phase === 'ready' ? <p className="intro-stage__hint" aria-hidden="true">{mobile ? 'Touch and drag the dots' : 'Move over the dots. Press and hold to pull them in.'}</p> : null}
        </div>
      ) : null}

      {inTour ? (
        <div className="intro-tour" ref={tourHostRef}>
          <section className={`tpanel${moving ? ' is-moving' : ''}`} aria-label={`Scene ${room + 1} of ${ROOMS.length}: ${r.name}`}>
            <p className="tpanel__eyebrow">
              <span className="tpanel__num">{String(room + 1).padStart(2, '0')}</span> / {String(ROOMS.length).padStart(2, '0')} · {r.name}
            </p>
            <h2 className="tpanel__title">{r.title}</h2>
            <RoomDemo id={r.id} />
            <p className="tpanel__body">{r.body}</p>
            <div className="tpanel__actions">
              <button ref={primaryRef} type="button" className="ibtn ibtn--primary" disabled={moving} onClick={() => void walkTo(room + 1)}>
                {r.action}
                <span className="ibtn__arrow" aria-hidden="true">→</span>
              </button>
              {room > 0 ? (
                <button type="button" className="ibtn ibtn--quiet" disabled={moving} onClick={() => void walkTo(room - 1)}>Back</button>
              ) : null}
            </div>
            <ol className="tpanel__steps" aria-hidden="true">
              {ROOMS.map((x, i) => <li key={x.id} className={i === room ? 'is-on' : i < room ? 'is-done' : undefined} />)}
            </ol>
          </section>
        </div>
      ) : null}

      <div className={`intro-cta${phase === 'ready' ? ' is-on' : ''}`} inert={phase !== 'ready'}>
        <div className="intro-cta__row">
          <button ref={ctaRef} type="button" className="ibtn ibtn--light" onClick={() => void enterApp()}>
            Start a brief
            <span className="ibtn__arrow" aria-hidden="true">→</span>
          </button>
          <button type="button" className="ibtn ibtn--ghost" onClick={() => void startTheTour()}>Take the tour</button>
        </div>
        <p className="intro-cta__hint">The tour shows four scenes in about 20 seconds. Esc skips.</p>
      </div>

      {phase !== 'exit' && phase !== 'enter' ? (
        <button type="button" className={`intro-skip${inTour && room === LAST ? ' intro-skip--day' : ''}`} onClick={skip}>
          Skip intro <kbd>Esc</kbd>
        </button>
      ) : null}

      <p className="intro-sr" aria-live="polite">{announce}</p>
    </div>
  );
}
