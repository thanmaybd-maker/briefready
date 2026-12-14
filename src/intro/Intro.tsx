import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { prefersReducedMotion } from '../utils/motion';
import { OPENING_VIDEO, ROOMS } from './content';
import { startDotField, type DotField } from './dotField';
import { smoothstep } from './motion';
import { startPosterWall, type PosterWall } from './posterWall';
import { AUTO_REVEAL_MS, markIntroSeen } from './show';
import { startTour, type Tour } from './tour';
import './intro.css';

/**
 * wall    the Peacock-style poster wall with the wordmark (or the opening clip, when one is set)
 * dots    "BriefReady" printed in thousands of glyphs of a real brief, standing from the first frame
 * ready   the dots are interactive; Start a brief or Take the tour
 * enter   the glyphs settle onto their letters, become the solid title, and the title pushes through onto the app
 * tour    four 3D scenes; the last one opens the app
 */
type Phase = 'video' | 'wall' | 'wall-out' | 'dots' | 'ready' | 'enter' | 'tour' | 'exit';

const WALL_MS = 4200;
const LAST = ROOMS.length - 1;
const STATION = ['stone', 'graphite', 'indigo', 'day'] as const;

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
  const [mobile, setMobile] = useState(() => (typeof window !== 'undefined' ? window.innerWidth < 720 : false));
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 719px)');
    const onChange = () => setMobile(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const [phase, setPhase] = useState<Phase>(OPENING_VIDEO ? 'video' : 'wall');
  const [room, setRoom] = useState(0);
  const [moving, setMoving] = useState(false);
  const [skipping, setSkipping] = useState(false);

  const overlayRef = useRef<HTMLDivElement>(null);
  const wallHostRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const tourHostRef = useRef<HTMLDivElement>(null);
  const ctaRef = useRef<HTMLButtonElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const wall = useRef<PosterWall | null>(null);
  const dots = useRef<DotField | null>(null);
  const tour = useRef<Tour | null>(null);
  const ended = useRef(false);
  const busy = useRef(false);
  const timersRef = useRef<number[]>([]);

  const finish = useCallback(() => {
    if (ended.current) return;
    ended.current = true;
    markIntroSeen();
    onDone();
  }, [onDone]);

  // Stop every scene and pending timer on unmount.
  useEffect(() => () => {
    ended.current = true;
    for (const id of timersRef.current) clearTimeout(id);
    timersRef.current = [];
    wall.current?.stop();
    wall.current = null;
    dots.current?.stop();
    dots.current = null;
    tour.current?.stop();
    tour.current = null;
  }, []);

  /* wall */
  useEffect(() => {
    if (phase !== 'wall' || !wallHostRef.current) return;
    wall.current ??= startPosterWall(wallHostRef.current, { reduced, mobile });
    let lastTouchY: number | null = null;
    const onWheel = (e: WheelEvent) => wall.current?.nudge(e.deltaY);
    const onTouchStart = (e: TouchEvent) => {
      lastTouchY = e.touches[0]?.clientY ?? null;
    };
    const onTouchMove = (e: TouchEvent) => {
      const y = e.touches[0]?.clientY;
      if (y === undefined || lastTouchY === null) return;
      const dy = lastTouchY - y;
      lastTouchY = y;
      if (Math.abs(dy) > 0.5) wall.current?.nudge(dy * 2.4);
    };
    const onTouchEnd = () => {
      lastTouchY = null;
    };
    const onResize = () => wall.current?.resize();
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('resize', onResize);
    const id = window.setTimeout(() => setPhase('wall-out'), reduced ? 1600 : WALL_MS);
    return () => {
      clearTimeout(id);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('resize', onResize);
    };
  }, [phase, reduced, mobile]);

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
  // The field lives through both 'dots' and 'ready'. A page opened in a background tab gets no animation
  // frames, so the safety net below can reach 'ready' before the field starts; keying this effect on the
  // pair (not on the phase) keeps that pending start alive, and the title appears as soon as the tab is seen.
  const fieldOn = phase === 'dots' || phase === 'ready';
  useEffect(() => {
    if (!fieldOn || dots.current) return;
    let alive = true;
    const start = () => {
      if (!alive || dots.current) return;
      const host = stageRef.current;
      dots.current = host
        ? startDotField(host, {
            reduced,
            onSettled: () => alive && setPhase((p) => (p === 'dots' ? 'ready' : p)),
          })
        : null;
      if (!dots.current) {
        setPhase('ready');
        return;
      }
      dots.current.build();
    };
    // The title is drawn in Zilla Slab: wait for it so the glyphs land on the real letterforms.
    let startRaf = 0;
    const fonts = document.fonts
      ? Promise.all([document.fonts.load('700 100px "Zilla Slab"'), document.fonts.ready]).catch(() => undefined)
      : Promise.resolve();
    void fonts.then(() => {
      if (alive) startRaf = requestAnimationFrame(start);
    });
    // A safety net: the buttons appear even if the glyphs never report that they settled.
    const net = window.setTimeout(() => alive && setPhase((p) => (p === 'dots' ? 'ready' : p)), 5000);
    return () => {
      alive = false;
      cancelAnimationFrame(startRaf);
      clearTimeout(net);
    };
  }, [fieldOn, reduced]);

  const canChoose = phase === 'video' || phase === 'wall' || phase === 'wall-out' || phase === 'dots' || phase === 'ready';

  useEffect(() => {
    if (phase !== 'ready') return;
    const active = document.activeElement;
    if (active && overlayRef.current?.contains(active) && active !== overlayRef.current) return;
    ctaRef.current?.focus({ preventScroll: true });
  }, [phase]);

  /* Start a brief: the glyphs become the solid title, the title pushes through, the app is there */
  const enterApp = useCallback(async () => {
    if (busy.current || !canChoose) return;
    busy.current = true;
    wall.current?.stop();
    wall.current = null;
    setPhase('enter');
    onReveal();
    if (dots.current) {
      await dots.current.resolve(reduced ? 0 : 750);
      if (ended.current) return;
      const overlay = overlayRef.current;
      if (overlay && !reduced) overlay.classList.add('is-leaving');
      await dots.current.exit(reduced ? 0 : 650);
      if (ended.current) return;
      dots.current.stop();
      dots.current = null;
      timersRef.current.push(window.setTimeout(finish, reduced ? 0 : 120));
      return;
    }
    const overlay = overlayRef.current;
    if (overlay && !reduced) {
      overlay.classList.add('is-leaving');
      timersRef.current.push(window.setTimeout(finish, 420));
    } else {
      finish();
    }
  }, [canChoose, reduced, onReveal, finish]);

  // Nobody chose after two minutes on the dots, even while playing with them: reveal the app anyway.
  useEffect(() => {
    if (phase !== 'ready') return;
    const id = window.setTimeout(() => void enterApp(), AUTO_REVEAL_MS);
    return () => clearTimeout(id);
  }, [phase, enterApp]);

  /* Take the tour */
  const startTheTour = useCallback(async () => {
    if (busy.current || !canChoose) return;
    busy.current = true;
    wall.current?.stop();
    wall.current = null;
    if (dots.current) {
      await dots.current.exit(reduced ? 0 : 450);
      if (ended.current) return;
      dots.current.stop();
      dots.current = null;
    }
    setPhase('tour');
    setRoom(0);
    busy.current = false;
  }, [canChoose, reduced]);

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
    if (ended.current) return;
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
    timersRef.current.push(window.setTimeout(finish, 340));
  }, [finish, onReveal, reduced, skipping]);

  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        skip();
        return;
      }
      const onButton = e.target instanceof HTMLButtonElement;
      if (canChoose && e.key === 'Enter' && !onButton) {
        e.preventDefault();
        void enterApp();
      } else if (canChoose && e.key === 'ArrowRight') {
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
  }, [canChoose, phase, room, skip, enterApp, startTheTour, walkTo]);

  const showWall = phase === 'wall' || phase === 'wall-out';
  const showStage = phase === 'dots' || phase === 'ready' || phase === 'enter';
  const inTour = phase === 'tour' || (phase === 'exit' && tour.current !== null);
  const r = ROOMS[room]!;
  const announce = phase === 'tour'
    ? `Scene ${room + 1} of ${ROOMS.length}: ${r.title}`
    : phase === 'ready'
      ? 'BriefReady. Move or press to pull the letters in. Start a brief, or take the tour.'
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
          <h2 className="visually-hidden">BriefReady</h2>
          {!dots.current && phase === 'ready' ? (
            <p className="intro-wordmark intro-wordmark--fallback">
              Brief<span className="intro-wordmark__ready">Ready</span>
            </p>
          ) : null}
          {phase === 'ready' ? <p className="intro-stage__hint" aria-hidden="true">{mobile ? 'Touch and drag to pull the letters. Hold for a gravity well.' : 'Move over the letters to pull them. Press and hold for a stronger gravity well.'}</p> : null}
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

      <div className={`intro-cta${canChoose ? ' is-on' : ''}`} inert={!canChoose}>
        <div className="intro-cta__row">
          <button ref={ctaRef} type="button" className="ibtn ibtn--light" onClick={() => void enterApp()}>
            Start a brief
            <span className="ibtn__arrow" aria-hidden="true">→</span>
          </button>
          <button type="button" className="ibtn ibtn--ghost" onClick={() => void startTheTour()}>Take the tour</button>
        </div>
        <p className="intro-cta__hint">The tour shows four scenes in about 20 seconds. Esc skips. The app opens by itself after two minutes.</p>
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
